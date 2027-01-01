import type {
  EModalReceiveRoutes,
  IModalReceiveParamList,
} from '@onekeyhq/shared/src/routes';
import { getHistoryTxDisplayStatus } from '@onekeyhq/shared/src/utils/historyUtils';
import { getDisplayedActions } from '@onekeyhq/shared/src/utils/txActionUtils';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import {
  getHistoryFilterCategory,
  historyFilterTokenKey,
} from '../../Home/components/HistoryFilter/historyFilterUtils';

import type { IntlShape } from 'react-intl';

// The service can include locally cached rows outside a token query. Only the
// incoming leg can match, never a spent token, an approval or a ticker.
export function filterReceiveHistory(
  txs: IAccountHistoryTx[],
  {
    accountId,
    networkId,
    tokenIdOnNetwork,
    isUtxo,
  }: Pick<
    IModalReceiveParamList[EModalReceiveRoutes.ReceiveHistory],
    'accountId' | 'networkId' | 'tokenIdOnNetwork' | 'isUtxo'
  >,
  intl: IntlShape,
) {
  const key =
    tokenIdOnNetwork === undefined
      ? undefined
      : historyFilterTokenKey(networkId, tokenIdOnNetwork);
  return txs.filter((tx) => {
    const { decodedTx } = tx;
    const status = getHistoryTxDisplayStatus(tx);
    if (
      decodedTx.accountId !== accountId ||
      decodedTx.networkId !== networkId ||
      (status !== EDecodedTxStatus.Confirmed &&
        status !== EDecodedTxStatus.Pending) ||
      (decodedTx.status !== EDecodedTxStatus.Confirmed &&
        decodedTx.status !== status) ||
      getHistoryFilterCategory(tx, intl, isUtxo) !== 'receive'
    ) {
      return false;
    }
    const transfer = getDisplayedActions({ decodedTx })[0]?.assetTransfer;
    return transfer?.receives.some((asset) => {
      if (
        (asset.networkId && asset.networkId !== networkId) ||
        asset.isChange ||
        asset.isOwn === false
      )
        return false;
      if (!key) return true;
      if (asset.isNFT) return false;
      if (tokenIdOnNetwork === '')
        return asset.isNative || asset.tokenIdOnNetwork === '';
      return (
        !asset.isNative &&
        !!asset.tokenIdOnNetwork &&
        historyFilterTokenKey(networkId, asset.tokenIdOnNetwork) === key
      );
    });
  });
}
