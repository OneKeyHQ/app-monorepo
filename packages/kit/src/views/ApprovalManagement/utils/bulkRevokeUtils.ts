import BigNumber from 'bignumber.js';
import { isNil } from 'lodash';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { promiseAllSettledSlidingWindow } from '@onekeyhq/shared/src/utils/promiseAllSettledSlidingWindow';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IBatchResourceFee,
  IFeeInfoUnit,
  ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';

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

// The revokes of a group share what their account holds of energy and
// bandwidth (TRON), so what they take, and one rental for all of them, is
// read for the group as a whole.
export function isRevokeGroupSharingResources({
  networkId,
}: {
  networkId?: string;
}) {
  return networkUtils.isTronNetworkByNetworkId(networkId);
}

// The rental a group may take: the one on offer, unless it was switched off.
function getRevokeGroupRental({
  resourceFee,
  isRentalEnabled,
}: {
  resourceFee: IBatchResourceFee;
  isRentalEnabled: boolean;
}) {
  return isRentalEnabled ? resourceFee.rental : undefined;
}

// What the revokes of a group pay together, as the page shows it before any
// of them is signed: the rental and what still burns with it, or what they
// burn on their own. `replaced` is the fee that stands in for.
export function getRevokeGroupFee({
  resourceFee,
  isRentalEnabled,
  claimedOriginalFee,
}: {
  resourceFee: IBatchResourceFee;
  isRentalEnabled: boolean;
  // What the group would have burnt before free energy was delivered to it.
  claimedOriginalFee?: string;
}) {
  const { nativeSymbol, selfPaidFee } = resourceFee;
  const nativePrice = resourceFee.nativeTokenPrice ?? 0;
  const rental = getRevokeGroupRental({ resourceFee, isRentalEnabled });
  if (!rental) {
    return {
      amounts: [{ amount: selfPaidFee, symbol: nativeSymbol }],
      fiat: new BigNumber(selfPaidFee).times(nativePrice).toFixed(),
      replaced:
        claimedOriginalFee && new BigNumber(claimedOriginalFee).gt(selfPaidFee)
          ? { amount: claimedOriginalFee, symbol: nativeSymbol }
          : undefined,
    };
  }
  const amounts = [{ amount: rental.payAmount, symbol: rental.paySymbol }];
  if (rental.paySymbol === nativeSymbol) {
    amounts[0].amount = new BigNumber(rental.payAmount)
      .plus(rental.feeAfterRental)
      .toFixed();
  } else if (new BigNumber(rental.feeAfterRental).gt(0)) {
    amounts.push({ amount: rental.feeAfterRental, symbol: nativeSymbol });
  }
  return {
    amounts,
    fiat: new BigNumber(rental.payAmount)
      .times(rental.payPrice)
      .plus(new BigNumber(rental.feeAfterRental).times(nativePrice))
      .toFixed(),
    replaced: { amount: selfPaidFee, symbol: nativeSymbol },
  };
}

// What a group is short of before any of it is signed. Without a rental its
// balance has to cover what all its revokes burn. With one it has to cover
// the rental, what still burns with it, and the reserve the payment itself
// may take; a rental paid in a token is checked against that token.
export function getRevokeGroupShortfall({
  resourceFee,
  isRentalEnabled,
  nativeBalance,
}: {
  resourceFee: IBatchResourceFee;
  isRentalEnabled: boolean;
  nativeBalance: string | undefined;
}): { fillUpAmount: string; symbol: string } | undefined {
  const rental = getRevokeGroupRental({ resourceFee, isRentalEnabled });
  const payTokenBalance = rental?.payTokenBalance;
  if (
    rental &&
    !isNil(payTokenBalance) &&
    new BigNumber(payTokenBalance).lt(rental.payAmount)
  ) {
    return {
      fillUpAmount: getRevokeFillUpAmount({
        feeNative: rental.payAmount,
        nativeBalance: payTokenBalance,
      }),
      symbol: rental.paySymbol,
    };
  }
  // A balance that could not be read leaves the node the last word.
  if (isNil(nativeBalance)) {
    return undefined;
  }
  const requiredNative = rental
    ? new BigNumber(rental.feeAfterRental)
        .plus(rental.paymentReserve)
        .plus(isNil(payTokenBalance) ? rental.payAmount : 0)
    : new BigNumber(resourceFee.selfPaidFee);
  if (requiredNative.lte(nativeBalance)) {
    return undefined;
  }
  return {
    fillUpAmount: getRevokeFillUpAmount({
      feeNative: requiredNative,
      nativeBalance,
    }),
    symbol: resourceFee.nativeSymbol,
  };
}

// The rental terms a group is run with: what the page showed for it, with
// its switch on, when the user pressed start or retry.
export type IRevokeGroupAcceptedRental = {
  paySymbol: string;
  payAmount: string;
  // What leaves the native balance with the rental: its payment when that is
  // made in the native token, and what still burns.
  nativeCost: string;
};

export function getRevokeGroupAcceptedRental({
  resourceFee,
  isRentalEnabled,
}: {
  resourceFee: IBatchResourceFee | undefined;
  isRentalEnabled: boolean;
}): IRevokeGroupAcceptedRental | undefined {
  const rental =
    resourceFee && getRevokeGroupRental({ resourceFee, isRentalEnabled });
  if (!rental) {
    return undefined;
  }
  return {
    paySymbol: rental.paySymbol,
    payAmount: rental.payAmount,
    nativeCost: new BigNumber(rental.feeAfterRental)
      .plus(
        rental.paySymbol === resourceFee.nativeSymbol ? rental.payAmount : 0,
      )
      .toFixed(),
  };
}

// Whether a group that was started with a rental goes on with what its fresh
// estimate says. A rental is ordered on the accepted terms or better. With
// none on offer any more, the revokes may burn on their own no more than the
// rental was to take from the balance.
function isWithinAcceptedRental({
  resourceFee,
  accepted,
}: {
  resourceFee: IBatchResourceFee;
  accepted: IRevokeGroupAcceptedRental;
}) {
  const fresh = getRevokeGroupAcceptedRental({
    resourceFee,
    isRentalEnabled: true,
  });
  if (!fresh) {
    return new BigNumber(resourceFee.selfPaidFee).lte(accepted.nativeCost);
  }
  return (
    fresh.paySymbol === accepted.paySymbol &&
    new BigNumber(fresh.payAmount).lte(accepted.payAmount) &&
    new BigNumber(fresh.nativeCost).lte(accepted.nativeCost)
  );
}

// The one rental for the revokes of a group.
export type IRevokeGroupRental = {
  // Goes with every revoke it pays for.
  rentalInfo: ITronResourceRentalInfo;
  // What the order costs.
  paidFiat: string;
  // Each revoke's part of what still burns with the rented resources.
  txFeeNative: string;
  txFeeFiat: string;
  // Set once the rental is ordered and paid. The rented resources are
  // counted on until then: a revoke that is signed later pays for itself.
  validUntil?: number;
};

// What a run holds of a group from its preparation on.
export type IRevokeGroupPlan = {
  // What the group takes together, on a network whose revokes share their
  // account's resources.
  resourceFee?: IBatchResourceFee;
  // On such a network, the revokes the estimate and the rental are for. One
  // that an earlier attempt already put on the network is left out: the send
  // only replays it, and nothing is paid for it again.
  pendingUuids?: string[];
  // The rental the group was started with. It is ordered right before the
  // first of its revokes is signed.
  rental?: IRevokeGroupRental;
};

// A group is prepared before its first revoke. It is prepared again, for the
// revokes from this one on, when the rental it planned was not ordered at
// the revoke it was planned for first: that one was not signed, and a quote
// that still counts it would be paid for nothing.
export function isRevokeGroupToPrepare({
  plan,
  uuid,
}: {
  plan: IRevokeGroupPlan | undefined;
  uuid: string;
}) {
  if (!plan) {
    return true;
  }
  const { rental, pendingUuids = [] } = plan;
  return Boolean(
    rental &&
    isNil(rental.validUntil) &&
    pendingUuids[0] !== uuid &&
    pendingUuids.includes(uuid),
  );
}

// The rental a revoke is signed with while it still counts. One that has run
// out is dropped from its plan, and `expired` says so once.
export function takeRevokeTxRental({
  plan,
  uuid,
}: {
  plan: IRevokeGroupPlan | undefined;
  uuid: string;
}): IRevokeGroupRental | 'expired' | undefined {
  const { rental, pendingUuids = [] } = plan ?? {};
  if (plan && !isNil(rental?.validUntil) && Date.now() >= rental.validUntil) {
    plan.rental = undefined;
    return 'expired';
  }
  return pendingUuids.includes(uuid) ? rental : undefined;
}

// A revoke an earlier attempt already put on the network: the send only
// replays it, and it takes nothing from the balance again.
export function isRevokeOnNetwork({
  plan,
  uuid,
}: {
  plan: IRevokeGroupPlan | undefined;
  uuid: string;
}) {
  return Boolean(plan?.pendingUuids && !plan.pendingUuids.includes(uuid));
}

// Orders and pays the rental of a group, once, right before the first
// revoke it is for is signed, and returns what it cost. Throws when the order
// can't be made or paid: none of the group is signed then. Nothing when
// there was nothing to order.
export async function orderRevokeGroupRental({
  accountId,
  networkId,
  unsignedTxs,
  plan,
  uuid,
}: {
  accountId: string;
  networkId: string;
  unsignedTxs: IUnsignedTxPro[];
  plan: IRevokeGroupPlan;
  // The revoke that is signed next.
  uuid: string;
}): Promise<string | undefined> {
  const { rental, pendingUuids = [] } = plan;
  if (!rental || !isNil(rental.validUntil) || !pendingUuids.includes(uuid)) {
    return undefined;
  }
  const order =
    await backgroundApiProxy.serviceSignatureConfirm.preActionsBeforeSending({
      accountId,
      networkId,
      unsignedTxs: unsignedTxs.filter((unsignedTx) =>
        pendingUuids.includes(unsignedTx.uuid ?? ''),
      ),
      tronResourceRentalInfo: rental.rentalInfo,
    });
  // Without a payment every revoke is settled by an order of an earlier
  // attempt: the rental counts for nothing from now, and each revoke pays
  // for itself at its turn.
  rental.validUntil =
    Date.now() +
    (order?.preSendTx
      ? timerUtils.getTimeDurationMs({
          // A minute short of what was rented, for the last revoke to land,
          // and long enough for the revoke that is signed right now.
          minute: Math.max(rental.rentalInfo.resourcePrice.minutes - 1, 0.5),
        })
      : 0);
  return order?.preSendTx ? rental.paidFiat : undefined;
}

export type IRevokeGroupPrepareResult =
  | { isReady: true; plan: IRevokeGroupPlan }
  | {
      // The balance can't pay for the group: none of it is signed.
      isReady: false;
      fillUpAmount: string;
      nativeSymbol: string | undefined;
    }
  | {
      // The group was started with a rental that is no longer to be had on
      // those terms: none of it is signed. What is on offer now is shown, so
      // that another start accepts it.
      isReady: false;
      isQuoteChanged: true;
      resourceFee: IBatchResourceFee | undefined;
    };

// Runs before the first revoke of a group is signed, and says whether the
// group is signed at all. Whatever a group needs before signing, for all of
// its revokes at once, belongs here.
//
// On a network whose revokes share their account's resources (TRON) the
// revokes still to be sent are estimated as a whole. A group started with a
// rental only goes on within the terms the user accepted, and a group
// started without one pays for itself whatever is on offer now. The balance
// has to cover that: the rental, or what all the revokes burn.
//
// When that estimate fails for a group without a rental, and on a network
// whose txs carry no nonce, the balance has to cover the fees of the revokes
// estimated one by one. Shared resources are then counted for each of them
// and the sum can come out too low; the check of each revoke at its own turn
// stays the last word. A group on any other network is signed as it always
// was.
export async function prepareRevokeGroup({
  accountId,
  networkId,
  unsignedTxs,
  nativeBalance,
  nonceRequired,
  acceptedRental,
}: {
  accountId: string;
  networkId: string;
  // The revokes of the group that are still to be signed.
  unsignedTxs: IUnsignedTxPro[];
  nativeBalance: string | undefined;
  nonceRequired: boolean;
  acceptedRental: IRevokeGroupAcceptedRental | undefined;
}): Promise<IRevokeGroupPrepareResult> {
  const isSharingResources = isRevokeGroupSharingResources({ networkId });
  const sentUuids = isSharingResources
    ? await backgroundApiProxy.serviceSend.getUnsignedTxUuidsOnNetwork({
        accountId,
        networkId,
        unsignedTxs,
      })
    : [];
  const pendingTxs = unsignedTxs.filter(
    ({ uuid }) => !sentUuids.includes(uuid ?? ''),
  );
  const pendingUuids = isSharingResources
    ? pendingTxs.map(({ uuid }) => uuid ?? '')
    : undefined;
  if (isSharingResources) {
    const resourceFee = pendingTxs.length
      ? await backgroundApiProxy.serviceGas
          .estimateBatchResourceFee({
            accountId,
            networkId,
            unsignedTxs: pendingTxs,
          })
          .catch((error: unknown) => {
            defaultLogger.approval.revoke.stepFailed({
              step: 'groupEstimate',
              networkId,
              error,
            });
            return undefined;
          })
      : undefined;
    if (
      acceptedRental &&
      pendingTxs.length &&
      !(
        resourceFee &&
        isWithinAcceptedRental({ resourceFee, accepted: acceptedRental })
      )
    ) {
      return { isReady: false, isQuoteChanged: true, resourceFee };
    }
    if (resourceFee) {
      const rental = acceptedRental ? resourceFee.rental : undefined;
      const shortfall = getRevokeGroupShortfall({
        resourceFee,
        isRentalEnabled: Boolean(rental),
        nativeBalance,
      });
      if (shortfall) {
        return {
          isReady: false,
          fillUpAmount: shortfall.fillUpAmount,
          nativeSymbol: shortfall.symbol,
        };
      }
      const txFeeNative = new BigNumber(rental?.feeAfterRental ?? 0).div(
        pendingTxs.length,
      );
      return {
        isReady: true,
        plan: {
          // A rental that is not taken is not shown as taken.
          resourceFee: rental ? resourceFee : { ...resourceFee, rental },
          pendingUuids,
          rental: rental && {
            rentalInfo: rental.rentalInfo,
            paidFiat: new BigNumber(rental.payAmount)
              .times(rental.payPrice)
              .toFixed(),
            txFeeNative: txFeeNative.toFixed(),
            txFeeFiat: txFeeNative
              .times(resourceFee.nativeTokenPrice ?? 0)
              .toFixed(),
          },
        },
      };
    }
  }
  const plan: IRevokeGroupPlan = { pendingUuids };

  // A single revoke is checked against the balance at its own turn.
  if (nonceRequired || pendingTxs.length < 2 || isNil(nativeBalance)) {
    return { isReady: true, plan };
  }

  try {
    const accountAddress =
      await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
    const fees = await promiseAllSettledSlidingWindow(
      pendingTxs.map(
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
      return { isReady: true, plan };
    }
    return {
      isReady: false,
      fillUpAmount: getRevokeFillUpAmount({
        feeNative: groupFeeNative,
        nativeBalance,
      }),
      nativeSymbol,
    };
  } catch (error) {
    // The fees could not be read for the group. Each revoke is still checked
    // against the balance at its own turn.
    defaultLogger.approval.revoke.stepFailed({
      step: 'groupFeeSum',
      networkId,
      error,
    });
    return { isReady: true, plan };
  }
}
