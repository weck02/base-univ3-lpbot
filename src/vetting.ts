import { publicClient } from './chain';
import { poolAbi } from './abis';
import { ADDR, cfg } from './config';
import type { Addr, Candidate, PoolInfo } from './types';

export async function readPool(pool: Addr): Promise<PoolInfo> {
  const read = (functionName: any) => publicClient.readContract({ address: pool, abi: poolAbi, functionName }) as Promise<any>;
  const [token0, token1, fee, spacing, slot0] = await Promise.all([
    read('token0'),
    read('token1'),
    read('fee'),
    read('tickSpacing'),
    read('slot0'),
  ]);
  return {
    pool,
    token0,
    token1,
    fee: Number(fee),
    tickSpacing: Number(spacing),
    tick: Number(slot0[1]),
    quoteIsToken0: String(token0).toLowerCase() === ADDR.weth.toLowerCase(),
  };
}

async function goPlus(token: Addr): Promise<string | null> {
  const res = await fetch(`https://api.gopluslabs.io/api/v1/token_security/8453?contract_addresses=${token}`);
  if (!res.ok) return `GoPlus HTTP ${res.status}`;
  const json: any = await res.json();
  const r = json?.result?.[token.toLowerCase()];
  if (!r) return 'nincs GoPlus adat';
  if (r.is_honeypot === '1') return 'honeypot';
  if (r.is_open_source === '0') return 'nem open source';
  if (r.is_mintable === '1') return 'mintable';
  if (r.hidden_owner === '1') return 'hidden owner';
  if (r.can_take_back_ownership === '1') return 'ownership visszavehető';
  if (r.transfer_pausable === '1') return 'transfer pausable';
  if (Number(r.buy_tax ?? 0) > 0.05) return `buy tax ${r.buy_tax}`;
  if (Number(r.sell_tax ?? 0) > 0.05) return `sell tax ${r.sell_tax}`;
  return null;
}

export async function vet(c: Candidate): Promise<{ ok: boolean; reason?: string; info?: PoolInfo }> {
  if (c.liquidityUsd < cfg.minLiquidityUsd) return { ok: false, reason: 'alacsony likviditas' };
  if (c.vol24 < cfg.minVolumeUsd) return { ok: false, reason: 'alacsony forgalom' };
  if (c.vol24 / Math.max(c.liquidityUsd, 1) < cfg.minTurnover) return { ok: false, reason: 'alacsony forgalom/likviditas' };
  if (c.ageHours < cfg.minAgeHours) return { ok: false, reason: 'tul uj pool' };
  const info = await readPool(c.pool);
  if (!cfg.allowedFees.includes(info.fee)) return { ok: false, reason: `dijszint ${info.fee} nem engedelyezett` };
  const sec = await goPlus(c.token);
  if (sec) return { ok: false, reason: sec };
  return { ok: true, info };
}
