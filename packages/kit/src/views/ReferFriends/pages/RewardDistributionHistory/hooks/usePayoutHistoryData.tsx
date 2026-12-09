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
// did, so it can be edited while the list loads. The summary loads on its
// own, apart from the list: on mount, on refresh, after an edit and whenever
// the page regains focus (the browser list has no pull to refresh). Only the
// latest request may land, so a slow one sent before an edit cannot bring
// back the old address; a failed one keeps the last summary, so the row (the
// only place to edit a set address) never disappears once shown.
export function usePayoutHistoryData(
  initialSummaryInfo?: IInviteSummary,
): IPayoutHistoryData {
  const originalData = useRef<IInvitePaidHistory['items']>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [items, setItems] = useState<IInvitePaidHistory['items']>();
  const [summaryInfo, setSummaryInfo] = useState<IInviteSummary | undefined>(
    initialSummaryInfo,
  );

  const latestSummaryRequestRef = useRef(0);
  const fetchSummaryInfo = useCallback(async () => {
    latestSummaryRequestRef.current += 1;
    const requestId = latestSummaryRequestRef.current;
    try {
      const summary =
        await backgroundApiProxy.serviceReferralCode.getSummaryInfo();
      if (requestId === latestSummaryRequestRef.current) {
        setSummaryInfo(summary);
      }
    } catch {
      // ignore
    }
  }, []);

  const onRefresh = useCallback(() => {
    setIsLoading(true);
    void fetchSummaryInfo();
    void backgroundApiProxy.serviceReferralCode
      .getInvitePaidList()
      .then(
        (list) => {
          setItems(list.items);
          originalData.current.push(...list.items);
        },
        () => {
          // Swap the loading spinner for the empty state if the first load
          // fails.
          setItems((prev) => prev ?? []);
        },
      )
      .finally(() => {
        setIsLoading(false);
      });
  }, [fetchSummaryInfo]);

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
