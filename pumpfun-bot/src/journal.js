// Append-only trade journal plus open-position state. Paper and live never share a file.
import fs from 'node:fs';
import path from 'node:path';

export const chicagoDay = (ms = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(ms));

export class Journal {
  constructor(dir, mode) {
    fs.mkdirSync(dir, { recursive: true });
    this.mode = mode;
    this.tradesFile = path.join(dir, `${mode}-trades.jsonl`);
    this.posFile = path.join(dir, `${mode}-positions.json`);
  }
  record(entry) {
    const row = { ts: new Date().toISOString(), mode: this.mode, ...entry };
    fs.appendFileSync(this.tradesFile, JSON.stringify(row) + '\n');
    return row;
  }
  readAll() {
    if (!fs.existsSync(this.tradesFile)) return [];
    return fs.readFileSync(this.tradesFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  }
  // Realized results only (closed trades). Open positions are not counted here.
  realized() {
    const today = chicagoDay();
    let total = 0, day = 0;
    for (const r of this.readAll()) {
      if (r.type !== 'sell') continue;
      total += r.pnlSol;
      if (chicagoDay(Date.parse(r.ts)) === today) day += r.pnlSol;
    }
    return { total, day };
  }
  savePositions(positions) {
    fs.writeFileSync(this.posFile, JSON.stringify([...positions.values()], null, 2));
  }
  loadPositions() {
    if (!fs.existsSync(this.posFile)) return new Map();
    return new Map(JSON.parse(fs.readFileSync(this.posFile, 'utf8')).map((p) => [p.mint, p]));
  }
}
