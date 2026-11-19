# pumpfun-bot

Automated buy/sell bot for pump.fun launches. Separate from RALLY — it shares nothing with the
apps in this repo and can be moved to its own repo at any time.

**No bot can target a profit number.** Most pump.fun tokens go to zero. Only fund this with money
you can lose completely. Run paper mode first and read the results before going live.

## What it does

1. Listens to the free PumpPortal new-launch feed (one websocket).
2. Watches launches whose creator buy is inside your range, reading each bonding curve from your Solana RPC.
3. Buys when enough SOL flows into the curve inside the watch window, unless the price already ran.
4. Sells on take-profit, stop-loss, trailing stop, max hold time, or migration.
5. Enforces your limits: bankroll, trade size, max open positions, daily loss cap (America/Chicago day).
6. Journals every trade to `data/paper-trades.jsonl` or `data/live-trades.jsonl` — never mixed.

## Run it (paper)

```
npm install
cp .env.example .env     # fill in the four RISK LIMITS — they have no defaults
npm run paper
npm run report           # closed-trade results; open positions listed separately
npm test
```

## Going live

Live needs all three, or the bot refuses to start:

- `MODE=live` in `.env`
- `LIVE_ACK=I can lose all of it` in `.env`
- `npm run live` (the `--live` flag)

Also set `WALLET_PRIVATE_KEY` to a **dedicated burner wallet** holding only your bankroll, and
`RPC_URL` to a paid RPC. The key stays on your machine: PumpPortal builds the transaction, the bot
signs it locally and sends it through your RPC. `npm run report -- live` shows live results.

**Stop it:** `touch STOP` blocks new buys while open positions keep being managed and sold.
Ctrl+C stops everything; open positions are saved and resumed on the next start.

## Known limits

- Live trading is **untested** — it has never been run with a real wallet. Start with the smallest size.
- Paper fills are optimistic: no latency, no competing bots, fees are the assumptions in `.env`.
- Prices are polled (default 1.5s), so a stop-loss can fill well below its trigger. Rugs happen faster than that.
- If a transaction's outcome is unknown, the bot halts new buys and tells you to check the wallet.
- Strategy values in `.env.example` are untested starting points, not recommendations.
- PumpPortal charges a fee on trades built through its API; check their current rate.
