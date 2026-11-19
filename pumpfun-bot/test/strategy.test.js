import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeCurve, simulateBuy, simulateSell, price } from '../src/curve.js';
import { shouldWatch, entryDecision, exitDecision, buyBlocked } from '../src/strategy.js';

const cfg = { devBuyMin: 0.2, devBuyMax: 3, watchSec: 45, entryMinAgeSec: 5, entryMinInflow: 3, entryMaxMult: 2.5,
  takeProfitPct: 60, stopLossPct: 25, trailingPct: 30, maxHoldSec: 300, maxOpen: 2, maxDailyLossSol: 1, bankrollSol: 5, tradeSizeSol: 0.5 };
const curve = (vSol, complete = false) => ({ vSol, vTok: (30 * 1.073e9) / vSol, complete });

test('decodeCurve reads reserves and the complete flag', () => {
  const b = Buffer.alloc(49);
  b.writeBigUInt64LE(1_073_000_000_000_000n, 8); b.writeBigUInt64LE(30_000_000_000n, 16); b[48] = 1;
  assert.deepEqual(decodeCurve(b.toString('base64')), { vTok: 1.073e9, vSol: 30, complete: true });
});

test('buy then immediate sell loses about two fees', () => {
  const c = curve(33);
  const tokens = simulateBuy(c, 1, 1);
  const after = { vSol: c.vSol + 0.99, vTok: c.vTok - tokens };
  const back = simulateSell(after, tokens, 1);
  assert.ok(back < 1 && back > 0.97, `got ${back}`);
});

test('watch filter uses creator buy size', () => {
  const ev = { txType: 'create', pool: 'pump', bondingCurveKey: 'k', solAmount: 1 };
  assert.equal(shouldWatch(ev, cfg), true);
  assert.equal(shouldWatch({ ...ev, solAmount: 10 }, cfg), false);
  assert.equal(shouldWatch({ ...ev, solAmount: 0 }, cfg), false);
});

test('entry: waits, buys on inflow, drops when late or overextended', () => {
  const w = { seenMs: 0, launchVSol: 30.5, launchPrice: price(curve(30.5)) };
  assert.equal(entryDecision(w, curve(31), 10_000, cfg), 'wait');
  assert.equal(entryDecision(w, curve(34), 2_000, cfg), 'wait');   // too young
  assert.equal(entryDecision(w, curve(34), 10_000, cfg), 'buy');
  assert.equal(entryDecision(w, curve(60), 10_000, cfg), 'drop');  // already ran
  assert.equal(entryDecision(w, curve(31), 50_000, cfg), 'drop');  // window over
  assert.equal(entryDecision(w, null, 10_000, cfg), 'drop');
});

test('exits: take profit, stop loss, trailing, max hold, migration', () => {
  const entry = price(curve(34));
  const pos = { entryPrice: entry, peakPrice: entry, openedMs: 0 };
  assert.equal(exitDecision(pos, curve(35), 1000, cfg), null);
  assert.equal(exitDecision(pos, curve(44), 1000, cfg), 'take_profit');
  assert.equal(exitDecision(pos, curve(29), 1000, cfg), 'stop_loss');
  assert.equal(exitDecision({ ...pos, peakPrice: price(curve(42)) }, curve(35), 1000, cfg), 'trailing_stop');
  assert.equal(exitDecision(pos, curve(35), 301_000, cfg), 'max_hold');
  assert.equal(exitDecision(pos, curve(35, true), 1000, cfg), 'migrated');
});

test('risk gate blocks on each limit', () => {
  const ok = { openCount: 0, openCost: 0, realizedTotal: 0, realizedDay: 0 };
  assert.equal(buyBlocked(ok, cfg), null);
  assert.equal(buyBlocked({ ...ok, openCount: 2 }, cfg), 'max_open_positions');
  assert.equal(buyBlocked({ ...ok, realizedDay: -1 }, cfg), 'daily_loss_limit');
  assert.equal(buyBlocked({ ...ok, realizedTotal: -4.8 }, cfg), 'bankroll_used');
  assert.equal(buyBlocked({ ...ok, realizedTotal: 100, openCost: 4.8 }, cfg), 'bankroll_used'); // profits don't raise the cap
});
