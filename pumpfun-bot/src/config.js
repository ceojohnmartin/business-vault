// Loads and validates settings. Risk limits have no defaults on purpose.
const num = (name, { required = false, def, min = 0 } = {}) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    if (required) throw new Error(`Missing required setting ${name} (see .env.example)`);
    return def;
  }
  const v = Number(raw);
  if (!Number.isFinite(v) || v < min) throw new Error(`Bad value for ${name}: "${raw}"`);
  return v;
};

export const LIVE_ACK_PHRASE = 'I can lose all of it';

export function loadConfig(argv = process.argv) {
  const wantLive = process.env.MODE === 'live';
  const flag = argv.includes('--live');
  if (wantLive !== flag) {
    throw new Error('Live mode needs BOTH MODE=live and the --live flag. For paper, use neither.');
  }
  if (wantLive && process.env.LIVE_ACK !== LIVE_ACK_PHRASE) {
    throw new Error(`Live mode needs LIVE_ACK="${LIVE_ACK_PHRASE}" in .env`);
  }
  if (wantLive && !process.env.WALLET_PRIVATE_KEY) {
    throw new Error('Live mode needs WALLET_PRIVATE_KEY (a dedicated burner wallet)');
  }
  const c = {
    mode: wantLive ? 'live' : 'paper',
    bankrollSol: num('BANKROLL_SOL', { required: true, min: 0.000001 }),
    tradeSizeSol: num('TRADE_SIZE_SOL', { required: true, min: 0.000001 }),
    maxOpen: num('MAX_OPEN_POSITIONS', { required: true, min: 1 }),
    maxDailyLossSol: num('MAX_DAILY_LOSS_SOL', { required: true, min: 0.000001 }),
    devBuyMin: num('DEV_BUY_MIN_SOL', { def: 0.2 }),
    devBuyMax: num('DEV_BUY_MAX_SOL', { def: 3 }),
    watchSec: num('WATCH_SECONDS', { def: 45 }),
    entryMinAgeSec: num('ENTRY_MIN_AGE_SEC', { def: 5 }),
    entryMinInflow: num('ENTRY_MIN_SOL_INFLOW', { def: 3 }),
    entryMaxMult: num('ENTRY_MAX_PRICE_MULT', { def: 2.5, min: 1 }),
    takeProfitPct: num('TAKE_PROFIT_PCT', { def: 60 }),
    stopLossPct: num('STOP_LOSS_PCT', { def: 25 }),
    trailingPct: num('TRAILING_STOP_PCT', { def: 30 }),
    maxHoldSec: num('MAX_HOLD_SECONDS', { def: 300 }),
    rpcUrl: process.env.RPC_URL || 'https://api.mainnet-beta.solana.com',
    pollMs: num('POLL_MS', { def: 1500, min: 250 }),
    maxWatch: num('MAX_WATCHLIST', { def: 100, min: 1 }),
    slippagePct: num('SLIPPAGE_PCT', { def: 15 }),
    priorityFeeSol: num('PRIORITY_FEE_SOL', { def: 0.0005 }),
    paperFeePct: num('PAPER_FEE_PCT', { def: 1.5 }),
    paperTxCostSol: num('PAPER_TX_COST_SOL', { def: 0.0006 }),
    dataDir: process.env.DATA_DIR || 'data',
  };
  if (c.tradeSizeSol > c.bankrollSol) throw new Error('TRADE_SIZE_SOL is larger than BANKROLL_SOL');
  if (c.devBuyMin > c.devBuyMax) throw new Error('DEV_BUY_MIN_SOL is above DEV_BUY_MAX_SOL');
  return c;
}
