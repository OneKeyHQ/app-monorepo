import { useEffect, useState } from 'react';

import type { NavigationProp } from '@react-navigation/core';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParamListBase } from '@react-navigation/routers';

// The native stack reports every screen it shows. The timeout only guards
// against a report that never comes, so the screen cannot stay hidden.
const SHOWN_FALLBACK_MS = 500;

// For a tab whose own stack is the right column. Whether the detail there is
// closed but the native stack still shows it, stretched over the whole width
// its screens have again: it is to be hidden until the list has taken its place.
export function useIsLeavingColumns({
  hasDetail,
  isOnListPage,
  navigation,
}: {
  // A detail is on top, beside the list.
  hasDetail: boolean;
  isOnListPage: boolean;
  // Of the screen on top.
  navigation: NavigationProp<ParamListBase> | undefined;
}) {
  const [isDetailShown, setIsDetailShown] = useState(hasDetail);
  const isLeaving = isDetailShown && isOnListPage;
  useEffect(() => {
    const showNext = () => setIsDetailShown(hasDetail);
    if (!isLeaving) {
      showNext();
      return;
    }
    const unsubscribe = (
      navigation as NativeStackNavigationProp<ParamListBase> | undefined
    )?.addListener('transitionEnd', showNext);
    const timer = setTimeout(showNext, SHOWN_FALLBACK_MS);
    return () => {
      unsubscribe?.();
      clearTimeout(timer);
    };
  }, [hasDetail, isLeaving, navigation]);
  return isLeaving;
}
