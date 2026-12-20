import { cfg } from './config';
import { scan } from './scanner';
import { vet } from './vetting';
import { closePosition, currentTick, markUsdc, openPosition } from './executor';
import { canOpen, exitReason } from './risk';
import { isFullyUsdc } from './ranges';
import { loadState, saveState } from './state';
import { USDC_DECIMALS } from './config';

const state = loadState();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

async function manage() {
  for (const p of [...state.positions]) {
    try {
      const tick = await currentTick(p.pool);
      const value = markUsdc(p, tick);
      const full = isFullyUsdc(tick, p.tickLower, p.tickUpper, p.usdcIsToken0);
      if (full && !p.unfilledSince) p.unfilledSince = Date.now();
      if (!full) p.unfilledSince = undefined;
      const reason = exitReason(p, tick, value);
      if (!reason) continue;
      const out = await closePosition(p, tick);
      const pnlUsd = out - Number(p.usdcInRaw) / 10 ** USDC_DECIMALS;
      state.positions = state.positions.filter((x) => x.id !== p.id);
      state.closed.push({ id: p.id, symbol: p.symbol, reason, pnlUsd, closedAt: Date.now() });
      log(`KILEPES ${p.symbol} (${p.live ? 'LIVE' : 'PAPER'}): ${reason}, PnL ${pnlUsd.toFixed(2)} USDC`);
    } catch (e) {
      log('manage hiba', p.symbol, (e as Error).message);
    }
  }
  saveState(state);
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
