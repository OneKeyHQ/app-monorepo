import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useIsFocused, useRoute } from '@react-navigation/native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import {
  DesktopDragZoneBox,
  EPageType,
  Spinner,
  Stack,
  Theme,
  acquireNativeTabletRealWidthMedia,
  popToMainRoute,
  releaseNativeTabletRealWidthMedia,
  setGlassHeaderUIStyle,
  setSystemBarsOverride,
  useThemeName,
} from '@onekeyhq/components';
import { RootModalNavigator } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalSettingRoutes,
  type EOnboardingV2Routes,
} from '@onekeyhq/shared/src/routes';
import type { EFullScreenPushRoutes } from '@onekeyhq/shared/src/routes/fullScreenPush';

import useAppNavigation from '../../hooks/useAppNavigation';
import { useSetSplitViewDetailFullscreen } from '../../provider/Container/TableSplitViewContainer/SplitViewDetailFullscreenContext';
import {
  openTravelModeSettingsWithAdmission,
  shouldRedirectOnboardingToTravelMode,
} from '../../utils/onboardingEntryGate';
import { AndroidConfirmSheet } from '../../views/SignatureConfirm/components/ConfirmSheet/AndroidConfirmSheet';
import { ConfirmSheetHeightProvider } from '../../views/SignatureConfirm/components/ConfirmSheet/ConfirmSheetHeight';

import {
  fullScreenPushRouterConfig,
  modalRouter,
  onboardingRouterV2Config,
} from './router';

export function ModalNavigator({
  pageType,
  isJsStack,
}: {
  pageType?: EPageType;
  isJsStack?: boolean;
}) {
  const { params } = useRoute();
  const navigator = (
    <RootModalNavigator<EModalRoutes>
      config={modalRouter}
      pageType={pageType}
      isJsStack={isJsStack}
    />
  );
  if (
    platformEnv.isNativeIOS &&
    params &&
    'tradingViewFullscreen' in params &&
    params.tradingViewFullscreen === true
  ) {
    // The underlying detail still reports portrait insets. Measure this modal's
    // landscape bounds so the list and editor footer clear the device cutout.
    return (
      <SafeAreaProvider style={{ flex: 1 }}>
        <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
          {navigator}
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }
  return navigator;
}

export function IOSFullScreenNavigator() {
  return <ModalNavigator pageType={EPageType.fullScreen} />;
}

// A confirmation's own sheet: iPhone floats it natively, Android draws one attached to the bottom; the page inside sets
// how tall it is. Android's pages there use the JS stack, laid out together with the sheet as it changes height.
export function ConfirmSheetNavigator() {
  const sheet = (
    <ConfirmSheetHeightProvider>
      <ModalNavigator
        pageType={EPageType.modal}
        isJsStack={platformEnv.isNativeAndroid}
      />
    </ConfirmSheetHeightProvider>
  );
  return platformEnv.isNativeAndroid ? (
    <AndroidConfirmSheet>{sheet}</AndroidConfirmSheet>
  ) : (
    sheet
  );
}

export function FullScreenPushNavigator() {
  return (
    <RootModalNavigator<EFullScreenPushRoutes>
      config={fullScreenPushRouterConfig}
      pageType={EPageType.fullScreenPush}
    />
  );
}

function TravelModeOnboardingRedirect() {
  const navigation = useAppNavigation();
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;
    void openTravelModeSettingsWithAdmission({
      openTravelModeSettings: async ({ admissionId }) => {
        await popToMainRoute();
        navigation.pushModal(EModalRoutes.SettingModal, {
          screen: EModalSettingRoutes.SettingTravelModeModal,
          params: { admissionId },
        });
      },
    }).then((opened) => {
      if (!opened) {
        void popToMainRoute();
      }
    });
  }, [navigation]);

  return (
    <Stack flex={1} alignItems="center" justifyContent="center">
      <Spinner size="large" />
    </Stack>
  );
}

const ONBOARDING_SYSTEM_BARS_OWNER = 'onboarding';
const ONBOARDING_SYSTEM_BARS = { variant: 'dark' } as const;

function StandardOnboardingNavigator() {
  const isFocused = useIsFocused();
  const setDetailFullscreen = useSetSplitViewDetailFullscreen();
  useLayoutEffect(() => {
    if (!platformEnv.isNativeAndroid || !isFocused) {
      return undefined;
    }
    setDetailFullscreen(true);
    return () => setDetailFullscreen(false);
  }, [isFocused, setDetailFullscreen]);
  // Tamagui's native useMedia subscribes in a passive effect, so screens that
  // mount in the same commit as the real-width hold miss its refresh and keep
  // the clamped breakpoints. Mount them only once the hold is in place; the
  // layout-effect update commits before the first frame is painted.
  const [isMediaReady, setIsMediaReady] = useState(!platformEnv.isNativeIOSPad);
  // Full-screen onboarding uses the real iPad width only while focused.
  // Keep this inside the standard route so travel-mode admission is unchanged.
  useLayoutEffect(() => {
    if (!isFocused) {
      setIsMediaReady(true);
      return undefined;
    }
    acquireNativeTabletRealWidthMedia();
    setIsMediaReady(true);
    return () => {
      releaseNativeTabletRealWidthMedia();
    };
  }, [isFocused]);
  // Onboarding forces a dark Theme for its content, so the iOS 26 glass header
  // bar must use the dark variant while onboarding is the foreground route —
  // otherwise it flashes the light variant (the app theme is usually light).
  //
  // But the glass variant lives in a single global (setGlassHeaderUIStyle), so
  // the moment another root route is layered on top (a modal, the main tab)
  // onboarding is no longer foreground and must RELINQUISH the bar to the app
  // theme. If it kept the global pinned to dark, that app-themed screen's glass
  // header would inherit onboarding's stale dark and visibly flip dark -> light
  // on its first frames. useIsFocused re-renders us on blur/focus so the global
  // tracks whoever is actually foreground; the unmount cleanup covers the
  // onboarding-replaced-by-main case where we never blur first.
  const appThemeName = useThemeName();
  const appGlassStyle = appThemeName === 'dark' ? 'dark' : 'light';
  if (platformEnv.isNativeIOS26Plus) {
    setGlassHeaderUIStyle(isFocused ? 'dark' : appGlassStyle);
  }
  // Android's system bars have the same foreground problem the glass
  // header does: they are painted globally from the app theme (see
  // useAppearanceTheme), so a light-themed app shows white bars around
  // this dark-locked content. Same focus-driven fix — pin the bars dark
  // while onboarding is foreground, hand them back on blur. The pin
  // lives as an override slot inside the bars' own module, so an app
  // theme change mid-onboarding repaints through the same effective
  // value instead of racing this write (no stale-capture ref needed).
  if (platformEnv.isNativeAndroid) {
    setSystemBarsOverride(
      ONBOARDING_SYSTEM_BARS_OWNER,
      isFocused ? ONBOARDING_SYSTEM_BARS : null,
    );
  }
  // The render-time write above already handles focus AND blur (useIsFocused
  // re-renders on both, relinquishing to appGlassStyle when not focused). The
  // ONLY case it can't reach is unmount-without-blur (onboarding replaced by
  // main), so the effect cleanup exists purely for that. Keep it unmount-only
  // ([] deps) and read the latest app style from a ref — an [appGlassStyle]
  // dep would fire the cleanup on every theme toggle with the STALE captured
  // value, writing it back over the render-time variant a frame later.
  const appGlassStyleRef = useRef<'light' | 'dark'>(appGlassStyle);
  appGlassStyleRef.current = appGlassStyle;
  useEffect(() => {
    if (!platformEnv.isNativeIOS26Plus) {
      return undefined;
    }
    return () => {
      setGlassHeaderUIStyle(appGlassStyleRef.current);
    };
  }, []);
  // The bars' own unmount-without-blur cover, same shape as the glass
  // cleanup above; `null` reads the live app variant inside the module,
  // so no ref ride-along is needed here.
  useEffect(() => {
    if (!platformEnv.isNativeAndroid) {
      return undefined;
    }
    return () => {
      setSystemBarsOverride(ONBOARDING_SYSTEM_BARS_OWNER, null);
    };
  }, []);
  const navigator = isMediaReady ? (
    <RootModalNavigator<EOnboardingV2Routes>
      config={onboardingRouterV2Config}
      pageType={EPageType.onboarding}
    />
  ) : null;

  return (
    <Theme name="dark">
      {platformEnv.isDesktop ? (
        <Stack flex={1}>
          {navigator}
          <DesktopDragZoneBox
            position="absolute"
            top={0}
            left={0}
            right={0}
            h="$8"
            disabled={!isFocused}
          />
        </Stack>
      ) : (
        navigator
      )}
    </Theme>
  );
}

export function OnboardingNavigator() {
  if (shouldRedirectOnboardingToTravelMode()) {
    return <TravelModeOnboardingRedirect />;
  }
  return <StandardOnboardingNavigator />;
}
