import 'dotenv/config';

const num = (k: string, d: number) => (process.env[k] !== undefined && process.env[k] !== '' ? Number(process.env[k]) : d);

export const ADDR = {
  npm: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
  factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
  quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
  router: '0x2626664c2603336E57B271c5C0b26F421741e481',
  weth: '0x4200000000000000000000000000000000000006',
} as const;

export const QUOTE_DECIMALS = 18;

export const cfg = {
  live: process.env.LIVE === 'true',
  rpcUrl: process.env.BASE_RPC_URL ?? 'https://mainnet.base.org',
  privateKey: (process.env.PRIVATE_KEY || undefined) as `0x${string}` | undefined,
  positionUsd: num('POSITION_USD', 20),
  maxPositions: num('MAX_POSITIONS', 3),
  minLiquidityUsd: num('MIN_LIQUIDITY_USD', 50000),
  minVolumeUsd: num('MIN_VOLUME_USD', 100000),
  minTurnover: num('MIN_TURNOVER', 0.5),
  minAgeHours: num('MIN_AGE_HOURS', 24),
  allowedFees: (process.env.ALLOWED_FEES ?? '3000,10000').split(',').map(Number),
  rangeOffsetTicks: num('RANGE_OFFSET_TICKS', 100),
  rangeWidthTicks: num('RANGE_WIDTH_TICKS', 1500),
  stopLossPct: num('STOP_LOSS_PCT', 15),
  takeProfitPct: num('TAKE_PROFIT_PCT', 20),
  maxHoldHours: num('MAX_HOLD_HOURS', 48),
  unfilledRecenterMin: num('UNFILLED_RECENTER_MINUTES', 120),
  recenterMinShiftTicks: num('RECENTER_MIN_SHIFT_TICKS', 120),
  dailyLossCapUsd: num('DAILY_LOSS_CAP_USD', 30),
  slippagePct: num('SLIPPAGE_PCT', 1),
  scanIntervalSec: num('SCAN_INTERVAL_SEC', 300),
  manageIntervalSec: num('MANAGE_INTERVAL_SEC', 60),
};
