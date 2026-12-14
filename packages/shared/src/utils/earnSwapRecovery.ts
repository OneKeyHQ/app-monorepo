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

export type IEarnFinalizedTxRead =
  | 'executed'
  | 'reverted'
  | 'pending'
  | 'unreadable';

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

function readBlockIdentity(block: unknown) {
  if (
    !isRpcRecord(block) ||
    typeof block.number !== 'string' ||
    !EVM_QUANTITY.test(block.number) ||
    typeof block.hash !== 'string' ||
    !EVM_WORD.test(block.hash)
  ) {
    return undefined;
  }
  return { number: block.number, hash: block.hash.toLowerCase() };
}

export function isReceiptFinalized(receipt: IEarnTxReceipt, block: unknown) {
  const finalized = readBlockIdentity(block);
  if (!finalized) return false;
  return (
    new BigNumber(receipt.blockNumber).lt(finalized.number) ||
    (receipt.blockNumber === finalized.number &&
      receipt.blockHash === finalized.hash)
  );
}

/**
 * Shared finalized EVM receipt and confirmed-nonce readers used by both
 * interactive Earn recovery (`kit`) and background reservation pruning (`kit-bg`).
 */
export function createFinalizedEvmTxReaders({
  networkId,
  address,
  callProxyRpc,
}: {
  networkId: string;
  address: string;
  callProxyRpc: IEarnProxyRpcCall;
}) {
  const readEnvelope = createEarnRpcEnvelopeReaderFromProxy(
    networkId,
    callProxyRpc,
  );
  const readRpc: IEarnRpcRead = async (method, params) => {
    const reply = await readEnvelope(method, params);
    return reply.ok ? reply.value : undefined;
  };
  const from = address.toLowerCase();
  const isReadable =
    networkUtils.isEvmNetwork({ networkId }) && EVM_ADDRESS.test(address);
  const readFinalized = async () =>
    readBlockIdentity(
      await readRpc('eth_getBlockByNumber', ['finalized', false]),
    );
  const isSameBlock = async (
    anchor: NonNullable<ReturnType<typeof readBlockIdentity>>,
  ) => {
    const block = readBlockIdentity(
      await readRpc('eth_getBlockByNumber', [anchor.number, false]),
    );
    return block?.number === anchor.number && block.hash === anchor.hash;
  };
  let nonceBlock: Awaited<ReturnType<typeof readFinalized>>;
  return {
    readTx: async (txId: string): Promise<IEarnFinalizedTxRead> => {
      if (!isReadable || !EVM_WORD.test(txId)) return 'unreadable';
      const [receipt, finalized] = await Promise.all([
        readEarnTxReceipt({
          readRpc,
          networkId,
          txId: txId.toLowerCase(),
          from,
        }),
        readFinalized(),
      ]);
      if (!finalized) return 'unreadable';
      if (receipt === null) {
        if (!nonceBlock) return 'pending';
        if (new BigNumber(finalized.number).lt(nonceBlock.number)) {
          return 'unreadable';
        }
        const matchesNonceBlock =
          finalized.number === nonceBlock.number
            ? finalized.hash === nonceBlock.hash
            : await isSameBlock(nonceBlock);
        return matchesNonceBlock ? 'pending' : 'unreadable';
      }
      if (!receipt || !isReceiptFinalized(receipt, finalized)) {
        return 'unreadable';
      }
      const block = await readRpc('eth_getBlockByNumber', [
        receipt.blockNumber,
        false,
      ]);
      if (!isCanonicalReceiptBlock(block, receipt)) return 'unreadable';
      return receipt.status === '0x0' ? 'reverted' : 'executed';
    },
    readConfirmedNonce: async () => {
      if (!isReadable) return undefined;
      nonceBlock = undefined;
      const finalized = await readFinalized();
      if (!finalized) return undefined;
      const [countReply, chainId] = await Promise.all([
        readEnvelope('eth_getTransactionCount', [
          from,
          { blockHash: finalized.hash, requireCanonical: true },
        ]),
        readRpc('eth_chainId', []),
      ]);
      const expectedChainId = networkUtils.getNetworkChainId({ networkId });
      const isExpectedChain = (id: unknown) =>
        typeof id === 'string' &&
        EVM_QUANTITY.test(id) &&
        new BigNumber(id).eq(expectedChainId);
      if (!isExpectedChain(chainId)) return undefined;
      let count = countReply.ok ? countReply.value : undefined;
      let anchor = finalized;
      if (!countReply.ok && countReply.isRpcError) {
        const [tagCount, tagChainId] = await Promise.all([
          readRpc('eth_getTransactionCount', [from, 'finalized']),
          readRpc('eth_chainId', []),
        ]);
        if (!isExpectedChain(tagChainId)) return undefined;
        const afterFinalized = await readFinalized();
        if (
          !afterFinalized ||
          afterFinalized.number !== finalized.number ||
          afterFinalized.hash !== finalized.hash
        ) {
          return undefined;
        }
        count = tagCount;
        anchor = afterFinalized;
      }
      if (typeof count !== 'string' || !EVM_QUANTITY.test(count)) {
        return undefined;
      }
      const nonce = new BigNumber(count);
      if (!nonce.lte(Number.MAX_SAFE_INTEGER)) return undefined;
      nonceBlock = anchor;
      return nonce.toNumber();
    },
  };
}
