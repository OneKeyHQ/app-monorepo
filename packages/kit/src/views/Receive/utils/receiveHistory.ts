import BigNumber from 'bignumber.js';

import type {
  EModalReceiveRoutes,
  IModalReceiveParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { getHistoryTxDisplayStatus } from '@onekeyhq/shared/src/utils/historyUtils';
import { getDisplayedActions } from '@onekeyhq/shared/src/utils/txActionUtils';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';
import type { IDecodedTxTransferInfo } from '@onekeyhq/shared/types/tx';

import { historyFilterTokenKey } from '../../Home/components/HistoryFilter/historyFilterUtils';
import { isStarknetPublicHistoryVisible } from '../../StarknetPrivacy/utils/starknetPrivacyUtils';

type IReceiptScope = Pick<
  IModalReceiveParamList[EModalReceiveRoutes.ReceiveHistory],
  'accountId' | 'networkId' | 'tokenIdOnNetwork' | 'isUtxo'
>;

function isPositive(asset: IDecodedTxTransferInfo) {
  const amount = new BigNumber(asset.amount);
  return amount.isFinite() && amount.gt(0);
}

// Some indexers (e.g. Alephium) use signed amounts for outgoing tokens.
function isNonZero(asset: IDecodedTxTransferInfo) {
  const amount = new BigNumber(asset.amount);
  return amount.isFinite() && !amount.isZero();
}

// Quantities in different assets are not comparable. Use the indexer's
// receipt direction, rejecting an equal or larger spend when both legs are priced.
function quotedValue(assets: IDecodedTxTransferInfo[]) {
  let value = new BigNumber(0);
  for (const asset of assets) {
    const price = new BigNumber(asset.price ?? 0);
    if (!price.isFinite() || !price.gt(0)) return undefined;
    value = value.plus(price.times(asset.amount).abs());
  }
  return value;
}

export function filterReceiveHistory(
  txs: IAccountHistoryTx[],
  { accountId, networkId, tokenIdOnNetwork, isUtxo }: IReceiptScope,
): IAccountHistoryTx[] {
  const key = historyFilterTokenKey(networkId, tokenIdOnNetwork);
  const matches = (asset: IDecodedTxTransferInfo) => {
    if (
      (asset.networkId && asset.networkId !== networkId) ||
      asset.isChange ||
      (isUtxo && asset.isOwn === false) ||
      !isPositive(asset)
    )
      return false;
    if (tokenIdOnNetwork === undefined) return true;
    if (asset.isNFT) return false;
    if (tokenIdOnNetwork === '')
      return asset.isNative || asset.tokenIdOnNetwork === '';
    return (
      !asset.isNative &&
      !!asset.tokenIdOnNetwork &&
      historyFilterTokenKey(networkId, asset.tokenIdOnNetwork) === key
    );
  };

  return txs.flatMap((tx) => {
    const { decodedTx } = tx;
    const status = getHistoryTxDisplayStatus(tx);
    if (
      decodedTx.accountId !== accountId ||
      decodedTx.payload?.type === EOnChainHistoryTxType.PrivateSend ||
      decodedTx.networkId !== networkId ||
      (status !== EDecodedTxStatus.Confirmed &&
        status !== EDecodedTxStatus.Pending) ||
      (decodedTx.status !== EDecodedTxStatus.Confirmed &&
        decodedTx.status !== status) ||
      !isStarknetPublicHistoryVisible(decodedTx.extraInfo)
    )
      return [];

    const actions = getDisplayedActions({ decodedTx });
    const allActions =
      actions === decodedTx.actions
        ? actions
        : [...actions, ...decodedTx.actions];
    if (
      allActions.some(
        ({ assetTransfer }) =>
          assetTransfer?.isInternalStaking || assetTransfer?.isInternalSwap,
      )
    )
      return [];

    const first = actions.find((action) =>
      action.assetTransfer?.receives.some(matches),
    );
    const transfer = first?.assetTransfer;
    if (!first || !transfer) return [];
    const receives = actions.flatMap(
      (action) => action.assetTransfer?.receives.filter(matches) ?? [],
    );
    const type = decodedTx.payload?.type;
    const inputs = actions.flatMap(
      (action) => action.assetTransfer?.sends.filter(isNonZero) ?? [],
    );
    let sends: IDecodedTxTransferInfo[] = [];
    if (isUtxo) {
      if (
        type === EOnChainHistoryTxType.Send ||
        (inputs.length && inputs.every((input) => input.isOwn === true)) ||
        (type !== EOnChainHistoryTxType.Receive &&
          inputs.some((input) => input.isOwn !== false))
      )
        return [];
      // Only native UTXO receipts can use the transaction's net native
      // amount. A token row (even a pre-split one) sums its matching outputs.
      if (
        type === EOnChainHistoryTxType.Receive &&
        receives.some(
          (asset) => asset.isNative || asset.tokenIdOnNetwork === '',
        )
      )
        sends = inputs;
    } else {
      // Do not double-count a leg present in both raw and display actions.
      const hasSpend = (outgoing: IDecodedTxTransferInfo[]) => {
        const spent = outgoing.filter(
          (asset) =>
            isNonZero(asset) &&
            (asset.isOwn !== false ||
              (asset.from &&
                decodedTx.owner &&
                accountUtils.getComparableAddress(asset.from) ===
                  accountUtils.getComparableAddress(decodedTx.owner))),
        );
        if (!spent.length) return false;
        if (type !== EOnChainHistoryTxType.Receive) return true;
        const assetKey = (asset: IDecodedTxTransferInfo) =>
          historyFilterTokenKey(
            networkId,
            asset.isNative ? '' : asset.tokenIdOnNetwork,
          );
        if (
          spent.some((out) =>
            receives.some((income) => assetKey(out) === assetKey(income)),
          )
        )
          return true;
        const paid = quotedValue(spent);
        const received = quotedValue(receives);
        return !!paid && !!received && paid.gte(received);
      };
      if (
        hasSpend(inputs) ||
        (actions !== decodedTx.actions &&
          hasSpend(
            decodedTx.actions.flatMap(
              (action) => action.assetTransfer?.sends ?? [],
            ),
          ))
      )
        return [];
    }
    // The shared row presents the first display action. Keep the original
    // transaction for details and project only when the displayed legs differ.
    if (
      actions.length === 1 &&
      receives.length === transfer.receives.length &&
      sends.length === transfer.sends.length
    )
      return [tx];
    const action = {
      ...first,
      assetTransfer: { ...transfer, receives, sends },
    };
    return [{ ...tx, decodedTx: { ...decodedTx, outputActions: [action] } }];
  });
}
