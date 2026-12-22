import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

export const DEEP_LINK_NAVIGATION_RETRY_MS = 1500;

export function getReadyDeepLinkNavigation() {
  if (appGlobals.$navigationRef?.current?.isReady()) {
    return appGlobals.$rootAppNavigation;
  }
}

export class DeepLinkNavigationUnavailable extends OneKeyLocalError {
  constructor(
    readonly resume?: (isCurrentDelivery: () => boolean) => Promise<unknown>,
    readonly isCurrent = () => true,
  ) {
    super('Deep link navigation is unavailable');
  }
}

export async function waitForDeepLinkNavigation(deferNavigation: boolean) {
  for (let attempt = 0; attempt <= 10; attempt += 1) {
    const navigation = getReadyDeepLinkNavigation();
    if (navigation) return navigation;
    if (deferNavigation) break;
    await timerUtils.wait(DEEP_LINK_NAVIGATION_RETRY_MS);
  }
  throw new DeepLinkNavigationUnavailable();
}
