import { amountsAt } from './ranges';
import { ethUsd } from './price';
import type { Position } from './types';

const env = (k: string, d: number) => (process.env[k] ? Number(process.env[k]) : d);
// Kilepeskor a token WETH-re valtasanak extra csuszasa a pool dijszintje felett (vekony memecoin poolokban nagy lehet)
const EXIT_SLIPPAGE = env('PAPER_EXIT_SLIPPAGE_PCT', 3) / 100;
// Gas + approve + mint + decrease + collect + burn + swap egy koron, USD-ben (Base-en valojaban kevesebb)
const ROUNDTRIP_COST_USD = env('PAPER_ROUNDTRIP_COST_USD', 0.5);

/**
 * Paper mod netto ertek WETH-ben (ETH): pozicio mark-to-market ertek,
 * levonva a token eladasanak koltseget (dijszint + csuszas) es a gas-t, hozzaadva a szimulalt dijat.
 * A dij es a gas USD-ben ervenyes, az aktualis ETH/USD arfolyammal van atvaltva.
 */
export function paperNetValue(p: Position, tick: number, feesUsd: number): number {
  const { amt0, amt1 } = amountsAt(Number(p.liquidity), tick, p.tickLower, p.tickUpper);
  const price = Math.pow(1.0001, tick);
  const quoteRaw = p.quoteIsToken0 ? amt0 : amt1;
  const tokenValueRaw = p.quoteIsToken0 ? amt1 / price : amt0 * price;
  const exitCostRaw = tokenValueRaw * (p.fee / 1_000_000 + EXIT_SLIPPAGE);
  const eth = ethUsd();
  return (quoteRaw + tokenValueRaw - exitCostRaw) / 1e18 + feesUsd / eth - ROUNDTRIP_COST_USD / eth;
}
