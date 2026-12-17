import { useCallback, useEffect, useMemo, useRef } from 'react';

import { useInAppNotificationAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

// The flag raises the percentage bar above the Android keyboard while an
// amount input has the focus. An input that unmounts while focused never
// blurs, so the flag it raised is lowered on unmount; otherwise the bar would
// rise for the next keyboard.
export function useSwapPercentageBarFlag() {
  const [, setInAppNotification] = useInAppNotificationAtom();
  const raisedRef = useRef(false);
  const setRaised = useCallback(
    (raised: boolean) => {
      raisedRef.current = raised;
      setInAppNotification((value) => ({
        ...value,
        swapPercentageInputStageShowForNative: raised,
      }));
    },
    [setInAppNotification],
  );
  useEffect(
    () => () => {
      if (raisedRef.current) {
        setRaised(false);
      }
    },
    [setRaised],
  );
  return useMemo(
    () => ({
      raisePercentageBar: () => setRaised(true),
      lowerPercentageBar: () => setRaised(false),
    }),
    [setRaised],
  );
}
