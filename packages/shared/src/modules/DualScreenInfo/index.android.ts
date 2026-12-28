import { useEffect, useState } from 'react';

import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import * as ExpoDevice from 'expo-device';
import { Dimensions } from 'react-native';

let isDualScreen: boolean | undefined;
export const isDualScreenDevice = () => {
  if (isDualScreen === undefined) {
    isDualScreen = ReactNativeDeviceUtils.isDualScreenDevice();
  }
  return isDualScreen;
};

const MIN_TABLET_ASPECT_RATIO = 1.6;

const isTabletScreen = () => {
  if (ExpoDevice.deviceType === ExpoDevice.DeviceType.TABLET) {
    return true;
  }
  const { width, height } = Dimensions.get('window');
  const realHeight = Math.max(width, height);
  const realWidth = Math.min(width, height);
  const aspectRatio = realHeight / realWidth;
  return aspectRatio < MIN_TABLET_ASPECT_RATIO;
};

export const isRawSpanning = () => {
  return ReactNativeDeviceUtils.isSpanning();
};

export const isSpanning = () => {
  return isRawSpanning() && isTabletScreen();
};

export const useIsSpanningInDualScreen = () => {
  const [isSpanningInDualScreen, setIsSpanningInDualScreen] = useState(() => {
    const spanning = isSpanning();
    return spanning;
  });
  useEffect(() => {
    if (!isDualScreenDevice()) {
      return;
    }
    const update = () => setIsSpanningInDualScreen(isSpanning());
    const windowListener = Dimensions.addEventListener('change', update);
    // Window dimensions and native folding state can arrive in either order.
    const spanningListener =
      ReactNativeDeviceUtils.addSpanningChangedListener(update);
    update();
    return () => {
      windowListener?.remove();
      ReactNativeDeviceUtils.removeSpanningChangedListener(spanningListener);
    };
  }, []);
  return isSpanningInDualScreen;
};

const getDualScreenInfoWidth = () => {
  const { width: windowWidth } = Dimensions.get('window');
  const { width: screenWidth } = Dimensions.get('screen');
  return isSpanning()
    ? Math.max(windowWidth, screenWidth)
    : Math.min(windowWidth, screenWidth);
};

export const useDualScreenWidth = () => {
  const [width, setWidth] = useState(() => getDualScreenInfoWidth());
  useEffect(() => {
    const update = () => setWidth(getDualScreenInfoWidth());
    const windowListener = Dimensions.addEventListener('change', update);
    const spanningListener = isDualScreenDevice()
      ? ReactNativeDeviceUtils.addSpanningChangedListener(update)
      : undefined;
    update();
    return () => {
      windowListener?.remove();
      if (spanningListener !== undefined) {
        ReactNativeDeviceUtils.removeSpanningChangedListener(spanningListener);
      }
    };
  }, []);
  return width;
};
