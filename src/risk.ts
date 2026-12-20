import { cfg, QUOTE_DECIMALS } from './config';
import { computeRange, isFullyQuote } from './ranges';
import type { Position, State } from './types';

// Uniswap v3 standard dijszintek -> tickSpacing
const SPACING: Record<number, number> = { 100: 1, 500: 10, 3000: 60, 10000: 200 };

export function canOpen(state: State, pool: string): { ok: boolean; reason?: string } {
  if (state.positions.length >= cfg.maxPositions) return { ok: false, reason: 'max pozicio elerve' };
  if (state.positions.some((p) => p.pool.toLowerCase() === pool.toLowerCase())) return { ok: false, reason: 'mar van pozicio ebben a poolban' };
  const dayAgo = Date.now() - 24 * 3_600_000;
  const dayPnl = state.closed.filter((c) => c.closedAt >= dayAgo).reduce((s, c) => s + c.pnlUsd, 0);
  if (dayPnl <= -cfg.dailyLossCapUsd) return { ok: false, reason: 'napi vesztesegplafon elerve' };
  return { ok: true };
}

/**
 * valueEth: a pozicio (netto) erteke WETH-ben. A stop-loss/take-profit a WETH-ben mert hozamra vonatkozik.
 * Ujracentralas: a ki nem toltott (tartomanyon kivuli) pozicio nem kockaztat semmit, ezert csak akkor lepunk ki,
 * ha az uj tartomany legalabb max(RECENTER_MIN_SHIFT_TICKS, 2 x tickSpacing) tickkel kozelebb lenne az arhoz.
 * Kulonben az idozito ujraindul (mellékhatas: p.unfilledSince) es a pozicio marad.
 */
export function exitReason(p: Position, tick: number, valueEth: number, now = Date.now()): string | null {
  const costEth = Number(p.quoteInRaw) / 10 ** QUOTE_DECIMALS;
  const pnlPct = ((valueEth - costEth) / costEth) * 100;
  if (pnlPct <= -cfg.stopLossPct) return `stop-loss (${pnlPct.toFixed(1)}%)`;
  if (pnlPct >= cfg.takeProfitPct) return `take-profit (${pnlPct.toFixed(1)}%)`;
  if ((now - p.openedAt) / 3_600_000 >= cfg.maxHoldHours) return 'max tartasi ido';
  if (isFullyQuote(tick, p.tickLower, p.tickUpper, p.quoteIsToken0)) {
    if (p.unfilledSince && (now - p.unfilledSince) / 60_000 >= cfg.unfilledRecenterMin) {
      const spacing = SPACING[p.fee] ?? 1;
      const next = computeRange(tick, spacing, p.quoteIsToken0, cfg.rangeOffsetTicks, cfg.rangeWidthTicks);
      const shift = p.quoteIsToken0 ? p.tickLower - next.tickLower : next.tickUpper - p.tickUpper;
      if (shift >= Math.max(cfg.recenterMinShiftTicks, 2 * spacing)) return `nem toltodott ki, ujracentralas (${shift} tick)`;
      p.unfilledSince = now;
    }
  }
  return null;
}
