import type { ReactElement } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIsFocused } from '@react-navigation/core';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type {
  IInvitePaidHistory,
  IInviteSummary,
} from '@onekeyhq/shared/src/referralCode/type';

import { InviteWithdrawAddressRow } from '../components/InviteWithdrawAddressRow';

export type IPayoutHistoryData = {
  items: IInvitePaidHistory['items'] | undefined;
  isLoading: boolean;
  onRefresh: () => void;
  listHeader: ReactElement | null;
  // False shows the page skeleton instead of mounting the list.
  isListReady: boolean;
  // Spread onto the list; typed loosely because the web ListView is a
  // FlatList whose props differ from FlashList's.
  listScrollProps: Record<string, unknown>;
};

const listScrollProps: Record<string, unknown> = {};

// Web, desktop and extension render a FlatList, which is unaffected by the
// native first-open issue (see the .native file), so the list mounts at once.
// The address row starts from the summary the invite home passed in, when it
// did; a refresh reloads the summary with the list, and a failed load keeps
// the last one, so the row (the only place to edit a set address) never
// disappears once shown. The browser list has no pull to refresh, so the
// summary also reloads whenever the page regains focus.
export function usePayoutHistoryData(
  initialSummaryInfo?: IInviteSummary,
): IPayoutHistoryData {
  const originalData = useRef<IInvitePaidHistory['items']>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [items, setItems] = useState<IInvitePaidHistory['items']>();
  const [summaryInfo, setSummaryInfo] = useState<IInviteSummary | undefined>(
    initialSummaryInfo,
  );

  // Fetched again after the address is edited; a failure keeps it as is.
  const fetchSummaryInfo = useCallback(async () => {
    try {
      setSummaryInfo(
        await backgroundApiProxy.serviceReferralCode.getSummaryInfo(),
      );
    } catch {
      // ignore
    }
  }, []);

  const onRefresh = useCallback(() => {
    setIsLoading(true);
    void Promise.allSettled([
      backgroundApiProxy.serviceReferralCode.getInvitePaidList(),
      backgroundApiProxy.serviceReferralCode.getSummaryInfo(),
    ]).then(([list, summary]) => {
      if (list.status === 'fulfilled') {
        setItems(list.value.items);
        originalData.current.push(...list.value.items);
      } else {
        // Swap the loading spinner for the empty state if the first load fails.
        setItems((prev) => prev ?? []);
      }
      if (summary.status === 'fulfilled') {
        setSummaryInfo(summary.value);
      }

      setIsLoading(false);
    });
  }, []);

  useEffect(() => {
    onRefresh();
  }, [onRefresh]);

  // Only a return to the page fetches it again; `onRefresh` covers the
  // mount.
  const isFocused = useIsFocused();
  const wasFocusedRef = useRef(isFocused);
  useEffect(() => {
    if (isFocused && !wasFocusedRef.current) {
      void fetchSummaryInfo();
    }
    wasFocusedRef.current = isFocused;
  }, [fetchSummaryInfo, isFocused]);

  const listHeader = useMemo(
    () =>
      summaryInfo ? (
        <InviteWithdrawAddressRow
          summaryInfo={summaryInfo}
          fetchSummaryInfo={fetchSummaryInfo}
        />
      ) : null,
    [fetchSummaryInfo, summaryInfo],
  );

  return {
    items,
    isLoading,
    onRefresh,
    listHeader,
    isListReady: true,
    listScrollProps,
  };
}
