import { ADDR } from './config';
import type { Addr, Candidate } from './types';

const BASE_URL = 'https://api.geckoterminal.com/api/v2/networks/base';
const WETH = ADDR.weth.toLowerCase();
const INC = 'include=base_token,quote_token,dex';

// Nem memecoin tokenek: ezekkel nem nyitunk poziciot
const SKIP = new Set([
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', // USDC
  '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca', // USDbC
  '0x50c5725949a6f0c72e6c4a641f24049a917db0cb', // DAI
  '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', // cbBTC
  '0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22', // cbETH
  '0xc1cba3fcea344f92d9239c08c0568f6f2f0ee452', // wstETH
]);

async function fetchPools(path: string): Promise<any[]> {
  const res = await fetch(`${BASE_URL}/${path}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`GeckoTerminal ${path} -> ${res.status}`);
  const json: any = await res.json();
  return json.data ?? [];
}

function symbolOf(name: string): string {
  const parts = name.replace(/\s+\d+(\.\d+)?%$/, '').split(' / ');
  return parts.find((s) => s.trim().toUpperCase() !== 'WETH') ?? parts[0];
}

function parse(p: any): Candidate | null {
  const rel = p.relationships ?? {};
  if (rel.dex?.data?.id !== 'uniswap-v3-base') return null;
  const baseAddr = String(rel.base_token?.data?.id ?? '').replace('base_', '').toLowerCase();
  const quoteAddr = String(rel.quote_token?.data?.id ?? '').replace('base_', '').toLowerCase();
  let token: string;
  if (baseAddr === WETH) token = quoteAddr;
  else if (quoteAddr === WETH) token = baseAddr;
  else return null;
  if (!token || token === WETH || SKIP.has(token)) return null;
  const a = p.attributes;
  const created = a.pool_created_at ? Date.parse(a.pool_created_at) : Date.now();
  return {
    pool: a.address as Addr,
    token: token as Addr,
    symbol: symbolOf(String(a.name ?? '')),
    liquidityUsd: Number(a.reserve_in_usd ?? 0),
    vol24: Number(a.volume_usd?.h24 ?? 0),
    change24: Number(a.price_change_percentage?.h24 ?? 0),
    ageHours: (Date.now() - created) / 3_600_000,
  };
}

export async function scan(): Promise<Candidate[]> {
  const paths = [
    `trending_pools?${INC}&duration=24h&page=1`,
    `trending_pools?${INC}&duration=24h&page=2`,
    `new_pools?${INC}&page=1`,
    `new_pools?${INC}&page=2`,
    `dexes/uniswap-v3-base/pools?${INC}&sort=h24_volume_usd_desc&page=1`,
    `dexes/uniswap-v3-base/pools?${INC}&sort=h24_volume_usd_desc&page=2`,
    `dexes/uniswap-v3-base/pools?${INC}&sort=h24_volume_usd_desc&page=3`,
  ];
  const lists = await Promise.allSettled(paths.map(fetchPools));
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
