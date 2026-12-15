import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type { IBorrowHistory } from '@onekeyhq/shared/types/staking';
import { EReplaceTxType } from '@onekeyhq/shared/types/tx';

import {
  type IBorrowAction,
  normalizeBorrowMarketAddress,
  parseBorrowTag,
} from '../../Staking/utils/utils';

export type IBorrowHistoryListItem = Omit<
  IBorrowHistory['list'][number],
  'type'
> & {
  // Local history also contains metadata-only borrow actions such as
  // setCollateral, which the remote history response does not expose.
  type: IBorrowAction;
};

export function getBorrowHistoryActionForLocalTx({
  tx,
  provider,
  networkId,
  marketAddress,
}: {
  tx: IAccountHistoryTx;
  provider: string;
  networkId: string;
  marketAddress: string;
}): IBorrowAction | undefined {
  // Keep cancellation metadata on the local transaction for pending-state
  // guards, but do not render the replacement itself as a borrow action.
  if (tx.replacedType === EReplaceTxType.Cancel) {
    return undefined;
  }

  const providerName = provider.toLowerCase();
  const parsedTags = (tx.stakingInfo?.tags ?? [])
    .map((tag) => parseBorrowTag(tag))
    .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag))
    .filter((tag) => tag.provider === providerName);

  if (parsedTags.length === 0) {
    return undefined;
  }

  const collateralTags = parsedTags.filter(
    (tag) => tag.action === 'setCollateral',
  );
  if (collateralTags.length === 0) {
    return undefined;
  }

  // New transactions carry both a legacy provider tag and a scoped tag. If a
  // scoped tag is present, only show the transaction in its own market.
  const scopedCollateralTags = collateralTags.filter(
    (tag) => tag.setCollateralScope,
  );
  if (scopedCollateralTags.length === 0) {
    // Keep older transactions visible because they predate market-scoped tags.
    return 'setCollateral';
  }

  const normalizedMarketAddress = normalizeBorrowMarketAddress({
    networkId,
    marketAddress,
  });
  return scopedCollateralTags.some((tag) => {
    const scope = tag.setCollateralScope;
    return (
      scope?.networkId === networkId &&
      scope.marketAddress === normalizedMarketAddress
    );
  })
    ? 'setCollateral'
    : undefined;
}

export function buildBorrowHistoryListItemKey(item: IBorrowHistoryListItem) {
  return [
    item.networkId,
    item.txHash,
    item.type,
    item.tokenAddress,
    item.direction,
    item.amount,
    item.timestamp,
    item.title,
  ].join(':');
}

// The history's own words for its actions, in the app's language: the
// server's filter labels and row titles come in one language only (LOANS-22)
const BORROW_HISTORY_ACTION_LABELS: Partial<Record<string, ETranslations>> = {
  all: ETranslations.global_all,
  supply: ETranslations.defi_supply,
  withdraw: ETranslations.global_withdraw,
  borrow: ETranslations.global_borrow,
  repay: ETranslations.defi_repay,
};

// The filter's order (D430): what goes in before what comes out
const BORROW_HISTORY_FILTER_ORDER = [
  'all',
  'supply',
  'withdraw',
  'borrow',
  'repay',
];

export function getBorrowHistoryActionLabelId(
  action: string | undefined,
): ETranslations | undefined {
  return action
    ? BORROW_HISTORY_ACTION_LABELS[action.toLowerCase()]
    : undefined;
}

// The filter's options: the known actions in their order and words, then
// any other the server lists, under its own label
export function getBorrowHistoryFilterItems(
  filter: Record<string, string>,
  label: (id: ETranslations) => string,
): { label: string; value: string }[] {
  const rank = (key: string) => {
    const index = BORROW_HISTORY_FILTER_ORDER.indexOf(key.toLowerCase());
    return index === -1 ? BORROW_HISTORY_FILTER_ORDER.length : index;
  };
  return Object.keys(filter)
    .toSorted((a, b) => rank(a) - rank(b))
    .map((key) => {
      const id = getBorrowHistoryActionLabelId(key);
      return { label: id ? label(id) : filter[key], value: key };
    });
}
