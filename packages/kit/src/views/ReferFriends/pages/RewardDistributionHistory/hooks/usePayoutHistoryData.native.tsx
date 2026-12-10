import { useCallback, useEffect, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type {
  IInvitePaidHistory,
  IInviteSummary,
} from '@onekeyhq/shared/src/referralCode/type';

import { usePayoutAddressRow } from './usePayoutAddressRow';

import type { IPayoutHistoryData } from './usePayoutHistoryData';

// FlashList v2 enables maintainVisibleContentPosition by default. Pull to
// refresh replaces every section, and mVCP would re-anchor the offset against
// the automatic modal inset.
const listScrollProps: Record<string, unknown> = {
  maintainVisibleContentPosition: {
    disabled: true,
  },
};

// The list mounts once, with its final header and rows: only after both the
// list and the address row have settled. Mounting it empty and growing it
// under the automatic modal inset pushed the address row under the header and
// froze the list on the first open (OK-64624).
export function usePayoutHistoryData(
  initialSummaryInfo?: IInviteSummary,
): IPayoutHistoryData {
  const originalData = useRef<IInvitePaidHistory['items']>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [items, setItems] = useState<IInvitePaidHistory['items']>();
  const { addressRow, reloadAddress, isAddressSettled } =
    usePayoutAddressRow(initialSummaryInfo);

  const loadList = useCallback(() => {
    setIsLoading(true);
    void Promise.allSettled([
      backgroundApiProxy.serviceReferralCode.getInvitePaidList(),
    ]).then(([list]) => {
      if (list.status === 'fulfilled') {
        setItems(list.value.items);
        originalData.current.push(...list.value.items);
      } else {
        // Leave the skeleton for the empty state if the first load fails.
        setItems((prev) => prev ?? []);
      }

      setIsLoading(false);
    });
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const onRefresh = useCallback(() => {
    loadList();
    void reloadAddress();
  }, [loadList, reloadAddress]);

  return {
    items,
    isLoading,
    onRefresh,
    listHeader: addressRow,
    isListReady: items !== undefined && isAddressSettled,
    listScrollProps,
  };
}
