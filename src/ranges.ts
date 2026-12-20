export const tickToSqrt = (t: number) => Math.pow(1.0001, t / 2);

export function computeRange(tick: number, spacing: number, usdcIsToken0: boolean, offsetTicks: number, widthTicks: number) {
  const snap = (x: number) => Math.floor(x / spacing) * spacing;
  const off = Math.ceil(offsetTicks / spacing) * spacing;
  const width = Math.max(spacing, Math.round(widthTicks / spacing) * spacing);
  if (!usdcIsToken0) {
    // USDC = token1: a tartomany teljesen az aktualis tick ALATT van
    const tickUpper = snap(tick) - off;
    return { tickLower: tickUpper - width, tickUpper };
  }
  // USDC = token0: a tartomany teljesen az aktualis tick FELETT van
  const tickLower = snap(tick) + spacing + off;
  return { tickLower, tickUpper: tickLower + width };
}

export function liquidityFromUsdc(usdcRaw: number, usdcIsToken0: boolean, tickLower: number, tickUpper: number) {
  const sL = tickToSqrt(tickLower);
  const sU = tickToSqrt(tickUpper);
  return usdcIsToken0 ? usdcRaw / (1 / sL - 1 / sU) : usdcRaw / (sU - sL);
}

export function amountsAt(L: number, tick: number, tickLower: number, tickUpper: number) {
  const sL = tickToSqrt(tickLower);
  const sU = tickToSqrt(tickUpper);
  if (tick <= tickLower) return { amt0: L * (1 / sL - 1 / sU), amt1: 0 };
  if (tick >= tickUpper) return { amt0: 0, amt1: L * (sU - sL) };
  const sC = tickToSqrt(tick);
  return { amt0: L * (1 / sC - 1 / sU), amt1: L * (sC - sL) };
}

export function valueUsdcRaw(L: number, tick: number, tickLower: number, tickUpper: number, usdcIsToken0: boolean) {
  const { amt0, amt1 } = amountsAt(L, tick, tickLower, tickUpper);
  const p = Math.pow(1.0001, tick); // token1 raw / token0 raw
  return usdcIsToken0 ? amt0 + amt1 / p : amt1 + amt0 * p;
}

export function isFullyUsdc(tick: number, tickLower: number, tickUpper: number, usdcIsToken0: boolean) {
  return usdcIsToken0 ? tick < tickLower : tick >= tickUpper;
}
