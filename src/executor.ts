import { parseEventLogs } from 'viem';
import { account, publicClient, walletClient } from './chain';
import { ADDR, cfg, USDC_DECIMALS } from './config';
import { erc20Abi, npmAbi, quoterAbi, routerAbi, transferEventAbi } from './abis';
import { computeRange, liquidityFromUsdc, valueUsdcRaw } from './ranges';
import { readPool } from './vetting';
import type { Addr, Candidate, PoolInfo, Position } from './types';

const MAX_U128 = 2n ** 128n - 1n;
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

function wallet() {
  if (!walletClient || !account) throw new Error('LIVE modhoz PRIVATE_KEY szukseges');
  return { wc: walletClient, acc: account };
}

async function send(req: any) {
  const { wc } = wallet();
  const { request } = await publicClient.simulateContract({ ...req, account: wallet().acc });
  const hash = await wc.writeContract(request as any);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`tx sikertelen: ${hash}`);
  return receipt;
}

async function ensureAllowance(token: Addr, spender: Addr, amount: bigint) {
  const { acc } = wallet();
  const cur = (await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [acc.address, spender] })) as bigint;
  if (cur >= amount) return;
  await send({ address: token, abi: erc20Abi, functionName: 'approve', args: [spender, 2n ** 256n - 1n] });
}

export async function openPosition(c: Candidate, info: PoolInfo): Promise<Position> {
  const usdcRaw = BigInt(Math.round(cfg.positionUsd * 10 ** USDC_DECIMALS));
  const { tickLower, tickUpper } = computeRange(info.tick, info.tickSpacing, info.usdcIsToken0, cfg.rangeOffsetTicks, cfg.rangeWidthTicks);
  const base: Position = {
    id: `${c.pool}-${Date.now()}`,
    live: cfg.live,
    pool: c.pool,
    token: c.token,
    symbol: c.symbol,
    usdcIsToken0: info.usdcIsToken0,
    fee: info.fee,
    tickLower,
    tickUpper,
    liquidity: String(Math.floor(liquidityFromUsdc(Number(usdcRaw), info.usdcIsToken0, tickLower, tickUpper))),
    usdcInRaw: usdcRaw.toString(),
    openedAt: Date.now(),
  };
  if (!cfg.live) return base;

  const { acc } = wallet();
  await ensureAllowance(ADDR.usdc, ADDR.npm, usdcRaw);
  const minUsdc = (usdcRaw * BigInt(100 - cfg.slippagePct)) / 100n;
  const receipt = await send({
    address: ADDR.npm,
    abi: npmAbi,
    functionName: 'mint',
    args: [{
      token0: info.token0,
      token1: info.token1,
      fee: info.fee,
      tickLower,
      tickUpper,
      amount0Desired: info.usdcIsToken0 ? usdcRaw : 0n,
      amount1Desired: info.usdcIsToken0 ? 0n : usdcRaw,
      amount0Min: info.usdcIsToken0 ? minUsdc : 0n,
      amount1Min: info.usdcIsToken0 ? 0n : minUsdc,
      recipient: acc.address,
      deadline: deadline(),
    }],
  });
  const logs = parseEventLogs({ abi: transferEventAbi, logs: receipt.logs, eventName: 'Transfer' });
  const mintLog = logs.find((l) => l.address.toLowerCase() === ADDR.npm.toLowerCase() && l.args.to.toLowerCase() === acc.address.toLowerCase());
  if (!mintLog) throw new Error('NFT tokenId nem talalhato');
  const nftId = mintLog.args.tokenId;
  const pos = (await publicClient.readContract({ address: ADDR.npm, abi: npmAbi, functionName: 'positions', args: [nftId] })) as readonly any[];
  return { ...base, nftId: nftId.toString(), liquidity: (pos[7] as bigint).toString() };
}

export async function currentTick(pool: Addr) {
  return (await readPool(pool)).tick;
}

export function markUsdc(p: Position, tick: number): number {
  return valueUsdcRaw(Number(p.liquidity), tick, p.tickLower, p.tickUpper, p.usdcIsToken0) / 10 ** USDC_DECIMALS;
}

async function sellTokenToUsdc(token: Addr, fee: number) {
  const { acc } = wallet();
  const bal = (await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [acc.address] })) as bigint;
  if (bal === 0n) return;
  const quote = await publicClient.simulateContract({
    address: ADDR.quoter,
    abi: quoterAbi,
    functionName: 'quoteExactInputSingle',
    args: [{ tokenIn: token, tokenOut: ADDR.usdc, amountIn: bal, fee, sqrtPriceLimitX96: 0n }],
  });
  const out = quote.result[0] as bigint;
  const minOut = (out * BigInt(100 - cfg.slippagePct)) / 100n;
  await ensureAllowance(token, ADDR.router, bal);
  await send({
    address: ADDR.router,
    abi: routerAbi,
    functionName: 'exactInputSingle',
    args: [{ tokenIn: token, tokenOut: ADDR.usdc, fee, recipient: acc.address, amountIn: bal, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }],
  });
}

/** Visszaadja a kilepes eredmenyet USDC-ben (paper: becsult ertek; live: ténylegesen kapott USDC-delta). */
export async function closePosition(p: Position, tick: number): Promise<number> {
  if (!p.live) return markUsdc(p, tick);
  const { acc } = wallet();
  const nftId = BigInt(p.nftId!);
  const usdcBefore = (await publicClient.readContract({ address: ADDR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [acc.address] })) as bigint;

  await send({ address: ADDR.npm, abi: npmAbi, functionName: 'decreaseLiquidity', args: [{ tokenId: nftId, liquidity: BigInt(p.liquidity), amount0Min: 0n, amount1Min: 0n, deadline: deadline() }] });
  await send({ address: ADDR.npm, abi: npmAbi, functionName: 'collect', args: [{ tokenId: nftId, recipient: acc.address, amount0Max: MAX_U128, amount1Max: MAX_U128 }] });
  await send({ address: ADDR.npm, abi: npmAbi, functionName: 'burn', args: [nftId] });
  await sellTokenToUsdc(p.token, p.fee);

  const usdcAfter = (await publicClient.readContract({ address: ADDR.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [acc.address] })) as bigint;
  return Number(usdcAfter - usdcBefore) / 10 ** USDC_DECIMALS;
}
