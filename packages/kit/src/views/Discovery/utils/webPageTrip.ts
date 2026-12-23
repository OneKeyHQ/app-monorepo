import { useEffect } from 'react';

import {
  isNativeTablet,
  rootNavigationRef,
  switchTabAsync,
  useOnRouterChange,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

// Web pages live in the Discover tab. While a phone user is on a page they
// opened from another tab, this holds that tab, so that closing the page goes
// back to it. The trip belongs to that one web tab, whatever is loaded in it.
let trip: { originTab: ETabRoutes; webTabId: string } | undefined;

/** The bottom tab the user is on, also under an overlay. */
function getShownTab() {
  const main = rootNavigationRef.current
    ?.getRootState()
    ?.routes?.find(({ name }) => name === ERootRoutes.Main)?.state;
  return main?.routes?.[main.index ?? 0]?.name as ETabRoutes | undefined;
}

/** The tab that closing a web page opened now goes back to, if any. */
export function getWebPageOriginTab() {
  if (!platformEnv.isNative || isNativeTablet()) {
    return undefined;
  }
  const tab = getShownTab();
  return tab === ETabRoutes.Discovery ? undefined : tab;
}

/** Shows Discover, where the page has just been opened. */
export async function showOpenedWebPage(webTabId: string) {
  // The user may have picked another tab while the page was opening.
  const originTab = getWebPageOriginTab();
  await switchTabAsync(ETabRoutes.Discovery);
  trip = originTab ? { originTab, webTabId } : undefined;
}

/**
 * Runs `close`, which closes or hides the page the user is on. The tab they
 * came from is shown first, so that the home of Discover does not flash.
 * `isReturned` says so, because this has then removed any overlay as well.
 */
export async function closeWebPage(close: (isReturned: boolean) => void) {
  const originTab = trip?.originTab;
  trip = undefined;
  if (!originTab) {
    close(false);
    return;
  }
  try {
    await switchTabAsync(originTab);
    await timerUtils.wait(100);
  } finally {
    close(true);
  }
}

/** Ends the trip when the user leaves the page without closing it. */
export function useWebPageTripEnd({
  webTabId,
  isPageShown,
}: {
  webTabId?: string | null;
  isPageShown: boolean;
}) {
  useOnRouterChange(() => {
    if (getShownTab() !== ETabRoutes.Discovery) {
      trip = undefined;
    }
  });
  useEffect(() => {
    if (!isPageShown || trip?.webTabId !== webTabId) {
      trip = undefined;
    }
  }, [isPageShown, webTabId]);
}
