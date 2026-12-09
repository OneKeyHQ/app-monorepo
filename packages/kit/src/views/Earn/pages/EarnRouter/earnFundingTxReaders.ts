import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  EVM_ADDRESS,
  EVM_QUANTITY,
  EVM_WORD,
  createEarnRpcReaderFromProxy,
  createFinalizedEvmTxReaders,
  isCanonicalReceiptBlock,
  isRpcRecord,
  readEarnTxReceipt,
} from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import type {
  IEarnRpcRead,
  IEarnTxReceipt,
} from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IEarnFundingOrder } from '@onekeyhq/shared/types/earn/funding';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

export {
  EVM_ADDRESS,
  EVM_QUANTITY,
  EVM_WORD,
  isCanonicalReceiptBlock,
  isRpcRecord,
  readEarnTxReceipt,
};
export type { IEarnRpcRead, IEarnTxReceipt };

export function createEarnRpcReader(networkId: string): IEarnRpcRead {
  return createEarnRpcReaderFromProxy(networkId, (params) =>
    backgroundApiProxy.serviceDApp.proxyRPCCall<unknown>(params),
  );
}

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
 * the EVM address that signed it. A recheck can release funds only from
 * finalized evidence. A node behind the finalized nonce read may not have
 * the receipt for the transaction that took that nonce.
 */
export function createEarnFundingTxReaders({
  networkId,
  address,
}: {
  networkId: string;
  address: string;
}) {
  return createFinalizedEvmTxReaders({
    networkId,
    address,
    callProxyRpc: (params) =>
      backgroundApiProxy.serviceDApp.proxyRPCCall<unknown>(params),
  });
}
