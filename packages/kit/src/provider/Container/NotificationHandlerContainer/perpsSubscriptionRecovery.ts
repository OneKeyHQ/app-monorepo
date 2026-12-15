import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

export async function recoverPerpsSubscriptionsAfterNavigation(params: {
  isAppVisible: () => boolean;
  isAppLocked: () => Promise<boolean>;
  readDisabledCount: () => Promise<number>;
  recover: (disabledCount: number) => Promise<boolean>;
}): Promise<boolean> {
  let stage: 'checkEligibility' | 'readDisabledCount' | 'recover' =
    'checkEligibility';
  try {
    if (!params.isAppVisible() || (await params.isAppLocked())) {
      return false;
    }

    stage = 'readDisabledCount';
    const disabledCount = await params.readDisabledCount();
    stage = 'checkEligibility';
    if (!params.isAppVisible() || (await params.isAppLocked())) {
      return false;
    }

    stage = 'recover';
    return await params.recover(disabledCount);
  } catch {
    defaultLogger.notification.common.perpsSubscriptionRecoveryFailed(stage);
    return false;
  }
}
