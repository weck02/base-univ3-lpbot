export const tickToSqrt = (t: number) => Math.pow(1.0001, t / 2);

/** quoteIsToken0: a WETH a pool token0-ja. Ilyenkor a tartomany az aktualis tick FELETT van, kulonben ALATTA. */
export function computeRange(tick: number, spacing: number, quoteIsToken0: boolean, offsetTicks: number, widthTicks: number) {
  const snap = (x: number) => Math.floor(x / spacing) * spacing;
  const off = Math.ceil(offsetTicks / spacing) * spacing;
  const width = Math.max(spacing, Math.round(widthTicks / spacing) * spacing);
  if (!quoteIsToken0) {
    const tickUpper = snap(tick) - off;
    return { tickLower: tickUpper - width, tickUpper };
  }
  const tickLower = snap(tick) + spacing + off;
  return { tickLower, tickUpper: tickLower + width };
}

export function liquidityFromQuote(quoteRaw: number, quoteIsToken0: boolean, tickLower: number, tickUpper: number) {
  const sL = tickToSqrt(tickLower);
  const sU = tickToSqrt(tickUpper);
  return quoteIsToken0 ? quoteRaw / (1 / sL - 1 / sU) : quoteRaw / (sU - sL);
}

export function amountsAt(L: number, tick: number, tickLower: number, tickUpper: number) {
  const sL = tickToSqrt(tickLower);
  const sU = tickToSqrt(tickUpper);
  if (tick <= tickLower) return { amt0: L * (1 / sL - 1 / sU), amt1: 0 };
  if (tick >= tickUpper) return { amt0: 0, amt1: L * (sU - sL) };
  const sC = tickToSqrt(tick);
  return { amt0: L * (1 / sC - 1 / sU), amt1: L * (sC - sL) };
}

/** A pozicio erteke WETH raw egysegben (wei). */
export function valueQuoteRaw(L: number, tick: number, tickLower: number, tickUpper: number, quoteIsToken0: boolean) {
  const { amt0, amt1 } = amountsAt(L, tick, tickLower, tickUpper);
  const p = Math.pow(1.0001, tick); // token1 raw / token0 raw
  return quoteIsToken0 ? amt0 + amt1 / p : amt1 + amt0 * p;
}

export function isFullyQuote(tick: number, tickLower: number, tickUpper: number, quoteIsToken0: boolean) {
  return quoteIsToken0 ? tick < tickLower : tick >= tickUpper;
}
