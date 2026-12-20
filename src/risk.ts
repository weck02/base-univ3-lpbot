import { cfg, USDC_DECIMALS } from './config';
import { isFullyUsdc } from './ranges';
import type { Position, State } from './types';

export function canOpen(state: State, pool: string): { ok: boolean; reason?: string } {
  if (state.positions.length >= cfg.maxPositions) return { ok: false, reason: 'max pozicio elerve' };
  if (state.positions.some((p) => p.pool.toLowerCase() === pool.toLowerCase())) return { ok: false, reason: 'mar van pozicio ebben a poolban' };
  const dayAgo = Date.now() - 24 * 3_600_000;
  const dayPnl = state.closed.filter((c) => c.closedAt >= dayAgo).reduce((s, c) => s + c.pnlUsd, 0);
  if (dayPnl <= -cfg.dailyLossCapUsd) return { ok: false, reason: 'napi vesztesegplafon elerve' };
  return { ok: true };
}

export function exitReason(p: Position, tick: number, valueUsd: number, now = Date.now()): string | null {
  const costUsd = Number(p.usdcInRaw) / 10 ** USDC_DECIMALS;
  const pnlPct = ((valueUsd - costUsd) / costUsd) * 100;
  if (pnlPct <= -cfg.stopLossPct) return `stop-loss (${pnlPct.toFixed(1)}%)`;
  if (pnlPct >= cfg.takeProfitPct) return `take-profit (${pnlPct.toFixed(1)}%)`;
  if ((now - p.openedAt) / 3_600_000 >= cfg.maxHoldHours) return 'max tartasi ido';
  if (isFullyUsdc(tick, p.tickLower, p.tickUpper, p.usdcIsToken0)) {
    if (p.unfilledSince && (now - p.unfilledSince) / 60_000 >= cfg.unfilledRecenterMin) return 'nem toltodott ki, ujracentralas';
  }
  return null;
}
