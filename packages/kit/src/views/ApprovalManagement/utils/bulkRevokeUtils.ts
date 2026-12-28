import BigNumber from 'bignumber.js';
import { isNil } from 'lodash';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { promiseAllSettledSlidingWindow } from '@onekeyhq/shared/src/utils/promiseAllSettledSlidingWindow';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

const GROUP_FEE_ESTIMATE_CONCURRENCY = 3;

type IRevokeGroupMember = Pick<IUnsignedTxPro, 'accountId' | 'networkId'>;

// The revokes of one account on one network are one group: their fees come
// out of the same balance, and what they need before signing is prepared for
// all of them at once.
export function getRevokeGroupKey({
  accountId,
  networkId,
}: IRevokeGroupMember) {
  return `${accountId ?? ''}__${networkId ?? ''}`;
}

// Puts the txs of a group next to each other. The groups keep the order they
// first appear in, and the txs of a group the order they have among
// themselves.
export function orderRevokeTxsByGroup<T extends IRevokeGroupMember>(
  unsignedTxs: T[],
): T[] {
  const groups = new Map<string, T[]>();
  unsignedTxs.forEach((unsignedTx) => {
    const key = getRevokeGroupKey(unsignedTx);
    const group = groups.get(key);
    if (group) {
      group.push(unsignedTx);
    } else {
      groups.set(key, [unsignedTx]);
    }
  });
  return Array.from(groups.values()).flat();
}

// The fee one revoke is expected to pay, as the page shows it and checks it
// against the balance.
export async function estimateRevokeTxFee({
  accountId,
  networkId,
  accountAddress,
  unsignedTx,
}: {
  accountId: string;
  networkId: string;
  accountAddress: string;
  unsignedTx: IUnsignedTxPro;
}) {
  const { encodedTx, estimateFeeParams } =
    await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
      accountId,
      networkId,
      encodedTx: unsignedTx.encodedTx,
    });

  const resp = await backgroundApiProxy.serviceGas.estimateFee({
    accountId,
    networkId,
    encodedTx,
    accountAddress,
  });

  const feeInfo: IFeeInfoUnit = {
    common: {
      baseFee: resp.common.baseFee,
      feeDecimals: resp.common.feeDecimals,
      feeSymbol: resp.common.feeSymbol,
      nativeDecimals: resp.common.nativeDecimals,
      nativeSymbol: resp.common.nativeSymbol,
      nativeTokenPrice: resp.common.nativeTokenPrice,
    },
    gas: resp.gas?.[1] ?? resp.gas?.[0],
    gasEIP1559: resp.gasEIP1559?.[1] ?? resp.gasEIP1559?.[0],
    feeTron: resp.feeTron?.[1] ?? resp.feeTron?.[0],
  };

  const feeResult = calculateFeeForSend({
    feeInfo,
    nativeTokenPrice: resp.common.nativeTokenPrice ?? 0,
    txSize: unsignedTx.txSize,
    estimateFeeParams,
  });

  return { feeInfo, feeResult };
}

// What a revoke takes from the balance, compared with it before signing.
export function getRevokeFeeNative({
  totalNative,
  totalNativeForDisplay,
}: {
  totalNative: string;
  totalNativeForDisplay?: string;
}) {
  return totalNativeForDisplay ?? totalNative;
}

// How much is missing, as the top-up message shows it.
export function getRevokeFillUpAmount({
  feeNative,
  nativeBalance,
}: {
  feeNative: BigNumber.Value;
  nativeBalance: BigNumber.Value;
}) {
  return new BigNumber(feeNative)
    .minus(nativeBalance)
    .sd(4, BigNumber.ROUND_UP)
    .toFixed();
}

export type IRevokeGroupPrepareResult =
  | { isReady: true }
  | {
      // The balance can't pay for the group: none of it is signed.
      isReady: false;
      fillUpAmount: string;
      nativeSymbol: string | undefined;
    };

// Runs once, before the first revoke of a group is signed, and says whether
// the group is signed at all. Whatever a group needs before signing, for all
// of its revokes at once, belongs here.
//
// For now that is one check, on a network whose txs carry no nonce (TRON):
// the balance has to cover the fees of the whole group. Each revoke is
// estimated on its own, so resources they would share (free bandwidth, staked
// energy) are counted for each of them and the sum can come out too low; the
// check of each revoke at its own turn stays the last word. A group on any
// other network is signed as it always was.
//
// Next to come on TRON, for the whole group: claiming the free energy, and
// one rental quote and one rental order instead of one per revoke.
export async function prepareRevokeGroup({
  accountId,
  networkId,
  unsignedTxs,
  nativeBalance,
  nonceRequired,
}: {
  accountId: string;
  networkId: string;
  // The revokes of the group that are still to be signed.
  unsignedTxs: IUnsignedTxPro[];
  nativeBalance: string | undefined;
  nonceRequired: boolean;
}): Promise<IRevokeGroupPrepareResult> {
  // A single revoke is checked against the balance at its own turn.
  if (nonceRequired || unsignedTxs.length < 2 || isNil(nativeBalance)) {
    return { isReady: true };
  }

  try {
    const accountAddress =
      await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
    const fees = await promiseAllSettledSlidingWindow(
      unsignedTxs.map(
        (unsignedTx) => () =>
          estimateRevokeTxFee({
            accountId,
            networkId,
            accountAddress,
            unsignedTx,
          }),
      ),
      { concurrency: GROUP_FEE_ESTIMATE_CONCURRENCY },
    );

    let groupFeeNative = new BigNumber(0);
    let nativeSymbol: string | undefined;
    fees.forEach((fee) => {
      if (!fee) {
        return;
      }
      groupFeeNative = groupFeeNative.plus(getRevokeFeeNative(fee.feeResult));
      nativeSymbol = fee.feeInfo.common.nativeSymbol;
    });

    if (groupFeeNative.lte(nativeBalance)) {
      return { isReady: true };
    }
    return {
      isReady: false,
      fillUpAmount: getRevokeFillUpAmount({
        feeNative: groupFeeNative,
        nativeBalance,
      }),
      nativeSymbol,
    };
  } catch {
    // The fees could not be read for the group. Each revoke is still checked
    // against the balance at its own turn.
    return { isReady: true };
  }
}
