import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';

import {
  StackRouter,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { StackView } from '@react-navigation/stack';
import findLastIndex from 'lodash/findLastIndex';
import { useWindowDimensions } from 'react-native';
import { useThrottledCallback } from 'use-debounce';

import { useMedia } from '@onekeyhq/components/src/hooks/useStyle';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes/root';

import { useBackHandler } from '../../../hooks';
import {
  ModalNavigatorContext,
  createPortalId,
} from '../../../hooks/useModalNavigatorContext';
import { Stack, XStack, YStack } from '../../../primitives/Stack';

import {
  WEB_MODAL_SIZE_TRANSITION,
  canMorphFromWebModal,
  syncWebModalNavigationStyles,
} from './webModalAnimation';

import type {
  IModalNavigationConfig,
  IModalNavigationEventMap,
  IModalNavigationOptions,
} from './types';
import type { IWebModalAnimatedElement } from './webModalAnimation';
import type {
  DefaultNavigatorOptions,
  ParamListBase,
  StackActionHelpers,
  StackNavigationState,
  StackRouterOptions,
} from '@react-navigation/native';
import type { GestureResponderEvent } from 'react-native';

const MODAL_ANIMATED_VIEW_REF_LIST: TamaguiElement[] = [];
// Parallel to MODAL_ANIMATED_VIEW_REF_LIST. When the slot value is true,
// the corresponding modal opts out of the `scale(0.95) -> scale(1)` enter
// animation and uses only an opacity fade. Driven by the route option
// `disableEnterScaleAnimation` (see IModalNavigationOptions).
const MODAL_DISABLE_SCALE_LIST: boolean[] = [];
let MODAL_ANIMATED_BACKDROP_VIEW_REF: TamaguiElement | null;
let ROOT_NAVIGATION_INDEX_LISTENER: (() => void) | undefined;
let ROOT_NAVIGATION_LISTENER_TARGET: unknown;
let LATEST_IS_GT_MD = false;
let LATEST_SCREEN_HEIGHT = 0;

type IProps = DefaultNavigatorOptions<
  ParamListBase,
  string,
  StackNavigationState<ParamListBase>,
  IModalNavigationOptions,
  IModalNavigationEventMap,
  any
> &
  StackRouterOptions &
  IModalNavigationConfig;

function ModalRouteWrapper({
  routeIndex,
  stackChildrenRefList,
  children,
  style,
}: {
  routeIndex: number;
  stackChildrenRefList: React.MutableRefObject<TamaguiElement[]>;
  children: React.ReactNode;
  style: any;
}) {
  const refCallback = useCallback(
    (ref: TamaguiElement | null) => {
      if (ref) {
        stackChildrenRefList.current[routeIndex] = ref;
      }
    },
    [routeIndex, stackChildrenRefList],
  );
  return (
    <Stack ref={refCallback} flex={1} bg="$bg" style={style}>
      {children}
    </Stack>
  );
}

const backdropId = 'app-modal-stacks-backdrop';

const backdropStyle = {
  opacity: 0,
  backgroundColor: 'rgba(0, 0, 0, 0.5)',
  transition: 'opacity .25s cubic-bezier(0.4, 0, 0.2, 1)',
  willChange: 'opacity',
};

const dragRegionStyle = {
  WebkitAppRegion: 'drag',
} as any;

const modalStyleGtMd = {
  transition: `opacity .25s cubic-bezier(0.175, 0.885, 0.32, 1.275), transform .25s cubic-bezier(0.175, 0.885, 0.32, 1.275), ${WEB_MODAL_SIZE_TRANSITION}`,
  willChange: 'opacity, transform',
};

// The ext standalone window is itself a freshly-opened popup hosting a single
// dapp-approval modal — replaying the slide-up enter transition inside it
// doubles the perceived motion, so the modal renders in place instead.
const disableModalAnimation = platformEnv.isExtensionUiStandaloneWindow;

const modalStyleMd = disableModalAnimation
  ? {
      willChange: 'transform',
    }
  : {
      transition: 'transform .25s cubic-bezier(0.4, 0, 0.2, 1)',
      willChange: 'transform',
    };

const routeStyleFirst = {
  transform: [{ translateX: 0 }],
  transition: 'transform .25s cubic-bezier(0.4, 0, 0.2, 1)',
  willChange: 'transform',
  shadowColor: 'black',
  shadowOpacity: 0.3,
  shadowRadius: 10,
  shadowOffset: { width: -5, height: 0 },
};

const containerGtMdStyle = {
  justifyContent: 'center',
  alignItems: 'center',
} as const;

const modalScreenGtMdStyle = {
  width: '90%',
  height: '90%',
  maxWidth: '$160',
  maxHeight: '$160',
  borderRadius: '$4',
  outlineWidth: '$px',
  outlineStyle: 'solid',
  outlineColor: '$borderSubdued',
} as const;

const routeStyleNonFirst = {
  transform: [{ translateX: 640 }],
  transition: 'transform .25s cubic-bezier(0.4, 0, 0.2, 1)',
  willChange: 'transform',
  shadowColor: 'black',
  shadowOpacity: 0.3,
  shadowRadius: 10,
  shadowOffset: { width: -5, height: 0 },
};
function WebModalNavigator({
  initialRouteName,
  children,
  screenOptions,
  ...rest
}: IProps) {
  const screenHeight = useWindowDimensions().height;
  const media = useMedia();
  const { state, descriptors, navigation, NavigationContent, describe } =
    useNavigationBuilder<
      StackNavigationState<ParamListBase>,
      StackRouterOptions,
      StackActionHelpers<ParamListBase>,
      IModalNavigationOptions,
      IModalNavigationEventMap
    >(StackRouter, {
      initialRouteName,
      children,
      screenOptions,
    });

  const goBackCall = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const descriptor = descriptors[state.routes?.[state.index].key];

  const handleBackPress = useCallback(() => {
    if (navigation.isFocused()) goBackCall();
    return true;
  }, [navigation, goBackCall]);

  useBackHandler(handleBackPress, true, false);

  // Let SplashProvider know the modal chunk is on screen: the ext standalone
  // window keeps its splash up until this fires, so the Home tab never
  // flashes through while the lazy-loaded modal navigator is fetched.
  useEffect(() => {
    if (platformEnv.isExtensionUiStandaloneWindow) {
      (globalThis as any).$$onekeyExtModalNavigatorMounted = true;
      appEventBus.emit(EAppEventBusNames.ModalNavigatorMounted, undefined);
    }
  }, []);

  const handleBackdropClick = useThrottledCallback(() => {
    if (descriptor.options.dismissOnOverlayPress === false) {
      return;
    }
    if (descriptor.options.shouldPopOnClickBackdrop) {
      navigation.goBack();
    } else {
      navigation?.getParent?.()?.goBack();
    }
  }, 350);

  const rootNavigation = navigation.getParent()?.getParent?.();
  const currentRouteIndex = useMemo(
    () =>
      Math.max(
        findLastIndex(
          rootNavigation?.getState?.()?.routes,
          (rootRoute) =>
            state.routes.findIndex(
              // @ts-expect-error
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
              (route) => route.name === rootRoute?.params?.params?.screen,
            ) !== -1,
        ) ?? 1,
        1,
      ),
    [rootNavigation, state.routes],
  );

  const hasModalRoute = useMemo(() => {
    return (
      rootNavigation
        ?.getState?.()
        ?.routes?.some(
          (route) =>
            route.name === ERootRoutes.Modal ||
            route.name === ERootRoutes.iOSFullScreen,
        ) ?? false
    );
  }, [rootNavigation]);

  // Keep module-level viewport state current so the singleton root-navigation
  // state listener never reads stale `media.gtMd` / `screenHeight` after a
  // narrow <-> wide resize (e.g. Chrome extension side panel).
  LATEST_IS_GT_MD = Boolean(media.gtMd);
  LATEST_SCREEN_HEIGHT = screenHeight;

  useEffect(() => {
    if (!rootNavigation) {
      return;
    }
    if (
      ROOT_NAVIGATION_INDEX_LISTENER &&
      ROOT_NAVIGATION_LISTENER_TARGET === rootNavigation
    ) {
      return;
    }
    ROOT_NAVIGATION_INDEX_LISTENER?.();
    ROOT_NAVIGATION_LISTENER_TARGET = rootNavigation;

    // @ts-expect-error
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    ROOT_NAVIGATION_INDEX_LISTENER = rootNavigation.addListener('state', () => {
      const newIndex = rootNavigation?.getState?.().index ?? 0;
      syncWebModalNavigationStyles({
        newIndex,
        isGtMd: LATEST_IS_GT_MD,
        screenHeight: LATEST_SCREEN_HEIGHT,
        backdrop:
          MODAL_ANIMATED_BACKDROP_VIEW_REF as unknown as IWebModalAnimatedElement | null,
        views: MODAL_ANIMATED_VIEW_REF_LIST as unknown as Array<
          IWebModalAnimatedElement | undefined
        >,
        disableScaleList: MODAL_DISABLE_SCALE_LIST,
      });
    });
  }, [rootNavigation]);

  const prevIsGtMdRef = useRef(Boolean(media.gtMd));
  useEffect(() => {
    const currentIsGtMd = Boolean(media.gtMd);
    if (prevIsGtMdRef.current === currentIsGtMd) {
      return;
    }
    prevIsGtMdRef.current = currentIsGtMd;
    const newIndex = rootNavigation?.getState?.().index ?? 0;
    syncWebModalNavigationStyles({
      newIndex,
      isGtMd: currentIsGtMd,
      screenHeight,
      backdrop:
        MODAL_ANIMATED_BACKDROP_VIEW_REF as unknown as IWebModalAnimatedElement | null,
      views: MODAL_ANIMATED_VIEW_REF_LIST as unknown as Array<
        IWebModalAnimatedElement | undefined
      >,
      disableScaleList: MODAL_DISABLE_SCALE_LIST,
    });
  }, [media.gtMd, rootNavigation, screenHeight]);

  const stackChildrenRefList = useRef<TamaguiElement[]>([]);

  // Hoist the opt-out to the WHOLE inner stack rather than just the
  // active descriptor. Otherwise navigating into a child screen
  // (e.g. AccountSelectorStack -> ExportPrivateKeysPage) re-runs the
  // ref callback with the child's descriptor (which usually has the
  // option unset) and flips the slot's `noScale` back to `false` — so
  // a subsequent modal-on-modal push would shrink the underlying stack
  // with `scale(0.95)`, breaking the visual contract of "this modal
  // never scales". If any route in the stack opted out, the whole
  // stack opts out.
  const disableEnterScaleAnimation = state.routes.some(
    (route) => !!descriptors[route.key]?.options?.disableEnterScaleAnimation,
  );
  const hasCustomContentSize =
    !!descriptor.options.modalContentMaxHeight ||
    !!descriptor.options.modalContentMaxWidth;
  const modalScreenGtMdStyleMemo = useMemo(
    () => ({
      ...modalScreenGtMdStyle,
      ...(descriptor.options.modalContentMaxHeight
        ? { maxHeight: descriptor.options.modalContentMaxHeight }
        : undefined),
      ...(descriptor.options.modalContentMaxWidth
        ? { maxWidth: descriptor.options.modalContentMaxWidth }
        : undefined),
    }),
    [
      descriptor.options.modalContentMaxHeight,
      descriptor.options.modalContentMaxWidth,
    ],
  );

  useLayoutEffect(() => {
    const element = MODAL_ANIMATED_VIEW_REF_LIST[currentRouteIndex];
    if (!element) {
      return;
    }
    const el = element as HTMLElement;
    // A modal pushed on top of another modal with a different declared size
    // (e.g. Swap 640 -> token selector 880x700) starts at the underlying
    // modal's size and grows to its own, instead of popping in at full size.
    // offsetWidth/Height ignore the 0.95 peek scale already applied below.
    const underlying = MODAL_ANIMATED_VIEW_REF_LIST[currentRouteIndex - 1];
    const morphFromUnderlying =
      media.gtMd &&
      hasCustomContentSize &&
      canMorphFromWebModal(
        underlying as unknown as IWebModalAnimatedElement | undefined,
      ) &&
      underlying !== element;
    if (media.gtMd) {
      el.style.opacity = '0';
      el.style.transform = disableEnterScaleAnimation ? '' : 'scale(0.95)';
      if (morphFromUnderlying) {
        const underlyingEl = underlying as unknown as HTMLElement;
        el.style.maxWidth = `${underlyingEl.offsetWidth}px`;
        el.style.maxHeight = `${underlyingEl.offsetHeight}px`;
      }
    } else if (!disableModalAnimation) {
      el.style.transform = `translateY(${screenHeight}px)`;
    }

    // The initial root-navigation state can fire before this modal ref exists.
    void el.offsetHeight;
    const animationFrame = requestAnimationFrame(() => {
      if (media.gtMd) {
        el.style.opacity = '1';
        el.style.transform = '';
        if (morphFromUnderlying) {
          // Release the inline override so the route's own max size takes
          // over through the max-width/max-height transition.
          el.style.maxWidth = '';
          el.style.maxHeight = '';
        }
        if (MODAL_ANIMATED_BACKDROP_VIEW_REF) {
          (
            MODAL_ANIMATED_BACKDROP_VIEW_REF as unknown as HTMLElement
          ).style.opacity = '1';
        }
      } else if (!disableModalAnimation) {
        el.style.transform = 'translateY(0px)';
      }
    });
    return () => cancelAnimationFrame(animationFrame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const contentVisibilityTimersRef = useRef<ReturnType<typeof setTimeout>[]>(
    [],
  );
  useEffect(() => {
    // @ts-expect-error
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    const listener = navigation.addListener('state', () => {
      const newIndex = navigation?.getState?.().index ?? 0;

      // Clear pending contentVisibility timers to avoid stale updates
      contentVisibilityTimersRef.current.forEach((timer) =>
        clearTimeout(timer),
      );
      contentVisibilityTimersRef.current = [];

      stackChildrenRefList.current.forEach((element, routeIndex) => {
        if (!element) return;
        const transform =
          routeIndex <= newIndex ? 'translateX(0px)' : 'translateX(640px)';
        // @ts-expect-error
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        element.style.transform = transform;

        if (!platformEnv.isNative) {
          if (routeIndex === newIndex) {
            // Show current route immediately to avoid white flash
            // @ts-expect-error
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            element.style.contentVisibility = '';
          } else {
            // Delay hiding non-current routes until slide animation completes
            const timer = setTimeout(() => {
              const currentIndex = navigation?.getState?.().index ?? 0;
              if (routeIndex !== currentIndex) {
                // @ts-expect-error
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                element.style.contentVisibility = 'hidden';
              }
            }, 500);
            contentVisibilityTimersRef.current.push(timer);
          }
        }
      });
    });
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call
      listener?.();
      contentVisibilityTimersRef.current.forEach((timer) =>
        clearTimeout(timer),
      );
      contentVisibilityTimersRef.current = [];
    };
  }, [navigation]);

  const stopPropagation = useCallback((e: GestureResponderEvent) => {
    // Prevents bubbling to prevent the background click event from being triggered when clicking on the modal window
    e?.stopPropagation();
  }, []);

  const isPagePressIn = useRef(false);

  const onPageContainerPressIn = useCallback(() => {
    if (!isPagePressIn.current) {
      handleBackdropClick();
    }
  }, [handleBackdropClick]);

  const onPageContainerPressOut = useCallback(() => {
    isPagePressIn.current = false;
  }, []);

  const onPagePressIn = useCallback(() => {
    isPagePressIn.current = true;
  }, []);

  const backdropRefCallback = useCallback((ref: TamaguiElement | null) => {
    if (ref) {
      MODAL_ANIMATED_BACKDROP_VIEW_REF = ref;
    }
  }, []);

  const modalScreenRefCallback = useCallback(
    (ref: TamaguiElement | null) => {
      if (ref) {
        MODAL_ANIMATED_VIEW_REF_LIST[currentRouteIndex] = ref;
        MODAL_DISABLE_SCALE_LIST[currentRouteIndex] =
          disableEnterScaleAnimation;
      }
    },
    [currentRouteIndex, disableEnterScaleAnimation],
  );

  state.routes.forEach((route, routeIndex) => {
    const routeDescriptor = descriptors[route.key];
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const { render } = routeDescriptor;
    routeDescriptor.render = () => (
      <ModalRouteWrapper
        routeIndex={routeIndex}
        stackChildrenRefList={stackChildrenRefList}
        style={routeIndex !== 0 ? routeStyleNonFirst : routeStyleFirst}
      >
        {render()}
      </ModalRouteWrapper>
    );
  });

  const contextValue = useMemo(
    () => ({
      portalId: createPortalId(),
    }),
    [],
  );

  const isExistBackdrop = useMemo(() => {
    return (
      document.querySelectorAll(`[data-testid="${backdropId}"]`).length > 0
    );
  }, []);

  return (
    <NavigationContent>
      <ModalNavigatorContext.Provider value={contextValue}>
        <>
          <Stack
            flex={1}
            $gtMd={containerGtMdStyle}
            onPress={platformEnv.isNative ? handleBackdropClick : undefined}
            onPressIn={
              platformEnv.isNative ? undefined : onPageContainerPressIn
            }
            onPressOut={
              platformEnv.isNative ? undefined : onPageContainerPressOut
            }
          >
            {hasModalRoute && !isExistBackdrop ? (
              <YStack
                testID={backdropId}
                ref={backdropRefCallback}
                fullscreen
                style={backdropStyle}
              >
                {platformEnv.isDesktopMac ? (
                  <XStack
                    style={dragRegionStyle}
                    position="absolute"
                    top={0}
                    h={48}
                    left={0}
                    right={0}
                  />
                ) : null}
              </YStack>
            ) : null}

            <Stack
              onPress={platformEnv.isNative ? stopPropagation : undefined}
              onPressIn={platformEnv.isNative ? undefined : onPagePressIn}
              testID="APP-Modal-Screen"
              className="app-region-no-drag onekey-modal-screen"
              bg="$bgApp"
              overflow="hidden"
              width="100%"
              height="100%"
              borderTopStartRadius="$6"
              borderTopEndRadius="$6"
              $gtMd={modalScreenGtMdStyleMemo}
              ref={modalScreenRefCallback}
              style={media.gtMd ? modalStyleGtMd : modalStyleMd}
            >
              <StackView
                {...rest}
                state={state}
                // @ts-expect-error
                descriptors={descriptors}
                navigation={navigation}
                describe={describe as any}
              />
            </Stack>
          </Stack>
        </>
      </ModalNavigatorContext.Provider>
    </NavigationContent>
  );
}

const createWebModalNavigator = createNavigatorFactory(WebModalNavigator);

export default createWebModalNavigator;
