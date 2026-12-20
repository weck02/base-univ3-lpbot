import fs from 'fs';
import path from 'path';
import { ADDR } from './config';

const TTL_MS = 60_000;
const STALE_MAX_MS = 30 * 60_000;
const BACKOFF_MIN_MS = 30_000;
const BACKOFF_MAX_MS = 5 * 60_000;
const FILE = path.join(process.cwd(), 'data', 'eth_price.json');

let cached = 0;
let at = 0;
let nextTry = 0;
let backoff = BACKOFF_MIN_MS;
let inflight: Promise<void> | null = null;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

try {
  const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (Number(j.price) > 0 && Date.now() - Number(j.at) < STALE_MAX_MS) {
    cached = Number(j.price);
    at = Number(j.at);
  }
} catch {
  // nincs mentett ar
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify({ price: cached, at }));
  } catch (e) {
    log('ETH ar mentesi hiba', (e as Error).message);
  }
}

async function fetchPrice() {
  const key = process.env.COINGECKO_DEMO_API_KEY;
  const url = key
    ? `https://api.coingecko.com/api/v3/onchain/networks/base/tokens/${ADDR.weth}`
    : `https://api.geckoterminal.com/api/v2/networks/base/tokens/${ADDR.weth}`;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key) headers['x-cg-demo-api-key'] = key;
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const ra = res.headers.get('retry-after');
      throw new Error(`HTTP ${res.status}${ra ? ` retry-after ${ra}s` : ''}`);
    }
    const json: any = await res.json();
    const p = Number(json?.data?.attributes?.price_usd);
    if (!(p > 0)) throw new Error('a valaszban nincs price_usd');
    cached = p;
    at = Date.now();
    backoff = BACKOFF_MIN_MS;
    nextTry = 0;
    save();
  } catch (e) {
    nextTry = Date.now() + backoff;
    log(`ETH/USD lekeres sikertelen: ${(e as Error).message}; kovetkezo proba ${Math.round(backoff / 1000)} mp mulva`);
    backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
  }
}

/** ETH/USD ar, 60 mp-ig gyorsitotarazva. Hiba eseten az utolso ismert arat hasznalja (legfeljebb 30 percig), 429-nel visszalepessel. */
export async function refreshEthUsd(): Promise<number> {
  const now = Date.now();
  if (cached > 0 && now - at < TTL_MS) return cached;
  if (now >= nextTry) {
    inflight ??= fetchPrice().finally(() => {
      inflight = null;
    });
    await inflight;
  }
  if (cached <= 0 || Date.now() - at > STALE_MAX_MS) throw new Error('ETH/USD ar nem elerheto');
  return cached;
}

export function ethUsd(): number {
  if (cached <= 0) throw new Error('ETH/USD ar nincs betoltve');
  return cached;
}
