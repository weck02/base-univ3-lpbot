import { ADDR } from './config';

let cached = 0;
let at = 0;

/** ETH/USD ar a GeckoTerminalrol, 60 masodpercig gyorsitotarazva. Hiba eseten az utolso ismert arat hasznalja. */
export async function refreshEthUsd(): Promise<number> {
  if (cached > 0 && Date.now() - at < 60_000) return cached;
  try {
    const res = await fetch(`https://api.geckoterminal.com/api/v2/networks/base/tokens/${ADDR.weth}`, { headers: { accept: 'application/json' } });
    if (res.ok) {
      const json: any = await res.json();
      const p = Number(json?.data?.attributes?.price_usd);
      if (p > 0) {
        cached = p;
        at = Date.now();
      }
    }
  } catch {
    // utolso ismert ar marad
  }
  if (cached <= 0) throw new Error('ETH/USD ar nem elerheto');
  return cached;
}

export function ethUsd(): number {
  if (cached <= 0) throw new Error('ETH/USD ar nincs betoltve');
  return cached;
}
