import { useRef } from 'react';

import { useOnRouterChange } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { createRecentFeatureTracker } from '../../../views/RecentFeatures/utils/recentFeatureTracker';
import { recordRecentFeature } from '../../../views/RecentFeatures/utils/recordRecentFeature';

import type { INavigationStateLike } from '../../../views/RecentFeatures/utils/recentFeatureTracker';

function RecentFeaturesRecorder() {
  const trackerRef = useRef<
    ReturnType<typeof createRecentFeatureTracker> | undefined
  >(undefined);
  trackerRef.current ??= createRecentFeatureTracker();

  useOnRouterChange((state) => {
    try {
      trackerRef
        .current?.(state as INavigationStateLike | undefined)
        .forEach(({ id, supersedes }) => recordRecentFeature(id, supersedes));
    } catch {
      // Dropped without a log: the state can hold a recovery phrase, and the
      // error may quote it.
    }
  });
  return null;
}

/** Notes the features opened as pages, for the Recent page. */
export function RecentFeaturesContainer() {
  // The extension has no Recent page.
  return platformEnv.isExtension ? null : <RecentFeaturesRecorder />;
}
