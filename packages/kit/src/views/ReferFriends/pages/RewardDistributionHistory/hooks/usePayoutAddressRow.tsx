import { useMemo, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IInviteSummary } from '@onekeyhq/shared/src/referralCode/type';

import { InviteWithdrawAddressRow } from '../components/InviteWithdrawAddressRow';

// The payout history's address row, the only place to edit a set payout
// address. It starts from the summary the invite home passed in, when it did,
// and reloads the summary on its own (apart from the list) on mount, on
// refresh and whenever the page regains focus, which also covers returning
// from the address editor. Only the latest request lands, so a slow one sent
// before an edit cannot bring back the old address; a failed one keeps the
// last summary, so the row never disappears once shown.
export function usePayoutAddressRow(initialSummaryInfo?: IInviteSummary) {
  // Stays true once the row is final (shown, or its first request finished
  // without it), so a later reload never takes it back.
  const [isAddressSettled, setIsAddressSettled] = useState(
    initialSummaryInfo !== undefined,
  );
  const { result: summaryInfo, run } = usePromiseResult(
    () => backgroundApiProxy.serviceReferralCode.getSummaryInfo(),
    [],
    {
      initResult: initialSummaryInfo,
      keepResultIfError: true,
      revalidateOnFocus: true,
      onIsLoadingChange: (loading) => {
        if (!loading) {
          setIsAddressSettled(true);
        }
      },
    },
  );

  const addressRow = useMemo(
    () =>
      summaryInfo ? (
        <InviteWithdrawAddressRow
          summaryInfo={summaryInfo}
          fetchSummaryInfo={run}
        />
      ) : null,
    [run, summaryInfo],
  );

  return {
    addressRow,
    reloadAddress: run,
    isAddressSettled,
  };
}
