import { useMemo } from 'react';

import { useRoute } from '@react-navigation/core';

import { getStandaloneApproval } from '@onekeyhq/shared/src/utils/extensionApproval';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';

interface IBaseQueryInfo {
  $sourceInfo?: IDappSourceInfo;
}

function useDappQuery<T = unknown>() {
  const route = useRoute();
  const params = route.params as
    | { query?: string; approvalId?: string }
    | undefined;
  const query = params?.approvalId
    ? getStandaloneApproval(params.approvalId)
    : params?.query;
  // Memoized on the raw query string rather than re-parsed per render: callers
  // destructure $sourceInfo and friends straight into hook dependency arrays,
  // and a fresh object every render invalidates every one of them. The route
  // carries a _$t stamp, so a genuinely new request changes the string and
  // re-parses.
  return useMemo(() => {
    let queryInfo: IBaseQueryInfo & T = {} as IBaseQueryInfo & T;

    try {
      if (query) {
        queryInfo = JSON.parse(query);
      }
    } catch (_error) {
      console.error('Failed to parse DApp request');
    }

    return queryInfo;
  }, [query]);
}

export default useDappQuery;
