import { useEffect, useLayoutEffect, useRef } from 'react';

import { POLLING_INTERVAL_FOR_APPROVAL } from '@onekeyhq/shared/src/consts/walletConsts';
import type { IEip7702Delegation } from '@onekeyhq/shared/types/approval';

export function useApprovalListRequest(scope: string) {
  const request = useRef(0);
  useLayoutEffect(
    () => () => {
      request.current += 1;
    },
    [scope],
  );
  return request;
}

// Lists without their own polling refresh only while a revocation is pending,
// so the row can leave once the delegation is cleared and an idle list never
// polls.
export function usePollPendingDelegations({
  delegations,
  enabled = true,
  refresh,
}: {
  delegations: IEip7702Delegation[] | undefined;
  enabled?: boolean;
  refresh: () => Promise<unknown>;
}) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const hasPending =
    enabled && Boolean(delegations?.some((item) => item.isPending));

  useEffect(() => {
    if (!hasPending) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The next tick is scheduled after the previous refresh settles, so a
    // slow request is never superseded by the following one.
    const schedule = () => {
      timer = setTimeout(() => {
        void refreshRef
          .current()
          .catch(() => undefined)
          .then(() => {
            if (!stopped) schedule();
          });
      }, POLLING_INTERVAL_FOR_APPROVAL);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [hasPending]);
}
