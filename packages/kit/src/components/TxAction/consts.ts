import BigNumber from 'bignumber.js';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type { IDecodedTxAction } from '@onekeyhq/shared/types/tx';
import { EApproveType } from '@onekeyhq/shared/types/tx';

import type { IntlShape } from 'react-intl';

export function getHistoryApprovalDisplay(
  approval: IDecodedTxAction['tokenApprove'],
  intl: IntlShape,
) {
  const increase =
    approval?.approveType === EApproveType.IncreaseAllowance ||
    approval?.approveType === EApproveType.IncreaseApproval;
  const revoke = !increase && new BigNumber(approval?.amount ?? '').eq(0);
  let id = ETranslations.global_approve;
  if (revoke) id = ETranslations.global_revoke_approve;
  else if (increase) id = ETranslations.approve_edit_increase_allowance;
  return {
    increase,
    revoke,
    title: intl.formatMessage({ id }, { symbol: approval?.symbol ?? '' }),
  };
}

// The indexer copies its localized label into the action. Only replace that
// copy, never a more specific name supplied by the decoder.
export function formatIndexedHistoryTitle({
  history,
  action,
  directionTitle,
  intl,
}: {
  history: IAccountHistoryTx;
  action?: IDecodedTxAction;
  directionTitle?: string;
  intl: IntlShape;
}) {
  const payload = history.decodedTx.payload;
  if (history.isLocalCreated !== false || !payload?.label || !action) return;
  const { type, label } = payload;
  if (
    type === EOnChainHistoryTxType.Approve &&
    action.tokenApprove?.label === label
  ) {
    return getHistoryApprovalDisplay(action.tokenApprove, intl).title;
  }
  const actionLabel =
    action.assetTransfer?.label ??
    action.functionCall?.functionName ??
    action.unknownAction?.label;
  if (actionLabel !== label) return;

  if (type === EOnChainHistoryTxType.Send)
    return intl.formatMessage({ id: ETranslations.global_send });
  if (type === EOnChainHistoryTxType.Receive)
    return intl.formatMessage({ id: ETranslations.global_receive });
  // Without parsed transfers the same generic label is stored as a function name.
  if (!type || String(type) === 'Transfer') {
    return (
      directionTitle ??
      intl.formatMessage({
        id: ETranslations.transaction__contract_interaction,
      })
    );
  }
}

// Max number of individual transfer rows rendered for a single transaction —
// both in the history list row (tableLayout expanded change column) and on the
// history detail page. Beyond this, a single "+N" overflow line is shown
// instead of listing every transfer.
//
// This bounds render work for txs that move many assets in one transaction
// (notably airdrops of thousands of NFTs — each NFT has a unique
// tokenIdOnNetwork so they don't group into one line). Without the cap, the
// list row / detail page would mount thousands of rows plus thousands of remote
// images and freeze the UI. See OK-55756.
export const MAX_DISPLAYED_TRANSFERS = 5;

// Label for the "+N" overflow row: "+N NFTs" when the hidden transfers are all
// NFTs (hardcoded — "NFT" is not translated), otherwise "+N assets" reusing the
// existing count_assets entry. Shared by the list row and the detail page.
// Callers never collapse a single trailing transfer (see MAX_DISPLAYED_TRANSFERS
// usage), so `count` is always >= 2 and the plural-only count_assets string is
// grammatically correct.
export function formatTransferOverflowLabel({
  count,
  isNFT,
  intl,
}: {
  count: number;
  isNFT: boolean;
  intl: IntlShape;
}): string {
  if (isNFT) {
    return `+${count} NFT${count > 1 ? 's' : ''}`;
  }
  return `+${intl.formatMessage(
    { id: ETranslations.count_assets },
    { count },
  )}`;
}
