// Two executors with the same interface. Paper simulates; live signs real transactions.
import { simulateBuy, simulateSell, rpc } from './curve.js';

export class PaperExecutor {
  constructor(cfg) { this.cfg = cfg; }
  async buy(pos, curve) {
    const tokens = simulateBuy(curve, this.cfg.tradeSizeSol, this.cfg.paperFeePct);
    return { tokens, solSpent: this.cfg.tradeSizeSol + this.cfg.paperTxCostSol, sig: null };
  }
  async sell(pos, curve) {
    // After migration the curve is frozen, so this fill is an estimate at the last curve price.
    const solReceived = simulateSell(curve, pos.tokens, this.cfg.paperFeePct) - this.cfg.paperTxCostSol;
    return { solReceived, sig: null, estimated: curve.complete };
  }
}

export class LiveExecutor {
  constructor(cfg, web3, keypair) {
    this.cfg = cfg; this.web3 = web3; this.kp = keypair;
    this.wallet = keypair.publicKey.toBase58();
  }
  static async create(cfg) {
    const web3 = await import('@solana/web3.js');
    const bs58 = (await import('bs58')).default;
    const kp = web3.Keypair.fromSecretKey(bs58.decode(process.env.WALLET_PRIVATE_KEY));
    return new LiveExecutor(cfg, web3, kp);
  }
  async balanceSol() {
    return (await rpc(this.cfg.rpcUrl, 'getBalance', [this.wallet])).value / 1e9;
  }
  // Builds the transaction via PumpPortal's local API; the key never leaves this machine.
  async #trade(body) {
    const res = await fetch('https://pumpportal.fun/api/trade-local', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        publicKey: this.wallet, slippage: this.cfg.slippagePct,
        priorityFee: this.cfg.priorityFeeSol, ...body,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) throw new Error(`trade-local ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const tx = this.web3.VersionedTransaction.deserialize(new Uint8Array(await res.arrayBuffer()));
    tx.sign([this.kp]);
    const raw = Buffer.from(tx.serialize()).toString('base64');
    const sig = await rpc(this.cfg.rpcUrl, 'sendTransaction', [raw, { encoding: 'base64', skipPreflight: false, maxRetries: 3 }]);
    return { sig, meta: await this.#confirm(sig) };
  }
  // Waits for the transaction, then returns what actually happened on-chain.
  async #confirm(sig) {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 750));
      const tx = await rpc(this.cfg.rpcUrl, 'getTransaction', [sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]).catch(() => null);
      if (!tx) continue;
      if (tx.meta.err) throw new Error(`tx ${sig} failed on-chain: ${JSON.stringify(tx.meta.err)}`);
      return tx.meta;
    }
    // Unknown outcome: it may still land. Caller must treat this as "check the wallet".
    throw Object.assign(new Error(`tx ${sig} not confirmed in 30s — outcome unknown`), { unknown: true, sig });
  }
  #solDelta(meta) { return (meta.postBalances[0] - meta.preBalances[0]) / 1e9; } // wallet is fee payer = account 0
  #tokenDelta(meta, mint) {
    const amt = (list) => (list || []).filter((b) => b.mint === mint && b.owner === this.wallet)
      .reduce((s, b) => s + Number(b.uiTokenAmount.uiAmountString), 0);
    return amt(meta.postTokenBalances) - amt(meta.preTokenBalances);
  }
  async buy(pos) {
    const { sig, meta } = await this.#trade({
      action: 'buy', mint: pos.mint, amount: this.cfg.tradeSizeSol, denominatedInSol: 'true', pool: 'pump',
    });
    return { tokens: this.#tokenDelta(meta, pos.mint), solSpent: -this.#solDelta(meta), sig };
  }
  async sell(pos, curve) {
    const { sig, meta } = await this.#trade({
      action: 'sell', mint: pos.mint, amount: '100%', denominatedInSol: 'false',
      pool: curve.complete ? 'auto' : 'pump',
    });
    return { solReceived: this.#solDelta(meta), sig, estimated: false };
  }
}
