import { cfg, QUOTE_DECIMALS } from './config';
import { scan } from './scanner';
import { vet } from './vetting';
import { closePosition, currentTick, markQuote, openPosition } from './executor';
import { canOpen, exitReason } from './risk';
import { isFullyQuote } from './ranges';
import { accrueFees } from './fees';
import { paperNetValue } from './paperCosts';
import { ethUsd, refreshEthUsd } from './price';
import { loadState, saveState } from './state';

const state = loadState();
const Q = 10 ** QUOTE_DECIMALS;
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

// Utolso ismert allapot pozicionkent: netto ertek WETH-ben es a tartomanyhoz viszonyitott helyzet
const snaps = new Map<string, { valueEth: number; status: 'tartomanyban' | 'var' | 'kitoltve' }>();

async function manage() {
  try {
    await refreshEthUsd();
  } catch (e) {
    log('ETH ar hiba', (e as Error).message);
    return;
  }
  for (const p of [...state.positions]) {
    try {
      const tick = await currentTick(p.pool);
      await accrueFees(p, tick);
      const fees = p.live ? 0 : p.feesUsd ?? 0;
      const value = p.live ? markQuote(p, tick) : paperNetValue(p, tick, fees);
      const full = isFullyQuote(tick, p.tickLower, p.tickUpper, p.quoteIsToken0);
      if (full && !p.unfilledSince) p.unfilledSince = Date.now();
      if (!full) p.unfilledSince = undefined;
      const inRange = tick >= p.tickLower && tick < p.tickUpper;
      snaps.set(p.id, { valueEth: value, status: inRange ? 'tartomanyban' : full ? 'var' : 'kitoltve' });
      const reason = exitReason(p, tick, value);
      if (!reason) continue;
      const out = p.live ? await closePosition(p, tick) : value;
      const pnlEth = out - Number(p.quoteInRaw) / Q;
      const pnlUsd = pnlEth * ethUsd();
      state.positions = state.positions.filter((x) => x.id !== p.id);
      snaps.delete(p.id);
      state.closed.push({ id: p.id, symbol: p.symbol, reason, pnlUsd, pnlEth, feesUsd: fees, closedAt: Date.now() });
      log(`KILEPES ${p.symbol} (${p.live ? 'LIVE' : 'PAPER'}): ${reason}, netto PnL ${pnlEth.toFixed(5)} WETH (${pnlUsd.toFixed(2)} USD), szimulalt dij ${fees.toFixed(2)} USD`);
    } catch (e) {
      log('manage hiba', p.symbol, (e as Error).message);
    }
  }
  saveState(state);
}

/**
 * Az allapotok: tartomanyban = az ar a tartomanyban van (dijat termel), var = az ar a tartomanyon kivul van es a pozicio
 * csak WETH (meg nem toltodott ki), kitoltve = az ar atment a tartomanyon, a pozicio teljesen tokenre valtott.
 * A nem realizalt PnL a paper modban a netto ertek (kilepesi koltseg, csuszas, gas es dij levonva/hozzaadva).
 */
function summary() {
  const realized = state.closed.reduce((s, c) => s + c.pnlUsd, 0);
  const fees = state.closed.reduce((s, c) => s + (c.feesUsd ?? 0), 0);
  const counts = { tartomanyban: 0, var: 0, kitoltve: 0 };
  let unrealEth = 0;
  const detail: string[] = [];
  for (const p of state.positions) {
    const s = snaps.get(p.id);
    const fee = (p.feesUsd ?? 0).toFixed(3);
    if (!s) {
      detail.push(`${p.symbol} ? dij ${fee}$`);
      continue;
    }
    const costEth = Number(p.quoteInRaw) / Q;
    const pnlEth = s.valueEth - costEth;
    unrealEth += pnlEth;
    counts[s.status]++;
    detail.push(`${p.symbol} ${s.status} ${((pnlEth / costEth) * 100).toFixed(2)}% dij ${fee}$`);
  }
  let unrealTxt = '-';
  try {
    unrealTxt = `${unrealEth.toFixed(5)} WETH (${(unrealEth * ethUsd()).toFixed(2)}$)`;
  } catch {
    // ETH ar meg nincs betoltve
  }
  log(`Osszegzes: nyitott ${state.positions.length} (tartomanyban ${counts.tartomanyban}, var ${counts.var}, kitoltve ${counts.kitoltve}), lezart ${state.closed.length}, realizalt netto PnL ${realized.toFixed(2)}$ (ebbol dij ${fees.toFixed(2)}$), nem realizalt netto PnL ${unrealTxt}`);
  if (detail.length) log(`  ${detail.join(' | ')}`);
}

async function findAndOpen() {
  await refreshEthUsd();
  const cands = await scan();
  log(`${cands.length} jelolt (Uniswap v3 / WETH / Base)`);
  for (const c of cands) {
    const gate = canOpen(state, c.pool);
    if (!gate.ok) {
      if (gate.reason === 'max pozicio elerve' || gate.reason === 'napi vesztesegplafon elerve') return log('nyitas kihagyva:', gate.reason);
      continue;
    }
    try {
      const v = await vet(c);
      if (!v.ok || !v.info) {
        log(`ELUTASITVA ${c.symbol}: ${v.reason}`);
        continue;
      }
      const pos = await openPosition(c, v.info);
      state.positions.push(pos);
      saveState(state);
      log(`NYITAS ${c.symbol} (${pos.live ? 'LIVE' : 'PAPER'}) tick ${pos.tickLower}..${pos.tickUpper}, ${(Number(pos.quoteInRaw) / Q).toFixed(5)} WETH (~${cfg.positionUsd} USD)`);
    } catch (e) {
      log('nyitas hiba', c.symbol, (e as Error).message);
    }
  }
}

async function main() {
  log(`Indul: ${cfg.live ? 'LIVE' : 'PAPER'} mod, Base, Uniswap v3, WETH egyoldalu`);
  let lastScan = 0;
  for (;;) {
    await manage();
    summary();
    if (Date.now() - lastScan >= cfg.scanIntervalSec * 1000) {
      lastScan = Date.now();
      try {
        await findAndOpen();
      } catch (e) {
        log('scan hiba', (e as Error).message);
      }
    }
    await new Promise((r) => setTimeout(r, cfg.manageIntervalSec * 1000));
  }
}

main();
