import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IEarnFundingOrder } from '@onekeyhq/shared/types/earn/funding';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import type { IEarnFundingTxRead } from '../../tasks/earnFundingTxOutcome';

// What an Earn funding record keeps of its send (its nonce and order), and
// what the chain says about the send, read through the app's RPC proxy

export const EVM_ADDRESS = /^0x[0-9a-f]{40}$/i;
export const EVM_WORD = /^0x[0-9a-f]{64}$/i;
export const EVM_QUANTITY = /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i;

export const isRpcRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export type IEarnRpcRead = (
  method: string,
  params: unknown[],
) => Promise<unknown>;

export function createEarnRpcReader(networkId: string): IEarnRpcRead {
  return async (method, params) => {
    const [result] = await backgroundApiProxy.serviceDApp.proxyRPCCall<unknown>(
      {
        networkId,
        request: { id: 0, jsonrpc: '2.0', method, params },
        origin: 'onekey://earn',
        skipParseResponse: true,
      },
    );
    // Read a serializable envelope across the native background bridge.
    if (isRpcRecord(result) && 'jsonrpc' in result) {
      return result.jsonrpc === '2.0' &&
        result.id === 0 &&
        !('error' in result) &&
        'result' in result
        ? result.result
        : undefined;
    }
    return result;
  };
}

export type IEarnTxReceipt = {
  status: '0x0' | '0x1';
  blockHash: string;
  blockNumber: string;
  logs: unknown[];
};

// The node's receipt for the transaction sent by `from` on this network.
// null: the node has none for it (yet); undefined: what came back is not one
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
  )
    return undefined;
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
  )
    return undefined;
  return {
    status: receipt.status === '0x0' ? '0x0' : '0x1',
    blockHash: receipt.blockHash.toLowerCase(),
    blockNumber: receipt.blockNumber,
    logs: receipt.logs,
  };
}

// The receipt's block is the one the node has at that height, not a reorged one
export const isCanonicalReceiptBlock = (
  block: unknown,
  receipt: IEarnTxReceipt,
) =>
  isRpcRecord(block) &&
  block.number === receipt.blockNumber &&
  typeof block.hash === 'string' &&
  block.hash.toLowerCase() === receipt.blockHash;

/**
 * The sender's nonce of a funding send, kept so a recheck can rule out the
 * send and History's replacements of it (PR-30). Only for a send this
 * wallet signed on EVM: an external wallet signs with a nonce of its own
 * choosing, so the one OneKey suggested proves nothing
 */
export function getEarnFundingNonce(
  sender: { accountId: string; networkId: string },
  sent?: ISendTxOnSuccessData,
) {
  const nonce = sent?.decodedTx?.nonce;
  return nonce !== undefined &&
    Number.isSafeInteger(nonce) &&
    nonce >= 0 &&
    networkUtils.isEvmNetwork({ networkId: sender.networkId }) &&
    !accountUtils.isExternalAccount({ accountId: sender.accountId })
    ? nonce
    : undefined;
}

const MAX_ORDER_TAGS = 16;

const isOrderField = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 256;

/**
 * The Earn order a deposit's send reports to, kept with its claim so a send
 * recovered after a restart can still be reported (#99). Only what the
 * record accepts: a field it refuses would fail the claim, and so the send
 */
export function toEarnFundingOrder(
  orderId: string | undefined,
  stakingInfo?: IStakingInfo,
): IEarnFundingOrder | undefined {
  if (!isOrderField(orderId)) return undefined;
  const { label, protocol, tags } = stakingInfo ?? {};
  return {
    orderId,
    ...(Object.values<unknown>(EEarnLabels).includes(label) ? { label } : {}),
    ...(isOrderField(protocol) ? { protocol } : {}),
    ...(Array.isArray(tags) &&
    tags.length <= MAX_ORDER_TAGS &&
    tags.every(isOrderField)
      ? { tags }
      : {}),
  };
}

/**
 * The chain reads resolveEarnFundingTxOutcome decides a funding send by, for
 * the EVM address that signed it (PR-30, G3.7). No receipt counts as none
 * only from a node at least as far along as the one that read the nonce:
 * a node behind it may not have the receipt that took that nonce yet
 */
export function createEarnFundingTxReaders({
  networkId,
  address,
}: {
  networkId: string;
  address: string;
}) {
  const readRpc = createEarnRpcReader(networkId);
  const from = address.toLowerCase();
  const isReadable =
    networkUtils.isEvmNetwork({ networkId }) && EVM_ADDRESS.test(address);
  const readHead = async () => {
    const head = await readRpc('eth_blockNumber', []);
    return typeof head === 'string' && EVM_QUANTITY.test(head)
      ? new BigNumber(head)
      : undefined;
  };
  let nonceHead: BigNumber | undefined;
  return {
    readTx: async (txId: string): Promise<IEarnFundingTxRead> => {
      if (!isReadable || !EVM_WORD.test(txId)) return 'unreadable';
      const [receipt, head] = await Promise.all([
        readEarnTxReceipt({
          readRpc,
          networkId,
          txId: txId.toLowerCase(),
          from,
        }),
        readHead(),
      ]);
      if (receipt === null)
        return head && (!nonceHead || head.gte(nonceHead))
          ? 'pending'
          : 'unreadable';
      if (!receipt) return 'unreadable';
      const block = await readRpc('eth_getBlockByNumber', [
        receipt.blockNumber,
        false,
      ]);
      if (!isCanonicalReceiptBlock(block, receipt)) return 'unreadable';
      return receipt.status === '0x0' ? 'reverted' : 'executed';
    },
    // The sender's transaction count at the head: the nonce the next mined
    // transaction takes
    readConfirmedNonce: async () => {
      if (!isReadable) return undefined;
      const [count, chainId, head] = await Promise.all([
        readRpc('eth_getTransactionCount', [from, 'latest']),
        readRpc('eth_chainId', []),
        readHead(),
      ]);
      if (
        typeof chainId !== 'string' ||
        !EVM_QUANTITY.test(chainId) ||
        !new BigNumber(chainId).eq(
          networkUtils.getNetworkChainId({ networkId }),
        ) ||
        typeof count !== 'string' ||
        !EVM_QUANTITY.test(count) ||
        !head
      )
        return undefined;
      const nonce = new BigNumber(count);
      if (!nonce.lte(Number.MAX_SAFE_INTEGER)) return undefined;
      nonceHead = head;
      return nonce.toNumber();
    },
  };
}
