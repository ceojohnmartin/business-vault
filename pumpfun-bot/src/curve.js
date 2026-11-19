// Reads pump.fun bonding-curve accounts straight from a Solana RPC and does the curve math.
const LAMPORTS = 1e9;
const TOKEN_UNITS = 1e6; // pump.fun tokens use 6 decimals

export async function rpc(url, method, params, timeoutMs = 8000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`RPC ${method} HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(`RPC ${method}: ${j.error.message}`);
  return j.result;
}

// Layout: 8-byte tag, then u64 virtualToken, virtualSol, realToken, realSol, totalSupply, then bool complete.
export function decodeCurve(base64) {
  const b = Buffer.from(base64, 'base64');
  if (b.length < 49) return null;
  return {
    vTok: Number(b.readBigUInt64LE(8)) / TOKEN_UNITS,
    vSol: Number(b.readBigUInt64LE(16)) / LAMPORTS,
    complete: b[48] === 1,
  };
}

// Returns Map(curveKey -> curve | null). null = account missing/unreadable.
export async function fetchCurves(url, keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    const r = await rpc(url, 'getMultipleAccounts', [chunk, { encoding: 'base64', commitment: 'processed' }]);
    chunk.forEach((k, n) => out.set(k, r.value[n] ? decodeCurve(r.value[n].data[0]) : null));
  }
  return out;
}

export const price = (c) => c.vSol / c.vTok; // SOL per token

// Constant-product fills, fee taken as a % of the SOL side.
export function simulateBuy(c, solIn, feePct) {
  const net = solIn * (1 - feePct / 100);
  return c.vTok - (c.vSol * c.vTok) / (c.vSol + net);
}
export function simulateSell(c, tokens, feePct) {
  const gross = c.vSol - (c.vSol * c.vTok) / (c.vTok + tokens);
  return gross * (1 - feePct / 100);
}
