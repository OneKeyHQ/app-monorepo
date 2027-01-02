import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { isTravelModeActive } from '@onekeyhq/kit/src/utils/isTravelModeActive';
import type { IRecentFeatureId } from '@onekeyhq/shared/src/consts/recentFeatures';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

/**
 * Notes that the user opened a feature. Pages are noted from navigation;
 * call this only for a feature that opens without one.
 */
export function recordRecentFeature(
  id: IRecentFeatureId,
  supersedes?: IRecentFeatureId,
) {
  // The extension has no Recent page.
  if (platformEnv.isExtension || isTravelModeActive()) return;
  // Until the restart after travel mode is switched on, the check above still
  // passes and the background refuses. A missed record needs no notice.
  void Promise.resolve(
    backgroundApiProxy.serviceSetting.recordRecentFeature({ id, supersedes }),
  ).catch(() => undefined);
}
