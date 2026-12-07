/* eslint-disable @typescript-eslint/no-unused-vars */

import type { VariableVal } from '@onekeyhq/components/src/shared/tamagui';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ONBOARDING_ROUTE_DISABLE_ANIMATION_PARAM } from '@onekeyhq/shared/src/routes/onboardingv2';

import { EPageType } from '../../hocs';

import { makeHeaderScreenOptions } from './Header';
import { isFormSheetModal } from './isFormSheetModal';

import type { IScreenOptionsInfo } from './Navigator/types';
import type { IStackNavigationOptions } from './ScreenProps';
import type { RouteProp } from '@react-navigation/native';

export function clearStackNavigatorOptions(options?: {
  bgColor?: string;
}): IStackNavigationOptions {
  return {
    headerShown: false,
    animation: 'none',
  };
}

export function makeRootScreenOptions(_: {
  isVerticalLayout?: boolean;
}): IStackNavigationOptions {
  return {
    headerShown: false,
    animation: 'simple_push',
  };
}

export function makeModalOpenAnimationOptions(info: {
  isVerticalLayout?: boolean;
  optionsInfo?: IScreenOptionsInfo<any>;
}): IStackNavigationOptions {
  if (platformEnv.isNativeIOS) {
    return {
      animation: 'slide_from_bottom',
    };
  }

  if (platformEnv.isNativeAndroid) {
    return {
      animation: 'slide_from_bottom',
    };
  }

  // fallback to platform defaults animation
  return { animation: 'none' };
}

// iOS 26 applies its automatic top scroll-edge effect to the page's main list
// even under the opaque modal header, blurring the first rows when the list
// mounts late (OK-61458, OK-62750). Route options and Page.Header replace this
// object as a whole, so an override must restate `top` and never pass
// undefined or a partial object.
const MODAL_SCROLL_EDGE_EFFECTS: IStackNavigationOptions['scrollEdgeEffects'] =
  { top: 'hidden' };

export function makeModalStackNavigatorOptions({
  optionsInfo,
  bgColor,
  titleColor,
  pageType,
}: {
  bgColor: VariableVal;
  titleColor: VariableVal;
  isVerticalLayout?: boolean;
  optionsInfo?: IScreenOptionsInfo<any>;
  pageType?: EPageType;
}): IStackNavigationOptions {
  // Onboarding screens opt into the native (iOS 26 Liquid Glass) header; every
  // other modal (including fullScreenPush, e.g. ActionCenter) keeps the opaque
  // modal header path (isModelScreen) so its content stays below the bar.
  const isOnboardingScreen = pageType === EPageType.onboarding;
  let options: IStackNavigationOptions = {};

  if (platformEnv.isNativeAndroid) {
    options = {
      headerShown: true,
      animation: 'slide_from_right',
      presentation: 'modal',
      gestureDirection: 'horizontal',
      headerShadowVisible: false,
      // Android Pad modal needs to be commented out
      ...makeHeaderScreenOptions({
        isModelScreen: !isOnboardingScreen,
        isOnboardingScreen,
        navigation: optionsInfo?.navigation,
        bgColor,
        titleColor,
      }),
    };
  }

  // Android Pad
  // if (platformEnv.isNativeAndroid && !isVerticalLayout) {
  //   options = {
  //     headerShown: true,
  //     animation: 'none',
  //     presentation: 'transparentModal',
  //     contentStyle: { backgroundColor: 'transparent' },
  //   };
  // }

  if (platformEnv.isNativeIOS) {
    options = {
      headerShown: true,
      animation: 'slide_from_right',
      ...makeHeaderScreenOptions({
        isModelScreen: !isOnboardingScreen,
        isOnboardingScreen,
        navigation: optionsInfo?.navigation,
        bgColor,
        titleColor,
      }),
      // @ts-expect-error
      contentStyle: { backgroundColor: bgColor ?? 'transparent' },
    };
    // fullScreen (pushFullModal) mounts the same modal routes under the same
    // opaque header, so it must match modal. Onboarding keeps the effect for
    // its Liquid Glass header; webView and fullScreenPush are out of scope.
    if (
      platformEnv.isNativeIOS26Plus &&
      (pageType === EPageType.modal || pageType === EPageType.fullScreen)
    ) {
      options.scrollEdgeEffects = MODAL_SCROLL_EDGE_EFFECTS;
    }
  }

  // Disable modal first screen navigation.replace() animation
  if (optionsInfo?.route?.params?._disabledAnimationOfNavigate) {
    options.animation = 'none';
  }
  return options;
}

export function makeModalScreenOptions(info: {
  isVerticalLayout?: boolean;
  optionsInfo: IScreenOptionsInfo<any>;
}): IStackNavigationOptions {
  if (isFormSheetModal(info.optionsInfo.route.params)) {
    return {
      headerShown: false,
      presentation: 'formSheet',
      sheetAllowedDetents: [0.65, 1],
      sheetGrabberVisible: true,
    };
  }
  return {
    headerShown: false,
    presentation: 'modal',
    ...makeModalOpenAnimationOptions(info),
    ...(platformEnv.isNativeAndroid
      ? { gestureEnabled: true, gestureDirection: 'vertical' as const }
      : {}),
  };
}

export function makeRootModalStackOptions(params?: {
  bgColor?: string;
}): IStackNavigationOptions {
  const options: IStackNavigationOptions = {
    headerShown: false,
  };

  if (platformEnv.isNativeAndroid) {
    options.animation = 'slide_from_right';
  }

  if (params?.bgColor) {
    options.contentStyle = { backgroundColor: params.bgColor };
  }

  return options;
}

export function makeTabScreenOptions({
  navigation,
  bgColor,
  titleColor,
}: {
  navigation: any;
  bgColor: VariableVal;
  titleColor: VariableVal;
}): IStackNavigationOptions {
  const options: IStackNavigationOptions = {
    headerShown: true,
    ...makeHeaderScreenOptions({
      isRootScreen: true,
      navigation,
      bgColor,
      titleColor,
    }),
  };

  if (platformEnv.isNativeAndroid) {
    options.animation = 'slide_from_right';
  }

  return options;
}

export function makeFullScreenOptions(
  presentAsModal = false,
): IStackNavigationOptions {
  return {
    headerShown: false,
    presentation:
      platformEnv.isNativeIOS && presentAsModal ? 'fullScreenModal' : 'card',
    gestureEnabled: true,
    gestureDirection: 'vertical',
    ...makeModalOpenAnimationOptions({ isVerticalLayout: true }),
  };
}

export function makeOnboardingScreenOptions(info?: {
  isVerticalLayout?: boolean;
  optionsInfo?: IScreenOptionsInfo<any>;
}): IStackNavigationOptions {
  const routeParams = info?.optionsInfo?.route?.params as
    | Record<string, unknown>
    | undefined;
  const disableAnimation =
    routeParams?.[ONBOARDING_ROUTE_DISABLE_ANIMATION_PARAM] === true;
  const options: IStackNavigationOptions = {
    headerShown: false,
    presentation: 'card',
    gestureEnabled: platformEnv.isNativeIOS,
    gestureDirection: 'horizontal',
    animation: disableAnimation ? 'none' : 'slide_from_right',
  };
  return options;
}

// Independent factory so WebView's screen options can diverge from Onboarding's
// without coupling the two. Today the shape mirrors makeOnboardingScreenOptions;
// keep them separate so future tweaks (e.g. a different gesture config) only
// affect this surface.
export function makeWebviewScreenOptions(): IStackNavigationOptions {
  const options: IStackNavigationOptions = {
    headerShown: false,
    presentation: 'card',
    gestureEnabled: platformEnv.isNativeIOS,
    gestureDirection: 'horizontal',
    animation: 'slide_from_right',
  };
  return options;
}
