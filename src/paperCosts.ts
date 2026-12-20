import { amountsAt } from './ranges';
import type { Position } from './types';

const env = (k: string, d: number) => (process.env[k] ? Number(process.env[k]) : d);
// Kilepeskor a token USDC-re valtasanak extra csuszasa a pool dijszintje felett (vekony memecoin poolokban nagy lehet)
const EXIT_SLIPPAGE = env('PAPER_EXIT_SLIPPAGE_PCT', 3) / 100;
// Gas + approve + mint + decrease + collect + burn + swap egy koron, USD-ben (Base-en valojaban kevesebb)
const ROUNDTRIP_COST_USD = env('PAPER_ROUNDTRIP_COST_USD', 0.5);

/**
 * Paper mod nettó ertek USDC-ben: pozicio mark-to-market ertek,
 * levonva a token eladasanak koltseget (dijszint + csuszas), a gas-t, hozzaadva a szimulalt dijat.
 */
export function paperNetValue(p: Position, tick: number, feesUsd: number): number {
  const { amt0, amt1 } = amountsAt(Number(p.liquidity), tick, p.tickLower, p.tickUpper);
  const price = Math.pow(1.0001, tick);
  const usdcRaw = p.usdcIsToken0 ? amt0 : amt1;
  const tokenValueRaw = p.usdcIsToken0 ? amt1 / price : amt0 * price;
  const exitCostRaw = tokenValueRaw * (p.fee / 1_000_000 + EXIT_SLIPPAGE);
  return (usdcRaw + tokenValueRaw - exitCostRaw) / 1e6 + feesUsd - ROUNDTRIP_COST_USD;
}
