import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useMedia } from '../../hooks';

export { SWIPE_PAGER_OFFSETS } from './utils';

/**
 * Rehookify calendar slot indexes produced by SWIPE_PAGER_OFFSETS.
 * Keep in sync with SWIPE_PAGER_OFFSETS in ./utils.
 */
export const CALENDAR_CURRENT = 0;
export const CALENDAR_PREV = 1;
export const CALENDAR_NEXT = 2;

/**
 * Swipe month navigation applies to native single-panel calendars only.
 * iPad (gtMd) keeps the dual-panel range layout; web/desktop keep buttons.
 */
export function useSwipeMonthNavEnabled(): boolean {
  const media = useMedia();
  return Boolean(platformEnv.isNative) && !media.gtMd;
}
