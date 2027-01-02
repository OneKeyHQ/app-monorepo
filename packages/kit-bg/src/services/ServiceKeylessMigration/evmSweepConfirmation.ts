import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import {
  EVM_ADDRESS,
  EVM_QUANTITY,
  EVM_WORD,
  isRpcRecord,
} from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import {
  EKeylessMigrationConfirmationError,
  type IKeylessMigrationAssetItem,
} from '@onekeyhq/shared/types/keylessMigration';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

type ISweepContext = {
  backgroundApi: IBackgroundApi;
  native: IKeylessMigrationAssetItem;
  signal: AbortSignal;
};

const ERC20_TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// Polls recreate the context but share one signal for the sweep.
const reportedReceiptFailures = new WeakMap<AbortSignal, Set<string>>();

async function readRpc(
  { backgroundApi, native, signal }: ISweepContext,
  method:
    | 'eth_getTransactionReceipt'
    | 'eth_getBalance'
    | 'eth_blockNumber'
    | 'eth_call',
  params: unknown[],
): Promise<unknown> {
  if (signal.aborted) return undefined;
  const [value] = await backgroundApi.serviceDApp.proxyRPCCall<unknown>({
    networkId: native.networkId,
    origin: 'onekey://keyless-migration',
    request: { id: 0, jsonrpc: '2.0', method, params },
  });
  // The proxy may return a promise inside the response array.
  return value;
}

async function readMinedReceipt(
  context: ISweepContext,
  token: IKeylessMigrationAssetItem,
) {
  const { txid } = token;
  if (!txid || !EVM_WORD.test(txid)) {
    throw new OneKeyLocalError(EKeylessMigrationConfirmationError.Unavailable);
  }
  // A transport error or pending receipt has no bearing on whether it is
  // safe to resubmit a token transfer. Only a matching revert allows retry.
  const receipt = await readRpc(context, 'eth_getTransactionReceipt', [
    txid,
  ]).catch((error: unknown) => {
    const {
      signal,
      native: { networkId },
    } = context;
    const reported = reportedReceiptFailures.get(signal) ?? new Set<string>();
    if (!reported.has(networkId)) {
      reported.add(networkId);
      reportedReceiptFailures.set(signal, reported);
      const { errorName, errorCode } = buildKeylessMigrationLogError(error);
      defaultLogger.wallet.keylessMigration.evmReceiptRpcFailed({
        networkId,
        errorName,
        errorCode,
      });
    }
    return null;
  });
  if (receipt === null) return null;
  if (
    !isRpcRecord(receipt) ||
    typeof receipt.transactionHash !== 'string' ||
    receipt.transactionHash.toLowerCase() !== txid.toLowerCase() ||
    (receipt.status !== '0x1' && receipt.status !== '0x0') ||
    typeof receipt.blockNumber !== 'string' ||
    !EVM_QUANTITY.test(receipt.blockNumber)
  ) {
    throw new OneKeyLocalError(EKeylessMigrationConfirmationError.Unavailable);
  }
  return {
    reverted: receipt.status === '0x0',
    blockNumber: receipt.blockNumber,
    logs: receipt.logs,
  };
}

function addressWord(address: string) {
  return address.slice(2).toLowerCase().padStart(64, '0');
}

function matchesHex(value: unknown, expected: string | undefined) {
  return (
    typeof value === 'string' && value.toLowerCase() === expected?.toLowerCase()
  );
}

function hasTokenTransfer(logs: unknown, token: IKeylessMigrationAssetItem) {
  const { tokenAddress, sourceAddress, targetAddress, txid } = token;
  if (
    !Array.isArray(logs) ||
    !targetAddress ||
    !EVM_ADDRESS.test(targetAddress)
  )
    return false;
  const from = `0x${addressWord(sourceAddress)}`;
  const to = `0x${addressWord(targetAddress)}`;
  return logs.some((log: unknown) => {
    if (!isRpcRecord(log) || !Array.isArray(log.topics)) return false;
    return (
      (log.removed === undefined || log.removed === false) &&
      (log.transactionHash === undefined ||
        matchesHex(log.transactionHash, txid)) &&
      matchesHex(log.address, tokenAddress) &&
      log.topics.length === 3 &&
      matchesHex(log.topics[0], ERC20_TRANSFER_TOPIC) &&
      matchesHex(log.topics[1], from) &&
      matchesHex(log.topics[2], to) &&
      typeof log.data === 'string' &&
      EVM_WORD.test(log.data) &&
      new BigNumber(log.data).gt(0)
    );
  });
}

// A successful receipt can still mean transfer() returned false. Keep the
// broadcast protected unless we can prove the token left the source.
export async function readEvmReceipt(
  context: ISweepContext,
  token: IKeylessMigrationAssetItem,
) {
  const receipt = await readMinedReceipt(context, token);
  if (!receipt) return null;
  const { reverted, blockNumber, logs } = receipt;
  const result = { token, reverted, block: new BigNumber(blockNumber) };
  if (reverted || token.isNative) return result;
  const { tokenAddress, sourceAddress } = token;
  if (EVM_ADDRESS.test(tokenAddress) && EVM_ADDRESS.test(sourceAddress)) {
    if (hasTokenTransfer(logs, token)) return result;
    // Every non-native transfer spends the entire scanned balance. Pin
    // balanceOf to the mined block so a stale provider cannot prove a debit.
    const balance = await readRpc(context, 'eth_call', [
      { to: tokenAddress, data: `0x70a08231${addressWord(sourceAddress)}` },
      blockNumber,
    ]);
    if (typeof balance === 'string' && /^0x0{64}$/i.test(balance))
      return result;
  }
  throw new OneKeyLocalError(EKeylessMigrationConfirmationError.Unavailable);
}

export async function readConfirmedBalance(
  context: ISweepContext,
  lastBlock: BigNumber,
) {
  const { native, backgroundApi } = context;
  const assertAccount = async () => {
    const address = await backgroundApi.serviceAccount.getAccountAddressForApi({
      accountId: native.sourceAccountId,
      networkId: native.networkId,
    });
    if (
      !address ||
      address.toLowerCase() !== native.sourceAddress.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        EKeylessMigrationConfirmationError.BalanceUnavailable,
      );
    }
  };

  // A different backend can still be behind the receipt reader. Pin the
  // balance read to a head that includes every token transfer.
  await assertAccount();
  const head = await readRpc(context, 'eth_blockNumber', []);
  if (
    typeof head !== 'string' ||
    !EVM_QUANTITY.test(head) ||
    lastBlock.gt(head)
  ) {
    throw new OneKeyLocalError(
      EKeylessMigrationConfirmationError.BalanceUnavailable,
    );
  }
  const raw = await readRpc(context, 'eth_getBalance', [
    native.sourceAddress,
    head,
  ]);
  if (typeof raw !== 'string' || !EVM_QUANTITY.test(raw)) {
    throw new OneKeyLocalError(
      EKeylessMigrationConfirmationError.BalanceUnavailable,
    );
  }
  if (context.signal.aborted) return undefined;
  await assertAccount();
  return new BigNumber(raw).shiftedBy(-native.decimals);
}

// A top-up must not free the previous fee just because the indexer still
// reports the pre-transfer balance. Check once, without polling or retrying.
export async function readEvmFundingBalance(
  backgroundApi: IBackgroundApi,
  native: IKeylessMigrationAssetItem,
  lastDebit: IKeylessMigrationAssetItem,
) {
  const context = {
    backgroundApi,
    native,
    signal: new AbortController().signal,
  };
  const receipt = await readMinedReceipt(context, lastDebit);
  // A reverted transaction also consumed its nonce and network fee.
  return receipt
    ? readConfirmedBalance(context, new BigNumber(receipt.blockNumber))
    : undefined;
}
