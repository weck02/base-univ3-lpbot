export type Addr = `0x${string}`;

export interface Candidate {
  pool: Addr;
  token: Addr;
  symbol: string;
  liquidityUsd: number;
  vol24: number;
  change24: number;
  ageHours: number;
}

export interface PoolInfo {
  pool: Addr;
  token0: Addr;
  token1: Addr;
  fee: number;
  tickSpacing: number;
  tick: number;
  quoteIsToken0: boolean;
}

export interface Position {
  id: string;
  live: boolean;
  pool: Addr;
  token: Addr;
  symbol: string;
  quoteIsToken0: boolean;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: string;
  quoteInRaw: string;
  ethUsdAtOpen?: number;
  openedAt: number;
  unfilledSince?: number;
  nftId?: string;
  feesUsd?: number;
  lastFeeAt?: number;
}

export interface ClosedRecord {
  id: string;
  symbol: string;
  reason: string;
  pnlUsd: number;
  pnlEth?: number;
  feesUsd?: number;
  closedAt: number;
}

export interface State {
  positions: Position[];
  closed: ClosedRecord[];
}
