import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import {
  CommonActions,
  StackActions,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { StatusBar, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { Stack, rootNavigationRef } from '@onekeyhq/components';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import { useInterfaceOrientation } from '@onekeyhq/shared/src/modules/InterfaceOrientation';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';

import { TradingViewNativeChartActiveContext } from './TradingViewNativeChartActiveContext';
import { TradingViewNativeChartReadyContext } from './TradingViewNativeChartReadyContext';
import { publishTradingViewNativeFullscreenActive } from './tradingViewNativeFullscreenState';
import { TradingViewNativeFullscreenTrailingInsetContext } from './TradingViewNativeFullscreenTrailingInsetContext';

import type {
  IPushTradingViewNativeFullscreenModal,
  ITradingViewNativePresentationProps,
} from './TradingViewNativePresentation';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { LayoutChangeEvent } from 'react-native';

type IFullscreenParamList = {
  [ERootRoutes.TradingViewNativeFullscreen]: { presentationId: string };
};

type IFullscreenEntry = {
  content: ReactNode;
  onClose?: () => void;
  closing?: boolean;
};
const entries = new Map<string, IFullscreenEntry>();
const listeners = new Set<() => void>();
// A page outlives its entry when the owner unmounts first and only asks the
// native stack to go back.
let mountedPageCount = 0;

export const pushTradingViewNativeFullscreenModal: IPushTradingViewNativeFullscreenModal =
  (route, params) => {
    const navigation = rootNavigationRef.current;
    const state = navigation?.getState();
    const currentRoute = state?.routes[state.index];
    if (
      !navigation ||
      currentRoute?.name !== ERootRoutes.TradingViewNativeFullscreen
    ) {
      return false;
    }
    // Keep the chart mounted so dismissing settings returns to fullscreen.
    navigation.dispatch({
      ...StackActions.push(ERootRoutes.Modal, {
        screen: route,
        params,
        tradingViewFullscreen: true,
      }),
      source: currentRoute.key,
      target: state?.key,
    });
    return true;
  };

// iPad and foldable iPhones keep the app's orientation, so the chart fills the
// window as it is instead of waiting for a forced landscape rotation.
const keepsDeviceOrientation = () =>
  platformEnv.isNativeIOSPad || isFoldableIPhone();

// Only regular iPhones: iPad and foldable iPhones (iPhone Duo) keep the device
// orientation and their own insets.
const isRegularIPhone = () =>
  !platformEnv.isNativeIOSPad && !isFoldableIPhone();

// iPhones reserve the same safe-area inset on both sides in landscape, though
// only the side with the sensor housing needs it. Landscape right puts the
// housing on the left and leaves the right inset clear; the phone can turn to
// either side while the chart is fullscreen.
function useIsTrailingInsetClear() {
  const interfaceOrientation = useInterfaceOrientation();
  return isRegularIPhone() && interfaceOrientation === 'landscapeRight';
}

// Reads the page's own insets, which follow the rotated window.
function FullscreenTrailingInsetProvider({
  children,
  isTrailingInsetClear,
}: {
  children: ReactNode;
  isTrailingInsetClear: boolean;
}) {
  const { right } = useSafeAreaInsets();
  return (
    <TradingViewNativeFullscreenTrailingInsetContext.Provider
      value={isTrailingInsetClear ? right : 0}
    >
      {children}
    </TradingViewNativeFullscreenTrailingInsetContext.Provider>
  );
}

function publishFullscreenActivity() {
  publishTradingViewNativeFullscreenActive(
    entries.size > 0 || mountedPageCount > 0,
  );
}

function publish(id: string, entry?: IFullscreenEntry) {
  if (entry) entries.set(id, entry);
  else entries.delete(id);
  publishFullscreenActivity();
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function closePage(id: string) {
  const navigation = rootNavigationRef.current;
  const state = navigation?.getState();
  const route = state?.routes.find(
    (candidate) =>
      candidate.name === ERootRoutes.TradingViewNativeFullscreen &&
      (candidate.params as { presentationId?: string } | undefined)
        ?.presentationId === id,
  );
  if (navigation && route) {
    navigation.dispatch({
      ...CommonActions.goBack(),
      source: route.key,
      target: state?.key,
    });
  }
}

export function TradingViewNativeFullscreenPage() {
  const navigation =
    useNavigation<NativeStackNavigationProp<IFullscreenParamList>>();
  const {
    params: { presentationId },
  } =
    useRoute<
      RouteProp<IFullscreenParamList, ERootRoutes.TradingViewNativeFullscreen>
    >();
  const entry = useSyncExternalStore(subscribe, () =>
    entries.get(presentationId),
  );
  const isFocused = useIsFocused();
  const onCloseRef = useRef(entry?.onClose);
  const { width, height } = useWindowDimensions();
  const isTrailingInsetClear = useIsTrailingInsetClear();
  const layoutRef = useRef({ width: 0, height: 0 });
  const closingRef = useRef(entry?.closing);
  closingRef.current = entry?.closing;
  const [hasExpectedLayout, setHasExpectedLayout] = useState(false);
  const [isChartReady, setIsChartReady] = useState(false);
  const isFullscreenActive = Boolean(entry) && !entry?.closing;
  const handleBootRecoveryLayout = useIOSBootRecoveryMainUILayout({
    source: 'TradingViewNativeFullscreenPage',
    enabled: isFullscreenActive,
    canReport:
      isFullscreenActive && isFocused && hasExpectedLayout && isChartReady,
  });
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      handleBootRecoveryLayout?.(event);
      const { layout } = event.nativeEvent;
      layoutRef.current = layout;
      const hasSize = layout.width > 0 && layout.height > 0;
      if (closingRef.current && hasSize && layout.height >= layout.width) {
        closePage(presentationId);
      } else {
        setHasExpectedLayout(
          hasSize && (keepsDeviceOrientation() || layout.width > layout.height),
        );
      }
    },
    [handleBootRecoveryLayout, presentationId],
  );
  const handleChartReady = useCallback(() => {
    if (closingRef.current) return;
    setIsChartReady(true);
  }, []);
  useLayoutEffect(() => {
    if (!isChartReady || closingRef.current) return;
    navigation.setOptions({ contentReady: true });
  }, [isChartReady, navigation]);
  useLayoutEffect(() => {
    if (!entry?.closing) return;
    if (
      keepsDeviceOrientation() ||
      (layoutRef.current.width > 0 &&
        layoutRef.current.height > 0 &&
        layoutRef.current.height >= layoutRef.current.width)
    ) {
      closePage(presentationId);
      return;
    }
    // Freeze the complete native frame while UIKit restores the detail's bounds.
    navigation.setOptions({ contentReady: false, orientation: 'portrait' });
  }, [entry?.closing, navigation, presentationId]);
  useLayoutEffect(() => {
    if (!entry) closePage(presentationId);
  }, [entry, presentationId]);
  useLayoutEffect(() => {
    onCloseRef.current = entry?.onClose;
  }, [entry?.onClose]);
  useLayoutEffect(() => {
    mountedPageCount += 1;
    publishFullscreenActivity();
    return () => {
      mountedPageCount -= 1;
      publishFullscreenActivity();
    };
  }, []);
  useLayoutEffect(
    () => () => {
      closingRef.current = true;
      publish(presentationId);
      onCloseRef.current?.();
    },
    [presentationId],
  );
  return (
    <Stack
      flex={1}
      bg="$bgApp"
      onLayout={handleLayout}
      testID="trading-view-native-fullscreen-layer"
    >
      {keepsDeviceOrientation() ? null : <StatusBar hidden />}
      <GestureHandlerRootView
        style={
          keepsDeviceOrientation()
            ? { flex: 1 }
            : {
                width: Math.max(width, height),
                height: Math.min(width, height),
              }
        }
      >
        <SafeAreaProvider style={{ flex: 1 }}>
          {/* The portrait presenter can leave a stale top inset after rotation. */}
          <SafeAreaView
            edges={
              keepsDeviceOrientation() ? undefined : ['left', 'right', 'bottom']
            }
            style={{ flex: 1 }}
          >
            <TradingViewNativeChartActiveContext.Provider
              value={!entry?.closing}
            >
              <TradingViewNativeChartReadyContext.Provider
                value={hasExpectedLayout ? handleChartReady : undefined}
              >
                <FullscreenTrailingInsetProvider
                  isTrailingInsetClear={isTrailingInsetClear}
                >
                  {entry?.content}
                </FullscreenTrailingInsetProvider>
              </TradingViewNativeChartReadyContext.Provider>
            </TradingViewNativeChartActiveContext.Provider>
          </SafeAreaView>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Stack>
  );
}

export function TradingViewNativePresentation({
  children,
  isFullscreen,
  onRequestClose,
}: ITradingViewNativePresentationProps) {
  const id = useId();
  const sequence = useRef(0);
  const opened = useRef<string | undefined>(undefined);
  const inline = useRef(children);
  if (!isFullscreen) inline.current = children;
  useLayoutEffect(() => {
    if (isFullscreen) {
      const navigation = rootNavigationRef.current;
      if (!navigation) {
        onRequestClose?.();
        return;
      }
      const isOpening =
        !opened.current || entries.get(opened.current)?.closing === true;
      if (isOpening) sequence.current += 1;
      const presentationId = isOpening
        ? `${id}-${sequence.current}`
        : (opened.current ?? `${id}-${sequence.current}`);
      opened.current = presentationId;
      publish(presentationId, {
        content: children,
        onClose: () => {
          // A departing page must not close a newer fullscreen session.
          if (opened.current === presentationId) {
            opened.current = undefined;
            onRequestClose?.();
          }
        },
      });
      if (isOpening) {
        navigation.dispatch(
          StackActions.push(ERootRoutes.TradingViewNativeFullscreen, {
            presentationId,
          }),
        );
      }
    } else if (opened.current) {
      const closing = opened.current;
      const entry = entries.get(closing);
      if (entry && !entry.closing) {
        publish(closing, { ...entry, closing: true });
      }
    }
  }, [children, id, isFullscreen, onRequestClose]);
  useLayoutEffect(
    () => () => {
      const closing = opened.current;
      opened.current = undefined;
      if (closing) {
        closePage(closing);
        publish(closing);
      }
    },
    [],
  );
  // UIKit covers the unchanged inline chart when its fullscreen page is ready.
  return (
    <TradingViewNativeChartActiveContext.Provider value={!isFullscreen}>
      {inline.current}
    </TradingViewNativeChartActiveContext.Provider>
  );
}

export function TradingViewNativeFullscreenHost() {
  return null;
}
