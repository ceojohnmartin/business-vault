// Usage: npm run report            (paper)   |   npm run report -- live
import { Journal } from './journal.js';
const mode = process.argv[2] === 'live' ? 'live' : 'paper';
const j = new Journal(process.env.DATA_DIR || 'data', mode);
const rows = j.readAll();
const sells = rows.filter((r) => r.type === 'sell');
const wins = sells.filter((r) => r.pnlSol > 0);
const sum = (a, f) => a.reduce((s, r) => s + f(r), 0);
const open = [...j.loadPositions().values()];
console.log(`=== ${mode.toUpperCase()} results (this file never mixes paper and live) ===`);
if (!rows.length) console.log('No journal entries yet.');
console.log(`Closed trades: ${sells.length}`);
if (sells.length) {
  console.log(`  Wins / losses: ${wins.length} / ${sells.length - wins.length} (${(100 * wins.length / sells.length).toFixed(0)}% wins)`);
  console.log(`  Realized P&L: ${sum(sells, (r) => r.pnlSol).toFixed(4)} SOL (fees included)`);
  const by = {}; for (const r of sells) (by[r.reason] ??= []).push(r);
  for (const [k, v] of Object.entries(by)) console.log(`  ${k}: ${v.length} trades, ${sum(v, (r) => r.pnlSol).toFixed(4)} SOL`);
  const est = sells.filter((r) => r.estimated).length;
  if (est) console.log(`  Note: ${est} close(s) used an estimated price (token migrated).`);
}
console.log(`Open positions (unrealized, not counted above): ${open.length}, cost ${sum(open, (p) => p.solSpent).toFixed(4)} SOL`);
console.log(`Errors logged: ${rows.filter((r) => r.type === 'error').length}`);
