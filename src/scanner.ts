import { ADDR } from './config';
import type { Addr, Candidate } from './types';

const BASE_URL = 'https://api.geckoterminal.com/api/v2/networks/base';
const USDC = ADDR.usdc.toLowerCase();

async function fetchPools(path: string): Promise<any[]> {
  const res = await fetch(`${BASE_URL}/${path}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`GeckoTerminal ${path} -> ${res.status}`);
  const json: any = await res.json();
  return json.data ?? [];
}

function parse(p: any): Candidate | null {
  const rel = p.relationships ?? {};
  if (rel.dex?.data?.id !== 'uniswap-v3-base') return null;
  const baseId: string = rel.base_token?.data?.id ?? '';
  const quoteId: string = rel.quote_token?.data?.id ?? '';
  const baseAddr = baseId.replace('base_', '').toLowerCase();
  const quoteAddr = quoteId.replace('base_', '').toLowerCase();
  let token: string;
  if (baseAddr === USDC) token = quoteAddr;
  else if (quoteAddr === USDC) token = baseAddr;
  else return null;
  const a = p.attributes;
  const created = a.pool_created_at ? Date.parse(a.pool_created_at) : Date.now();
  return {
    pool: a.address as Addr,
    token: token as Addr,
    symbol: String(a.name ?? '').split(' / ')[0],
    liquidityUsd: Number(a.reserve_in_usd ?? 0),
    vol24: Number(a.volume_usd?.h24 ?? 0),
    change24: Number(a.price_change_percentage?.h24 ?? 0),
    ageHours: (Date.now() - created) / 3_600_000,
  };
}

export async function scan(): Promise<Candidate[]> {
  const lists = await Promise.allSettled([
    fetchPools('trending_pools?include=base_token,quote_token,dex&duration=24h'),
    fetchPools('new_pools?include=base_token,quote_token,dex'),
  ]);
  const out = new Map<string, Candidate>();
  for (const l of lists) {
    if (l.status !== 'fulfilled') continue;
    for (const p of l.value) {
      const c = parse(p);
      if (c) out.set(c.pool.toLowerCase(), c);
    }
  }
  return [...out.values()].sort((x, y) => y.vol24 - x.vol24);
}
