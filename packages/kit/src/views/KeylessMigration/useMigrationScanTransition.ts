import { useCallback, useRef, useState } from 'react';

import { useFocusEffect } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';

import { getKeylessMigrationCopy } from './keylessSunsetCopy';

export function useMigrationScanTransition() {
  const { locale } = useIntl();
  const [opening, setOpening] = useState(false);
  const pending = useRef<symbol | undefined>(undefined);
  useFocusEffect(
    useCallback(() => {
      pending.current = undefined;
      setOpening(false);
      return () => {
        pending.current = undefined;
      };
    }, []),
  );

  const start = useCallback(
    async (proceed: (isCurrent: () => boolean) => void | Promise<void>) => {
      // Guard immediately: two presses can arrive before React disables the button.
      if (pending.current) return;
      const attempt = Symbol('openMigrationScan');
      pending.current = attempt;
      const isCurrent = () => pending.current === attempt;
      setOpening(true);
      try {
        // Let the loading indicator paint before the desktop runtime begins
        // checking accounts or mounting the scan. Keep it up until we leave.
        await new Promise<void>((resolve) => {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          } else {
            setTimeout(resolve, 0);
          }
        });
        if (isCurrent()) await proceed(isCurrent);
      } catch {
        if (!isCurrent()) return;
        pending.current = undefined;
        setOpening(false);
        Toast.error({
          title: getKeylessMigrationCopy(locale).step3.scanFailed,
        });
      }
    },
    [locale],
  );
  return { opening, start };
}
