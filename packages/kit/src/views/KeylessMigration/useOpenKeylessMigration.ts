import { useCallback } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';

export function useOpenKeylessMigration() {
  const navigation = useAppNavigation();

  const openKeylessMigration = useCallback(
    async ({ sourceWalletId }: { sourceWalletId: string }) => {
      const { openKeylessMigration: open } =
        await import('./openKeylessMigration');
      return open(navigation, sourceWalletId);
    },
    [navigation],
  );

  return { openKeylessMigration };
}
