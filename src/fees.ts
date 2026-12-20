import { parseAbi } from 'viem';
import { publicClient } from './chain';
import type { Addr, Position } from './types';

const liqAbi = parseAbi(['function liquidity() view returns (uint128)']);
const HAIRCUT = process.env.FEE_HAIRCUT ? Number(process.env.FEE_HAIRCUT) : 0.5;
const cache = new Map<string, { t: number; perSec: number }>();

// Konzervativ forgalombecsles: az 1 oras es a 24 oras USD/s rata KISEBBIKE (nem az atlag, nem a max).
// Igy a lecsengo trending pool forgalma nem tulbecsult, a felfutoe sem.
async function volumePerSec(pool: Addr): Promise<number> {
  const hit = cache.get(pool);
  if (hit && Date.now() - hit.t < 5 * 60_000) return hit.perSec;
  const res = await fetch(`https://api.geckoterminal.com/api/v2/networks/base/pools/${pool}`);
  if (!res.ok) return hit?.perSec ?? 0;
  const json: any = await res.json();
  const v = json?.data?.attributes?.volume_usd ?? {};
  const perSec = Math.min(Number(v.h1 ?? 0) / 3600, Number(v.h24 ?? 0) / 86400);
  cache.set(pool, { t: Date.now(), perSec });
  return perSec;
}

/**
 * Konzervativ paper dijszimulacio. Csak akkor jar dij, ha az ar a tartomanyban van:
 *   dij = min(forgalom_1h, forgalom_24h) * dt * dijszint * sajatL / (poolL + sajatL) * HAIRCUT
 * HAIRCUT alapertek 0.5: a forgalom nagy resze mas tickeken, bot/wash tradingbol vagy
 * a pozicio elott/utan zajlik, ezert csak a fele szamit. Live modban a collect() adja a tenyleges dijat.
 */
export async function accrueFees(p: Position, tick: number, now = Date.now()) {
  const last = p.lastFeeAt ?? p.openedAt;
  const dt = (now - last) / 1000;
  p.lastFeeAt = now;
  if (p.live || dt <= 0) return;
  if (!(tick >= p.tickLower && tick < p.tickUpper)) return;
  const poolL = Number(await publicClient.readContract({ address: p.pool, abi: liqAbi, functionName: 'liquidity' }));
  const myL = Number(p.liquidity);
  const share = myL / (poolL + myL);
  const volume = (await volumePerSec(p.pool)) * dt;
  p.feesUsd = (p.feesUsd ?? 0) + volume * (p.fee / 1_000_000) * share * HAIRCUT;
}
