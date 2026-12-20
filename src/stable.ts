import 'dotenv/config';
import fs from 'fs';
import path from 'path';

const env = (k: string, d: number) => (process.env[k] !== undefined && process.env[k] !== '' ? Number(process.env[k]) : d);
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const C = {
  positionUsd: env('STABLE_POSITION_USD', 1000),
  maxPositions: env('STABLE_MAX_POSITIONS', 3),
  rangeBps: env('STABLE_RANGE_BPS', 10),
  depegExitPct: env('STABLE_DEPEG_EXIT_PCT', 0.5),
  depegStrikes: env('STABLE_DEPEG_STRIKES', 2),
  maxEntryDevPct: env('STABLE_MAX_ENTRY_DEV_PCT', 0.2),
  outOfRangeMin: env('STABLE_OUT_OF_RANGE_MIN', 60),
  minLiquidityUsd: env('STABLE_MIN_LIQUIDITY_USD', 500_000),
  minVolumeUsd: env('STABLE_MIN_VOLUME_USD', 200_000),
  feeHaircut: env('FEE_HAIRCUT', 0.5),
  concentration: env('STABLE_CONCENTRATION', 1),
  exitSlipBps: env('STABLE_EXIT_SLIPPAGE_BPS', 2),
  roundtripUsd: env('PAPER_ROUNDTRIP_COST_USD', 0.5),
  scanSec: env('STABLE_SCAN_INTERVAL_SEC', 600),
  manageSec: env('STABLE_MANAGE_INTERVAL_SEC', 120),
  blacklistHours: 24,
  allowedFeesPct: (process.env.STABLE_ALLOWED_FEES_PCT ?? '0.01,0.05').split(',').map(Number),
};

// Base stabilcoinok (felulirhato: STABLE_TOKENS=addr1,addr2,...)
const STABLES = new Set(
  (process.env.STABLE_TOKENS ??
    [
      '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', // USDC
      '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca', // USDbC
      '0x50c5725949a6f0c72e6c4a641f24049a917db0cb', // DAI
      '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2', // USDT
    ].join(','))
    .split(',')
    .map((s) => s.trim().toLowerCase()),
);

const API = 'https://api.geckoterminal.com/api/v2';
const BASE_URL = `${API}/networks/base`;
const INC = 'include=base_token,quote_token,dex';
const FILE = path.join(process.cwd(), 'data', 'stable_state.json');

interface Snap { pool: string; symbol: string; feePct: number; tvl: number; vol1h: number; vol24: number; price: number; quoteUsd: number }
interface Pos {
  id: string; pool: string; symbol: string; feePct: number;
  p0: number; pa: number; pb: number; L: number; sizeUsd: number;
  openedAt: number; lastAt: number; outSince?: number; depegStrikes?: number;
  feesUsd: number; netUsd: number; status: string;
}
interface Closed { id: string; symbol: string; reason: string; pnlUsd: number; feesUsd: number; closedAt: number }
interface State { positions: Pos[]; closed: Closed[]; blacklist: Record<string, number> }
interface ScanResult { pools: Snap[]; raw: number; rateLimited: boolean }

class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

function load(): State {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return { positions: [], closed: [], blacklist: {} };
  }
}
function save(s: State) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s, null, 1));
}
const state = load();
let scanBackoffSec = 0;
let nextScanAt = 0;

// Az '/' jellel kezdodo utvonal az API gyokerehez kepest ertendo (pl. /search/pools), a tobbi a networks/base ala kerul.
async function gt(p: string): Promise<any[]> {
  const url = p.startsWith('/') ? `${API}${p}` : `${BASE_URL}/${p}`;
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status} ${p.split('?')[0]}`);
  const j: any = await res.json();
  return Array.isArray(j.data) ? j.data : j.data ? [j.data] : [];
}

function parse(p: any, strict: boolean): Snap | null {
  const a = p?.attributes;
  if (!a) return null;
  const rel = p.relationships ?? {};
  if (strict) {
    if (rel.dex?.data?.id !== 'uniswap-v3-base') return null;
    const strip = (id: unknown) => String(id ?? '').replace('base_', '').toLowerCase();
    if (!STABLES.has(strip(rel.base_token?.data?.id)) || !STABLES.has(strip(rel.quote_token?.data?.id))) return null;
  }
  const m = String(a.name ?? '').match(/(\d+(?:\.\d+)?)%\s*$/);
  const price = Number(a.base_token_price_quote_token);
  if (!m || !(price > 0) || !Number.isFinite(price)) return null;
  return {
    pool: String(a.address).toLowerCase(),
    symbol: String(a.name).replace(/\s+\d+(\.\d+)?%$/, ''),
    feePct: Number(m[1]),
    tvl: Number(a.reserve_in_usd ?? 0),
    vol1h: Number(a.volume_usd?.h1 ?? 0),
    vol24: Number(a.volume_usd?.h24 ?? 0),
    price,
    quoteUsd: Number(a.quote_token_price_usd) > 0 ? Number(a.quote_token_price_usd) : 1,
  };
}

// V3 pozicio erteke a quote tokenben (p = base ara quote-ban)
const sq = Math.sqrt;
function lpValue(L: number, p: number, pa: number, pb: number) {
  const c = Math.min(Math.max(p, pa), pb);
  return L * (1 / sq(c) - 1 / sq(pb)) * p + L * (sq(c) - sq(pa));
}

async function scan(): Promise<ScanResult> {
  const paths = [
    `dexes/uniswap-v3-base/pools?${INC}&sort=h24_volume_usd_desc&page=1`,
    `dexes/uniswap-v3-base/pools?${INC}&sort=h24_volume_usd_desc&page=2`,
    `dexes/uniswap-v3-base/pools?${INC}&sort=h24_volume_usd_desc&page=3`,
    `/search/pools?query=USDC%20USDT&network=base&${INC}`,
    `/search/pools?query=USDC%20DAI&network=base&${INC}`,
    `/search/pools?query=USDC%20USDbC&network=base&${INC}`,
  ];
  const out = new Map<string, Snap>();
  let raw = 0;
  let rateLimited = false;
  for (const p of paths) {
    try {
      const data = await gt(p);
      raw += data.length;
      for (const x of data) {
        const s = parse(x, true);
        if (s) out.set(s.pool, s);
      }
    } catch (e) {
      log('scan hiba', (e as Error).message);
      if (e instanceof HttpError && e.status === 429) {
        rateLimited = true;
        break;
      }
    }
    await sleep(2000);
  }
  return { pools: [...out.values()], raw, rateLimited };
}

function eligible(s: Snap): string | null {
  if (!C.allowedFeesPct.some((f) => Math.abs(f - s.feePct) < 1e-9)) return `dijszint ${s.feePct}%`;
  if (s.tvl < C.minLiquidityUsd) return `alacsony likviditas (${Math.round(s.tvl)}$)`;
  if (s.vol24 < C.minVolumeUsd) return `alacsony forgalom (${Math.round(s.vol24)}$)`;
  if (Math.abs(s.price - 1) * 100 > C.maxEntryDevPct) return `ar elter az 1-tol (${s.price.toFixed(4)})`;
  if ((state.blacklist[s.pool] ?? 0) > Date.now()) return 'tiltolistan';
  return null;
}

function open(s: Snap) {
  const w = C.rangeBps / 10_000;
  const pa = s.price * (1 - w);
  const pb = s.price * (1 + w);
  const v0 = C.positionUsd / s.quoteUsd;
  const L = v0 / lpValue(1, s.price, pa, pb);
  const pos: Pos = {
    id: `${s.pool}-${Date.now()}`, pool: s.pool, symbol: s.symbol, feePct: s.feePct,
    p0: s.price, pa, pb, L, sizeUsd: C.positionUsd, openedAt: Date.now(), lastAt: Date.now(),
    feesUsd: 0, netUsd: C.positionUsd - C.roundtripUsd, status: 'tartomanyban',
  };
  state.positions.push(pos);
  log(`NYITAS ${s.symbol} ${s.feePct}% (PAPER) ar ${s.price.toFixed(5)}, sav ${pa.toFixed(5)}..${pb.toFixed(5)}, ${C.positionUsd} USD`);
}

async function findAndOpen() {
  const { pools: cands, raw, rateLimited } = await scan();
  if (rateLimited) {
    scanBackoffSec = Math.min(scanBackoffSec ? scanBackoffSec * 2 : 120, 900);
    nextScanAt = Date.now() + scanBackoffSec * 1000;
    log(`429: a kovetkezo szkenneles ${scanBackoffSec} mp mulva`);
  } else {
    scanBackoffSec = 0;
    nextScanAt = Date.now() + C.scanSec * 1000;
  }
  const ok = cands
    .filter((s) => !state.positions.some((p) => p.pool === s.pool))
    .map((s) => ({ s, why: eligible(s) }));
  log(`szkenneles: ${raw} nyers pool, ${cands.length} stabil-stabil, ${ok.filter((x) => !x.why).length} megfelelo`);
  for (const x of ok) if (x.why) log(`  elutasitva ${x.s.symbol} ${x.s.feePct}% (${x.s.pool.slice(0, 8)}): ${x.why}`);
  const good = ok
    .filter((x) => !x.why)
    .sort((a, b) => (b.s.vol24 * b.s.feePct) / b.s.tvl - (a.s.vol24 * a.s.feePct) / a.s.tvl);
  for (const { s } of good) {
    if (state.positions.length >= C.maxPositions) return log('nyitas kihagyva: max pozicio elerve');
    open(s);
  }
  save(state);
}

async function manage() {
  if (!state.positions.length) return;
  let snaps: Map<string, Snap>;
  try {
    const data = await gt(`pools/multi/${state.positions.map((p) => p.pool).join(',')}`);
    snaps = new Map(data.map((x) => parse(x, false)).filter((x): x is Snap => !!x).map((x) => [x.pool, x]));
  } catch (e) {
    log('ar lekeres hiba', (e as Error).message);
    return;
  }
  const now = Date.now();
  for (const p of [...state.positions]) {
    const s = snaps.get(p.pool);
    if (!s) continue;
    const dt = Math.min((now - p.lastAt) / 1000, C.manageSec * 3);
    p.lastAt = now;
    const inRange = s.price >= p.pa && s.price <= p.pb;
    if (inRange) {
      p.outSince = undefined;
      const rateUsd = Math.min(s.vol1h / 3600, s.vol24 / 86400);
      const share = p.sizeUsd / (s.tvl + p.sizeUsd);
      p.feesUsd += rateUsd * (p.feePct / 100) * share * C.concentration * C.feeHaircut * dt;
    } else {
      p.outSince ??= now;
    }
    const valueUsd = lpValue(p.L, s.price, p.pa, p.pb) * s.quoteUsd;
    p.netUsd = valueUsd * (1 - C.exitSlipBps / 10_000) + p.feesUsd - C.roundtripUsd;
    p.status = inRange ? 'tartomanyban' : 'tartomanyon kivul';

    p.depegStrikes = Math.abs(s.price - 1) * 100 > C.depegExitPct ? (p.depegStrikes ?? 0) + 1 : 0;
    let reason: string | undefined;
    if (p.depegStrikes >= C.depegStrikes) reason = `depeg (${s.price.toFixed(4)}, ${p.depegStrikes} egymas utani meres)`;
    else if (p.outSince && now - p.outSince > C.outOfRangeMin * 60_000) reason = `${C.outOfRangeMin} perce tartomanyon kivul`;
    if (!reason) continue;
    const pnl = p.netUsd - p.sizeUsd;
    state.positions = state.positions.filter((x) => x.id !== p.id);
    state.closed.push({ id: p.id, symbol: p.symbol, reason, pnlUsd: pnl, feesUsd: p.feesUsd, closedAt: now });
    if (reason.startsWith('depeg')) state.blacklist[p.pool] = now + C.blacklistHours * 3_600_000;
    log(`KILEPES ${p.symbol} (PAPER): ${reason}, netto PnL ${pnl.toFixed(3)} USD, dij ${p.feesUsd.toFixed(3)} USD`);
  }
  save(state);
}

function summary() {
  const realized = state.closed.reduce((a, c) => a + c.pnlUsd, 0);
  const fees = state.closed.reduce((a, c) => a + c.feesUsd, 0);
  const unreal = state.positions.reduce((a, p) => a + (p.netUsd - p.sizeUsd), 0);
  const inR = state.positions.filter((p) => p.status === 'tartomanyban').length;
  log(`Osszegzes: nyitott ${state.positions.length} (tartomanyban ${inR}, kivul ${state.positions.length - inR}), lezart ${state.closed.length}, realizalt netto PnL ${realized.toFixed(3)}$ (dij ${fees.toFixed(3)}$), nem realizalt netto PnL ${unreal.toFixed(3)}$`);
  if (state.positions.length) {
    log('  ' + state.positions.map((p) => `${p.symbol} ${p.feePct}% ${p.status} ${(((p.netUsd - p.sizeUsd) / p.sizeUsd) * 100).toFixed(3)}% dij ${p.feesUsd.toFixed(3)}$`).join(' | '));
  }
}

async function main() {
  log(`Indul: STABLE PAPER mod, Base, Uniswap v3, stabil-stabil, meret ${C.positionUsd}$, sav +-${C.rangeBps} bps`);
  if (process.env.LIVE === 'true') log('FIGYELEM: a stable mod csak paper; a LIVE be van allitva, de nem hasznalja');
  for (;;) {
    await manage();
    summary();
    if (Date.now() >= nextScanAt) {
      try {
        await findAndOpen();
      } catch (e) {
        log('scan hiba', (e as Error).message);
        nextScanAt = Date.now() + C.scanSec * 1000;
      }
    }
    await sleep(C.manageSec * 1000);
  }
}

main();
