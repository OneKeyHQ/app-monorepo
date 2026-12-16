import { useTabContainerWidth } from '@onekeyhq/components/src/composite/Tabs/hooks';
import {
  isDualScreenDevice,
  useIsSpanningInDualScreen,
} from '@onekeyhq/shared/src/modules/DualScreenInfo';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useTabSceneWindow } from './useTabSceneWindow';

// The narrowest landscape iPad window where a modal page is much narrower than
// the window (iPad Pro 9.7" landscape is 1024pt).
const IPAD_WIDE_WINDOW_MIN_WIDTH = 1000;

export const usePageWidth = () => {
  const { width: windowWidth, height: windowHeight } = useTabSceneWindow();
  const containerWidth = useTabContainerWidth();
  const isSpanning = useIsSpanningInDualScreen();
  const usesContainerWidth = isDualScreenDevice()
    ? isSpanning
    : platformEnv.isNativeIOSPad &&
      windowWidth > windowHeight &&
      windowWidth >= IPAD_WIDE_WINDOW_MIN_WIDTH;
  return usesContainerWidth && typeof containerWidth === 'number'
    ? containerWidth
    : windowWidth;
};
