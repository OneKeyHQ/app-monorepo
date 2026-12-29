import BigNumber from 'bignumber.js';

import { OneKeyError } from '@onekeyhq/shared/src/errors';
import type {
  IMarketTokenDetail,
  IMarketTokenHolder,
} from '@onekeyhq/shared/types/marketV2';

export type IMarketHolderListItem = IMarketTokenHolder & { listRank?: number };

export function getUniqueMarketHolders(holders: IMarketTokenHolder[]) {
  const uniqueHolders = new Map<string, IMarketTokenHolder | null>();
  for (const holder of holders) {
    const { accountAddress } = holder;
    const previous = uniqueHolders.get(accountAddress);
    if (previous === undefined) {
      uniqueHolders.set(accountAddress, holder);
    } else if (
      previous &&
      ((previous.amount !== holder.amount &&
        !new BigNumber(previous.amount).eq(holder.amount)) ||
        (previous.fiatValue !== holder.fiatValue &&
          !new BigNumber(previous.fiatValue).eq(holder.fiatValue)))
    ) {
      // Keep the address marked ambiguous for the rest of this response.
      uniqueHolders.set(accountAddress, null);
    }
  }
  const validHolders: IMarketHolderListItem[] = [];
  Array.from(uniqueHolders.values()).forEach((holder, index) => {
    if (holder) {
      // Preserve the source rank when an earlier wallet is omitted.
      validHolders.push(
        index === validHolders.length
          ? holder
          : { ...holder, listRank: index + 1 },
      );
    }
  });
  if (validHolders.length === 0 && uniqueHolders.size > 0) {
    throw new OneKeyError('Conflicting token holder balances');
  }
  return validHolders;
}

export function buildMarketHolderPercentages({
  holders,
  tokenDetail,
}: {
  holders: IMarketHolderListItem[];
  tokenDetail?: IMarketTokenDetail;
}) {
  if (!tokenDetail?.fdv || !tokenDetail.price) {
    return holders;
  }

  const fdv = new BigNumber(tokenDetail.fdv);
  const price = new BigNumber(tokenDetail.price);
  if (!fdv.isFinite() || !price.isFinite() || !fdv.gt(0) || !price.gt(0)) {
    return holders;
  }

  const totalSupply = fdv.dividedBy(price);
  return holders.map((holder) => {
    const holderAmount = new BigNumber(holder.amount);
    if (!holderAmount.isFinite()) {
      return holder;
    }

    return {
      ...holder,
      percentage: holderAmount
        .dividedBy(totalSupply)
        .multipliedBy(100)
        .toFixed(2),
    };
  });
}
