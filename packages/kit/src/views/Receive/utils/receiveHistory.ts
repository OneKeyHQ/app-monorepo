import type {
  EModalReceiveRoutes,
  IModalReceiveParamList,
} from '@onekeyhq/shared/src/routes';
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

export function filterReceiveHistory(
  txs: IAccountHistoryTx[],
  { accountId, networkId, tokenIdOnNetwork, isUtxo }: IReceiptScope,
): IAccountHistoryTx[] {
  const key = historyFilterTokenKey(networkId, tokenIdOnNetwork);
  const matches = (asset: IDecodedTxTransferInfo) => {
    if (
      (asset.networkId && asset.networkId !== networkId) ||
      asset.isChange ||
      asset.isOwn === false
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
      decodedTx.networkId !== networkId ||
      (status !== EDecodedTxStatus.Confirmed &&
        status !== EDecodedTxStatus.Pending) ||
      (decodedTx.status !== EDecodedTxStatus.Confirmed &&
        decodedTx.status !== status) ||
      !isStarknetPublicHistoryVisible(decodedTx.extraInfo)
    )
      return [];

    // Contract method names change after confirmation. Only the flow of
    // assets determines direction. UTXO inputs may belong to the sender.
    const actions = getDisplayedActions({ decodedTx });
    const sends = actions.flatMap(
      (action) => action.assetTransfer?.sends ?? [],
    );
    if (isUtxo) {
      if (
        decodedTx.payload?.type === EOnChainHistoryTxType.Send ||
        (sends.length &&
          (decodedTx.payload?.type !== EOnChainHistoryTxType.Receive ||
            sends.every((input) => input.isOwn === true)))
      )
        return [];
    } else if (
      sends.length ||
      decodedTx.actions.some((action) => action.assetTransfer?.sends.length)
    )
      return [];

    const first = actions.find((action) =>
      action.assetTransfer?.receives.some(matches),
    );
    const transfer = first?.assetTransfer;
    if (!first || !transfer) return [];
    // The shared row presents the first display action. Project only matching
    // incoming legs, leaving the original transaction intact for details.
    if (actions.length === 1 && transfer.receives.every(matches)) return [tx];
    const receives = actions.flatMap(
      (action) => action.assetTransfer?.receives.filter(matches) ?? [],
    );
    const action = {
      ...first,
      assetTransfer: { ...transfer, receives, sends },
    };
    return [{ ...tx, decodedTx: { ...decodedTx, outputActions: [action] } }];
  });
}
