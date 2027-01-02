import { useCallback, useEffect, useRef } from 'react';

import { rootNavigationRef, useOnRouterChange } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { createRecentFeatureTracker } from '../../../views/RecentFeatures/utils/recentFeatureTracker';
import { recordRecentFeature } from '../../../views/RecentFeatures/utils/recordRecentFeature';

import type { INavigationStateLike } from '../../../views/RecentFeatures/utils/recentFeatureTracker';

function RecentFeaturesRecorder() {
  const trackerRef = useRef<
    ReturnType<typeof createRecentFeatureTracker> | undefined
  >(undefined);
  trackerRef.current ??= createRecentFeatureTracker();

  // Read whole and only once the container is ready. Before that the state
  // lacks keys, and its pages would look new as soon as they get them.
  const track = useCallback(() => {
    try {
      const navigation = rootNavigationRef.current;
      if (!navigation?.isReady()) return;
      trackerRef
        .current?.(navigation.getRootState() as INavigationStateLike)
        .forEach(recordRecentFeature);
    } catch {
      // Dropped without a log: the state can hold a recovery phrase, and the
      // error may quote it.
    }
  }, []);
  useOnRouterChange(track);
  // Becoming ready is not a router change, so where the app started is read
  // here. Without it the first page opened would be taken for the start.
  useEffect(
    () => rootNavigationRef.current?.addListener('ready', track),
    [track],
  );
  return null;
}

/** Notes the features opened as pages, for the Recent page. */
export function RecentFeaturesContainer() {
  // The extension has no Recent page.
  return platformEnv.isExtension ? null : <RecentFeaturesRecorder />;
}
