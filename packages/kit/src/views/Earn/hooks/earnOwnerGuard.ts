import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { isEarnDesktopDesignPlatform } from './useEarnLayout';

// An external wallet goes through the shared verified-owner guards (windows,
// lists, holdings) on every non-native platform. On the apps they stay off
// until the phone design's pass brings them; the fee and external-funds
// checks, which read the owner themselves, already run there.
export function isEarnOwnerGuardedAccount(
  accountId: string | undefined,
): boolean {
  return (
    isEarnDesktopDesignPlatform() &&
    !!accountId &&
    accountUtils.isExternalAccount({ accountId })
  );
}
