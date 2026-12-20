import { createPublicClient, createWalletClient, http } from 'viem';
import { base } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import { cfg } from './config';

export const publicClient = createPublicClient({ chain: base, transport: http(cfg.rpcUrl) });
export const account = cfg.privateKey ? privateKeyToAccount(cfg.privateKey) : undefined;
export const walletClient = account
  ? createWalletClient({ account, chain: base, transport: http(cfg.rpcUrl) })
  : undefined;
