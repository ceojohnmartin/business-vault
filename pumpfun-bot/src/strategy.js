// Pure decision rules — no network, no clock, so they can be tested directly.
import { price } from './curve.js';

// Should a brand-new launch go on the watchlist?
export function shouldWatch(ev, cfg) {
  return ev.txType === 'create' && ev.pool === 'pump' && !!ev.bondingCurveKey &&
    ev.solAmount >= cfg.devBuyMin && ev.solAmount <= cfg.devBuyMax;
}

// Returns 'buy', 'drop', or 'wait' for a watched token.
export function entryDecision(w, curve, nowMs, cfg) {
  if (!curve || curve.complete) return 'drop';
  const age = (nowMs - w.seenMs) / 1000;
  if (age > cfg.watchSec) return 'drop';
  if (price(curve) / w.launchPrice > cfg.entryMaxMult) return 'drop';
  if (age < cfg.entryMinAgeSec) return 'wait';
  return curve.vSol - w.launchVSol >= cfg.entryMinInflow ? 'buy' : 'wait';
}

// Returns an exit reason or null. `pos.peakPrice` must already include the current price.
export function exitDecision(pos, curve, nowMs, cfg) {
  if (curve.complete) return 'migrated';
  const p = price(curve);
  const movePct = (p / pos.entryPrice - 1) * 100;
  if (movePct >= cfg.takeProfitPct) return 'take_profit';
  if (movePct <= -cfg.stopLossPct) return 'stop_loss';
  if (cfg.trailingPct > 0 && pos.peakPrice > pos.entryPrice &&
      (1 - p / pos.peakPrice) * 100 >= cfg.trailingPct) return 'trailing_stop';
  if ((nowMs - pos.openedMs) / 1000 >= cfg.maxHoldSec) return 'max_hold';
  return null;
}

// Risk gate for a new buy. Returns null if allowed, otherwise the reason it is blocked.
export function buyBlocked({ openCount, openCost, realizedTotal, realizedDay }, cfg) {
  if (openCount >= cfg.maxOpen) return 'max_open_positions';
  if (-realizedDay >= cfg.maxDailyLossSol) return 'daily_loss_limit';
  const available = cfg.bankrollSol + Math.min(0, realizedTotal) - openCost;
  if (available < cfg.tradeSizeSol) return 'bankroll_used';
  return null;
}
