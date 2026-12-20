import { cfg, USDC_DECIMALS } from './config';
import { scan } from './scanner';
import { vet } from './vetting';
import { closePosition, currentTick, markUsdc, openPosition } from './executor';
import { canOpen, exitReason } from './risk';
import { isFullyUsdc } from './ranges';
import { accrueFees } from './fees';
import { paperNetValue } from './paperCosts';
import { loadState, saveState } from './state';

const state = loadState();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

async function manage() {
  for (const p of [...state.positions]) {
    try {
      const tick = await currentTick(p.pool);
      await accrueFees(p, tick);
      const fees = p.live ? 0 : p.feesUsd ?? 0;
      const value = p.live ? markUsdc(p, tick) : paperNetValue(p, tick, fees);
      const full = isFullyUsdc(tick, p.tickLower, p.tickUpper, p.usdcIsToken0);
      if (full && !p.unfilledSince) p.unfilledSince = Date.now();
      if (!full) p.unfilledSince = undefined;
      const reason = exitReason(p, tick, value);
      if (!reason) continue;
      const out = p.live ? await closePosition(p, tick) : value;
      const pnlUsd = out - Number(p.usdcInRaw) / 10 ** USDC_DECIMALS;
      state.positions = state.positions.filter((x) => x.id !== p.id);
      state.closed.push({ id: p.id, symbol: p.symbol, reason, pnlUsd, feesUsd: fees, closedAt: Date.now() });
      log(`KILEPES ${p.symbol} (${p.live ? 'LIVE' : 'PAPER'}): ${reason}, netto PnL ${pnlUsd.toFixed(2)} USDC, szimulalt dij ${fees.toFixed(2)} USDC`);
    } catch (e) {
      log('manage hiba', p.symbol, (e as Error).message);
    }
  }
  saveState(state);
}

function summary() {
  const open = state.positions.map((p) => `${p.symbol}:${(p.feesUsd ?? 0).toFixed(3)}$`).join(' ');
  const realized = state.closed.reduce((s, c) => s + c.pnlUsd, 0);
  const fees = state.closed.reduce((s, c) => s + (c.feesUsd ?? 0), 0);
  log(`Osszegzes: nyitott ${state.positions.length} [dij: ${open || '-'}], lezart ${state.closed.length}, realizalt netto PnL ${realized.toFixed(2)}$ (ebbol dij ${fees.toFixed(2)}$)`);
}

async function findAndOpen() {
  const cands = await scan();
  log(`${cands.length} jelolt (Uniswap v3 / USDC / Base)`);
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
      log(`NYITAS ${c.symbol} (${pos.live ? 'LIVE' : 'PAPER'}) tick ${pos.tickLower}..${pos.tickUpper}, ${cfg.positionUsd} USDC`);
    } catch (e) {
      log('nyitas hiba', c.symbol, (e as Error).message);
    }
  }
}

async function main() {
  log(`Indul: ${cfg.live ? 'LIVE' : 'PAPER'} mod, Base, Uniswap v3, USDC egyoldalu`);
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
