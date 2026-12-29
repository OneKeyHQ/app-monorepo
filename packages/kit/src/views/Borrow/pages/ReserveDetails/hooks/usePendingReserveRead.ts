import { useCallback, useEffect, useRef } from 'react';

import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  type ISharedAsyncRead,
  shareAsyncRead,
} from '@onekeyhq/shared/src/utils/cacheUtils';

// A cached wallet may be temporarily unavailable during account verification.
// Join only an unfinished read of the same scope on this visit.
export function usePendingReserveRead<T>() {
  const { current: pending } = useRef(new Map<string, ISharedAsyncRead<T>>());
  const focused = useRouteIsFocusedWhenEnabled({ enabled: true });
  useEffect(() => {
    // A settlement can also start a refresh while the page is hidden.
    pending.clear();
  }, [focused, pending]);

  const read = useCallback(
    (key: string, load: () => Promise<T>) => {
      if (!pending.has(key)) pending.clear();
      return shareAsyncRead(pending, key, load);
    },
    [pending],
  );
  return { read, pending };
}
