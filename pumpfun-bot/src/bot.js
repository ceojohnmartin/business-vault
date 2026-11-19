import fs from 'node:fs';
import { loadConfig } from './config.js';
import { fetchCurves, price } from './curve.js';
import { Journal } from './journal.js';
import { PaperExecutor, LiveExecutor } from './executor.js';
import { shouldWatch, entryDecision, exitDecision, buyBlocked } from './strategy.js';

const cfg = loadConfig();
const journal = new Journal(cfg.dataDir, cfg.mode);
const exec = cfg.mode === 'live' ? await LiveExecutor.create(cfg) : new PaperExecutor(cfg);
const watch = new Map();                 // curveKey -> watched launch
const positions = journal.loadPositions(); // mint -> open position (survives restarts)
let halted = null, busy = false, lastBlock = null;
const log = (...a) => console.log(new Date().toISOString(), `[${cfg.mode.toUpperCase()}]`, ...a);
const halt = (why) => { if (!halted) { halted = why; log('HALTED — no new buys:', why); } };

log(`start. size ${cfg.tradeSizeSol} SOL, max open ${cfg.maxOpen}, daily loss cap ${cfg.maxDailyLossSol}, bankroll ${cfg.bankrollSol}`);
if (cfg.mode === 'live') log(`wallet ${exec.wallet} balance ${(await exec.balanceSol()).toFixed(4)} SOL`);
if (positions.size) log(`resuming ${positions.size} open position(s)`);

// ---- feed: one websocket, new-launch events only (the free stream) ----
let backoff = 1000;
function connect() {
  const ws = new WebSocket('wss://pumpportal.fun/api/data');
  ws.onopen = () => { backoff = 1000; ws.send(JSON.stringify({ method: 'subscribeNewToken' })); log('feed connected'); };
  ws.onmessage = (m) => {
    let ev; try { ev = JSON.parse(m.data); } catch { return; }
    if (!shouldWatch(ev, cfg) || watch.size >= cfg.maxWatch || positions.has(ev.mint)) return;
    watch.set(ev.bondingCurveKey, {
      mint: ev.mint, curveKey: ev.bondingCurveKey, symbol: ev.symbol, seenMs: Date.now(),
      launchVSol: ev.vSolInBondingCurve, launchPrice: ev.vSolInBondingCurve / ev.vTokensInBondingCurve,
    });
  };
  ws.onclose = () => { log(`feed closed, retry in ${backoff}ms`); setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 30000); };
  ws.onerror = () => {};
}
connect();

// ---- main loop ----
async function tick() {
  if (busy) return; busy = true;
  try {
    if (fs.existsSync('STOP')) halt('STOP file present');
    const keys = [...watch.keys(), ...[...positions.values()].map((p) => p.curveKey)];
    if (!keys.length) return;
    const curves = await fetchCurves(cfg.rpcUrl, keys);
    const now = Date.now();

    // exits first — always managed, even when halted
    for (const pos of [...positions.values()]) {
      const c = curves.get(pos.curveKey);
      if (!c) continue;
      if (!c.complete) pos.peakPrice = Math.max(pos.peakPrice, price(c));
      const reason = exitDecision(pos, c, now, cfg);
      if (reason) await closePosition(pos, c, reason);
    }

    // entries
    for (const w of [...watch.values()]) {
      const c = curves.get(w.curveKey);
      const d = entryDecision(w, c, now, cfg);
      if (d === 'wait') continue;
      watch.delete(w.curveKey);
      if (d !== 'buy' || halted) continue;
      const r = journal.realized();
      const openCost = [...positions.values()].reduce((s, p) => s + p.solSpent, 0);
      const blocked = buyBlocked({ openCount: positions.size, openCost, realizedTotal: r.total, realizedDay: r.day }, cfg);
      if (blocked) { if (blocked !== lastBlock) log('buys blocked:', blocked); lastBlock = blocked; continue; }
      lastBlock = null;
      await openPosition(w, c);
    }
  } catch (e) { log('tick error:', e.message); }
  finally { busy = false; }
}

async function openPosition(w, c) {
  try {
    const fill = await exec.buy(w, c);
    if (!(fill.tokens > 0)) throw new Error('buy returned no tokens');
    const pos = {
      mint: w.mint, curveKey: w.curveKey, symbol: w.symbol, openedMs: Date.now(),
      tokens: fill.tokens, solSpent: fill.solSpent, entryPrice: price(c), peakPrice: price(c),
    };
    positions.set(pos.mint, pos); journal.savePositions(positions);
    journal.record({ type: 'buy', mint: pos.mint, symbol: pos.symbol, tokens: pos.tokens, solSpent: pos.solSpent, sig: fill.sig });
    log(`BUY ${pos.symbol} ${pos.mint} spent ${pos.solSpent.toFixed(4)} SOL`);
  } catch (e) {
    journal.record({ type: 'error', action: 'buy', mint: w.mint, error: e.message, sig: e.sig });
    log('buy failed:', e.message);
    if (e.unknown) halt('buy outcome unknown — check the wallet before restarting');
  }
}

async function closePosition(pos, c, reason) {
  try {
    const fill = await exec.sell(pos, c);
    const pnlSol = fill.solReceived - pos.solSpent;
    positions.delete(pos.mint); journal.savePositions(positions);
    journal.record({
      type: 'sell', mint: pos.mint, symbol: pos.symbol, reason, tokens: pos.tokens, solSpent: pos.solSpent,
      solReceived: fill.solReceived, pnlSol, estimated: fill.estimated, heldSec: Math.round((Date.now() - pos.openedMs) / 1000), sig: fill.sig,
    });
    log(`SELL ${pos.symbol} (${reason}) pnl ${pnlSol >= 0 ? '+' : ''}${pnlSol.toFixed(4)} SOL`);
  } catch (e) {
    journal.record({ type: 'error', action: 'sell', mint: pos.mint, reason, error: e.message, sig: e.sig });
    log(`sell failed for ${pos.symbol}, will retry:`, e.message);
    if (e.unknown) { positions.delete(pos.mint); journal.savePositions(positions); halt('sell outcome unknown — check the wallet before restarting'); }
  }
}

setInterval(tick, cfg.pollMs);
setInterval(() => {
  const r = journal.realized();
  log(`status: watching ${watch.size}, open ${positions.size}, realized today ${r.day.toFixed(4)} SOL, all-time ${r.total.toFixed(4)} SOL${halted ? ' [HALTED]' : ''}`);
}, 60000);
