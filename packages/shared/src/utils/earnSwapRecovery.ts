import BigNumber from 'bignumber.js';
import { z } from 'zod';

import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '../../types/swap/types';

import networkUtils from './networkUtils';

import type { IEarnSwapRecovery } from '../../types/earn/funding';
import type { ISwapTxHistory } from '../../types/swap/types';

const bounded = z.string().min(1).max(2048);
const token = z
  .object({
    networkId: bounded,
    contractAddress: z.string().max(512),
    symbol: bounded,
    decimals: z.number().int().min(0).max(255),
    isNative: z.boolean().optional(),
    name: bounded.optional(),
    logoURI: bounded.optional(),
  })
  .strict();
const side = z
  .object({
    accountId: bounded,
    networkId: bounded,
    address: bounded,
    amount: bounded,
    token,
  })
  .strict();
const schema = z
  .object({
    sender: side,
    receiver: side,
    provider: z
      .object({
        provider: bounded,
        providerName: bounded,
        providerLogo: bounded.optional(),
      })
      .strict(),
    serviceOrderId: bounded.optional(),
    orderId: bounded.optional(),
    useOrderId: z.boolean(),
    ctx: z.unknown().optional(),
    currency: z.object({ id: bounded, symbol: z.string().max(2048) }).strict(),
    createdAt: z.number().int().nonnegative().safe(),
  })
  .strict();

export function isEarnSwapRecovery(value: unknown): value is IEarnSwapRecovery {
  try {
    const encoded = JSON.stringify(value);
    return Boolean(
      encoded && encoded.length <= 32_768 && schema.safeParse(value).success,
    );
  } catch {
    return false;
  }
}

export function buildRecoveredEarnSwapHistory(
  recovery: IEarnSwapRecovery,
  txId: string,
): ISwapTxHistory {
  return {
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
    currency: recovery.currency.symbol,
    currencyId: recovery.currency.id,
    accountInfo: {
      sender: {
        accountId: recovery.sender.accountId,
        networkId: recovery.sender.networkId,
      },
      receiver: {
        accountId: recovery.receiver.accountId,
        networkId: recovery.receiver.networkId,
      },
    },
    baseInfo: {
      fromToken: recovery.sender.token,
      toToken: recovery.receiver.token,
      fromAmount: recovery.sender.amount,
      toAmount: recovery.receiver.amount,
    },
    txInfo: {
      txId,
      sender: recovery.sender.address,
      receiver: recovery.receiver.address,
      orderId: recovery.orderId,
      useOrderId: recovery.useOrderId,
    },
    swapInfo: {
      provider: recovery.provider,
      instantRate: '',
      orderId: recovery.serviceOrderId,
    },
    ctx: recovery.ctx,
    date: { created: recovery.createdAt, updated: Date.now() },
  };
}

export const EVM_ADDRESS = /^0x[0-9a-f]{40}$/i;
export const EVM_WORD = /^0x[0-9a-f]{64}$/i;
export const EVM_QUANTITY = /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i;

export const isRpcRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export type IEarnRpcRead = (
  method: string,
  params: unknown[],
) => Promise<unknown>;

export type IEarnTxRead = 'executed' | 'reverted' | 'pending' | 'unreadable';

export type IEarnProxyRpcCall = (params: {
  networkId: string;
  request: { id: number; jsonrpc: '2.0'; method: string; params: unknown[] };
  origin: string;
  skipParseResponse: boolean;
}) => Promise<unknown[]>;

type IEarnRpcEnvelope =
  | { ok: true; value: unknown }
  | { ok: false; isRpcError: boolean };

export function createEarnRpcEnvelopeReaderFromProxy(
  networkId: string,
  callProxyRpc: IEarnProxyRpcCall,
) {
  return async (
    method: string,
    params: unknown[],
  ): Promise<IEarnRpcEnvelope> => {
    const [result] = await callProxyRpc({
      networkId,
      request: { id: 0, jsonrpc: '2.0', method, params },
      origin: 'onekey://earn',
      skipParseResponse: true,
    });
    // Read a serializable envelope across the native background bridge.
    if (isRpcRecord(result) && 'jsonrpc' in result) {
      if (
        result.jsonrpc === '2.0' &&
        result.id === 0 &&
        !('error' in result) &&
        'result' in result
      ) {
        return { ok: true, value: result.result };
      }
      return {
        ok: false,
        isRpcError:
          result.jsonrpc === '2.0' && result.id === 0 && 'error' in result,
      };
    }
    return { ok: true, value: result };
  };
}

export function createEarnRpcReaderFromProxy(
  networkId: string,
  callProxyRpc: IEarnProxyRpcCall,
): IEarnRpcRead {
  const readEnvelope = createEarnRpcEnvelopeReaderFromProxy(
    networkId,
    callProxyRpc,
  );
  return async (method, params) => {
    const reply = await readEnvelope(method, params);
    return reply.ok ? reply.value : undefined;
  };
}

export type IEarnTxReceipt = {
  status: '0x0' | '0x1';
  blockHash: string;
  blockNumber: string;
  logs: unknown[];
};

export async function readEarnTxReceipt({
  readRpc,
  networkId,
  txId,
  from,
}: {
  readRpc: IEarnRpcRead;
  networkId: string;
  txId: string;
  from: string;
}): Promise<IEarnTxReceipt | null | undefined> {
  const [receipt, chainId] = await Promise.all([
    readRpc('eth_getTransactionReceipt', [txId]),
    readRpc('eth_chainId', []),
  ]);
  if (
    typeof chainId !== 'string' ||
    !EVM_QUANTITY.test(chainId) ||
    !new BigNumber(chainId).eq(networkUtils.getNetworkChainId({ networkId }))
  ) {
    return undefined;
  }
  if (receipt === null) return null;
  if (
    !isRpcRecord(receipt) ||
    (receipt.status !== '0x0' && receipt.status !== '0x1') ||
    typeof receipt.transactionHash !== 'string' ||
    receipt.transactionHash.toLowerCase() !== txId ||
    typeof receipt.from !== 'string' ||
    receipt.from.toLowerCase() !== from ||
    typeof receipt.blockHash !== 'string' ||
    !EVM_WORD.test(receipt.blockHash) ||
    typeof receipt.blockNumber !== 'string' ||
    !EVM_QUANTITY.test(receipt.blockNumber) ||
    !Array.isArray(receipt.logs)
  ) {
    return undefined;
  }
  return {
    status: receipt.status === '0x0' ? '0x0' : '0x1',
    blockHash: receipt.blockHash.toLowerCase(),
    blockNumber: receipt.blockNumber,
    logs: receipt.logs,
  };
}

export const isCanonicalReceiptBlock = (
  block: unknown,
  receipt: IEarnTxReceipt,
) =>
  isRpcRecord(block) &&
  block.number === receipt.blockNumber &&
  typeof block.hash === 'string' &&
  block.hash.toLowerCase() === receipt.blockHash;

/**
 * What the chain says of an EVM transaction and of its sender's nonce: the
 * transaction's own receipt and the latest transaction count, as any send's
 * status is read.
 */
export function createEvmTxReaders({
  networkId,
  address,
  callProxyRpc,
}: {
  networkId: string;
  address: string;
  callProxyRpc: IEarnProxyRpcCall;
}) {
  const readRpc = createEarnRpcReaderFromProxy(networkId, callProxyRpc);
  const from = address.toLowerCase();
  const isReadable =
    networkUtils.isEvmNetwork({ networkId }) && EVM_ADDRESS.test(address);
  return {
    readTx: async (txId: string): Promise<IEarnTxRead> => {
      if (!isReadable || !EVM_WORD.test(txId)) return 'unreadable';
      const receipt = await readEarnTxReceipt({
        readRpc,
        networkId,
        txId: txId.toLowerCase(),
        from,
      });
      if (receipt === null) return 'pending';
      if (!receipt) return 'unreadable';
      return receipt.status === '0x0' ? 'reverted' : 'executed';
    },
    readConfirmedNonce: async () => {
      if (!isReadable) return undefined;
      const [count, chainId] = await Promise.all([
        readRpc('eth_getTransactionCount', [from, 'latest']),
        readRpc('eth_chainId', []),
      ]);
      // A node on another chain counts another account's sends
      if (
        typeof chainId !== 'string' ||
        !EVM_QUANTITY.test(chainId) ||
        !new BigNumber(chainId).eq(
          networkUtils.getNetworkChainId({ networkId }),
        ) ||
        typeof count !== 'string' ||
        !EVM_QUANTITY.test(count)
      ) {
        return undefined;
      }
      const nonce = new BigNumber(count);
      return nonce.lte(Number.MAX_SAFE_INTEGER) ? nonce.toNumber() : undefined;
    },
  };
}
