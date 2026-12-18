import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';

import {
  StackRouter,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { StackView } from '@react-navigation/stack';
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
  RootModalRouteKeyContext,
  createPortalId,
} from '../../../hooks/useModalNavigatorContext';
import { Stack, XStack, YStack } from '../../../primitives/Stack';

import type {
  IModalNavigationConfig,
  IModalNavigationEventMap,
  IModalNavigationOptions,
} from './types';
import type {
  DefaultNavigatorOptions,
  NavigationProp,
  NavigationState,
  ParamListBase,
  StackActionHelpers,
  StackNavigationState,
  StackRouterOptions,
} from '@react-navigation/native';
import type { GestureResponderEvent } from 'react-native';

type IModalAnimationEntry = {
  screen: HTMLElement;
  backdrop: HTMLElement | null;
  stackedBackdrop: HTMLElement | null;
  index: number;
  entering: boolean;
  disableScale: boolean;
  instant: boolean;
  flat: boolean;
  // Its routes ask that whatever opens over it dims it
  dimsWhenCovered: boolean;
};

type IModalAnimationStack = {
  entries: Map<string, IModalAnimationEntry>;
  wide: boolean;
  screenHeight: number;
  unsubscribe?: () => void;
  // Told when a modal's dimsWhenCovered comes, changes or goes, so the modal
  // over it reads it again
  coverVersion: number;
  coverListeners: Set<() => void>;
};

type IRootNavigation = NavigationProp<ParamListBase>;

// Screen navigation objects share getState within the same root navigator.
const modalAnimationStacks = new WeakMap<
  IRootNavigation['getState'],
  IModalAnimationStack
>();

function getModalAnimationStack(getState?: IRootNavigation['getState']) {
  const existing = getState && modalAnimationStacks.get(getState);
  if (existing) {
    return existing;
  }
  const stack: IModalAnimationStack = {
    entries: new Map(),
    wide: false,
    screenHeight: 0,
    coverVersion: 0,
    coverListeners: new Set(),
  };
  if (getState) {
    modalAnimationStacks.set(getState, stack);
  }
  return stack;
}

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
  transition: 'opacity .25s cubic-bezier(0.4, 0, 0.2, 1)',
  willChange: 'opacity',
};

const dragRegionStyle = {
  WebkitAppRegion: 'drag',
} as any;

// Routes inside one modal stack can declare different
// `modalContentMaxWidth/Height` (e.g. Swap main 640 -> token selector 880x700).
// They share a single container, so animating max-width/max-height morphs the
// card between sizes instead of snapping. Must be appended to every transition
// string assigned to the container, since each assignment replaces the whole
// `transition` value.
const modalSizeTransition =
  'max-width .25s cubic-bezier(0.4, 0, 0.2, 1), max-height .25s cubic-bezier(0.4, 0, 0.2, 1)';
const modalBounceInTransition = `opacity .25s cubic-bezier(0.175, 0.885, 0.32, 1.275), transform .25s cubic-bezier(0.175, 0.885, 0.32, 1.275), ${modalSizeTransition}`;
const modalEaseOutTransition = `opacity .2s cubic-bezier(0, 0, 0.2, 1), transform .2s cubic-bezier(0, 0, 0.2, 1), ${modalSizeTransition}`;
const modalSlideTransition = 'transform .25s cubic-bezier(0.4, 0, 0.2, 1)';

// A previous route can be a screen without a modal, or still waiting for layout.
const canMorphFrom = (
  element: HTMLElement | undefined,
): element is HTMLElement =>
  !!element &&
  element.isConnected &&
  element.offsetWidth > 0 &&
  element.offsetHeight > 0;

// Lands a style at once: the transition is off for the change, and the
// reflow commits the value before the transition comes back
const setOpacityAtOnce = (element: HTMLElement, value: string) => {
  const { transition } = element.style;
  element.style.transition = 'none';
  element.style.opacity = value;
  void element.offsetHeight;
  element.style.transition = transition;
};

const isModalRootRoute = ({ name }: { name: string }) =>
  name === ERootRoutes.Modal || name === ERootRoutes.iOSFullScreen;

// The ext standalone window is itself a freshly-opened popup hosting a single
// dapp-approval modal — replaying the slide-up enter transition inside it
// doubles the perceived motion, so the modal renders in place instead.
const disableModalAnimation = platformEnv.isExtensionUiStandaloneWindow;

function notifyCoverChange(stack: IModalAnimationStack) {
  stack.coverVersion += 1;
  stack.coverListeners.forEach((listener) => listener());
}

function updateModalStack(
  stack: IModalAnimationStack,
  rootState: NavigationState | undefined,
) {
  const activeRoutes = rootState?.routes.slice(0, rootState.index + 1) ?? [];
  const firstModalKey = activeRoutes.find(isModalRootRoute)?.key;
  stack.entries.forEach((entry, key) => {
    const { screen, backdrop, stackedBackdrop, disableScale, instant, flat } =
      entry;
    if (!screen.isConnected) {
      return;
    }
    const index = activeRoutes.findIndex((route) => route.key === key);
    const hidden = !!rootState && index === -1;
    if (!hidden) {
      entry.index = index;
      if (entry.entering) {
        return;
      }
    }
    if (!stack.wide) {
      screen.style.opacity = '';
      screen.style.maxWidth = '';
      screen.style.maxHeight = '';
      if (backdrop) {
        backdrop.style.opacity = '0';
      }
      if (!disableModalAnimation) {
        screen.style.transition = modalSlideTransition;
        screen.style.transform = `translateY(${hidden ? stack.screenHeight : 0}px)`;
      }
      return;
    }
    if (backdrop) {
      if (instant && hidden) {
        setOpacityAtOnce(backdrop, '0');
      } else {
        backdrop.style.opacity = firstModalKey === key ? '1' : '0';
      }
    }
    if (stackedBackdrop) {
      stackedBackdrop.style.opacity = hidden ? '0' : '1';
    }
    if (instant && hidden) {
      screen.style.transform = '';
      setOpacityAtOnce(screen, '0');
      return;
    }

    // Wait for each arriving modal's options before adding its depth.
    const depth = hidden
      ? 0
      : activeRoutes.slice(index + 1).filter((route) => {
          const above = stack.entries.get(route.key);
          return above ? !above.flat : !isModalRootRoute(route);
        }).length;
    screen.style.transition = hidden
      ? modalEaseOutTransition
      : modalBounceInTransition;
    screen.style.opacity = hidden ? '0' : '1';
    if (hidden) {
      screen.style.transform = disableScale ? '' : 'scale(0.95)';
    } else {
      screen.style.transform =
        depth === 0
          ? ''
          : `translateY(${-30 * depth}px) scale(${1 - 0.05 * depth})`;
    }

    // A closing screen can outlive its route in the navigation state.
    const previousRoute = activeRoutes[entry.index - 1];
    const previousScreen =
      previousRoute && stack.entries.get(previousRoute.key)?.screen;
    if (hidden && !flat && canMorphFrom(previousScreen)) {
      screen.style.maxWidth = `${previousScreen.offsetWidth}px`;
      screen.style.maxHeight = `${previousScreen.offsetHeight}px`;
    } else {
      screen.style.maxWidth = '';
      screen.style.maxHeight = '';
    }
  });
}

const modalStyleGtMd = {
  transition: modalBounceInTransition,
  willChange: 'opacity, transform',
};

const modalStyleMd = disableModalAnimation
  ? {
      willChange: 'transform',
    }
  : {
      transition: modalSlideTransition,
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
  borderRadius: '$6',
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

  const rootNavigation = navigation
    .getParent<IRootNavigation | undefined>()
    ?.getParent<IRootNavigation | undefined>();
  const rootRouteKey = useContext(RootModalRouteKeyContext) ?? state.key;
  const getRootState = rootNavigation?.getState;
  const animationStack = useMemo(
    () => getModalAnimationStack(getRootState),
    [getRootState],
  );
  const root = getRootState?.();
  const rootRoutes = root?.routes.slice(0, root.index + 1);
  const firstModalKey = rootRoutes?.find(isModalRootRoute)?.key;
  const modalScreenRef = useRef<HTMLElement | null>(null);
  const backdropRef = useRef<HTMLElement | null>(null);
  const stackedBackdropRef = useRef<HTMLElement | null>(null);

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
  // Hoisted the same way: the whole stack shows and hides at once
  const disableEnterExitAnimation = state.routes.some(
    (route) => !!descriptors[route.key]?.options?.disableEnterExitAnimation,
  );
  // And the same way: the whole stack opens over another modal as over a page
  const ownStackBackdrop = state.routes
    .map((route) => descriptors[route.key]?.options?.stackBackdrop)
    .find((backdrop) => backdrop !== undefined);
  // The whole stack asks, once, that whatever opens over it dims it
  const dimsWhenCovered = state.routes.some(
    (route) => !!descriptors[route.key]?.options?.dimsWhenCovered,
  );
  // What the modal right under this one asked for. A modal fills its entry in
  // as it mounts: subscribed to, so one mounted in the same pass as the modal
  // under it still learns of it
  const subscribeCover = useCallback(
    (listener: () => void) => {
      animationStack.coverListeners.add(listener);
      return () => {
        animationStack.coverListeners.delete(listener);
      };
    },
    [animationStack],
  );
  const getCoverVersion = useCallback(
    () => animationStack.coverVersion,
    [animationStack],
  );
  useSyncExternalStore(subscribeCover, getCoverVersion, getCoverVersion);
  const ownRootIndex =
    rootRoutes?.findIndex((route) => route.key === rootRouteKey) ?? -1;
  const routeUnder =
    ownRootIndex > 0 ? rootRoutes?.[ownRootIndex - 1] : undefined;
  const isUnderDimmed = Boolean(
    routeUnder &&
    isModalRootRoute(routeUnder) &&
    animationStack.entries.get(routeUnder.key)?.dimsWhenCovered,
  );
  // Its own choice first; else the window under decides for everything that
  // opens over it (a picker, a confirmation, another feature's window), so
  // none of them needs a flag of its own
  const stackBackdrop =
    ownStackBackdrop ?? (isUnderDimmed ? 'separate' : undefined);
  // StackView keeps a popped card mounted for its exit. A header update can
  // re-render it after its route is gone. Keep the backdrop and geometry
  // committed for this card until it unmounts or a new first modal takes over.
  const exiting =
    ownRootIndex < 0 ? animationStack.entries.get(rootRouteKey) : undefined;
  const hasBackdrop = firstModalKey
    ? firstModalKey === rootRouteKey
    : !!exiting?.backdrop;
  const hasStackedBackdrop =
    media.gtMd &&
    (exiting
      ? !!exiting.stackedBackdrop
      : !!firstModalKey && !hasBackdrop && stackBackdrop === 'separate');
  const disableStackAnimation = exiting?.flat ?? !!stackBackdrop;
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
    const screen = modalScreenRef.current;
    if (!screen) {
      return;
    }
    const rootState = getRootState?.();
    const existing = animationStack.entries.get(rootRouteKey);
    animationStack.entries.set(rootRouteKey, {
      screen,
      backdrop: backdropRef.current,
      stackedBackdrop: stackedBackdropRef.current,
      index:
        existing?.index ??
        rootState?.routes.findIndex((route) => route.key === rootRouteKey) ??
        0,
      entering: existing?.screen === screen ? existing.entering : true,
      disableScale: disableEnterScaleAnimation,
      instant: disableEnterExitAnimation,
      flat: disableStackAnimation,
      dimsWhenCovered,
    });
    if (Boolean(existing?.dimsWhenCovered) !== dimsWhenCovered) {
      notifyCoverChange(animationStack);
    }
    animationStack.wide = media.gtMd;
    animationStack.screenHeight = screenHeight;
    if (!animationStack.unsubscribe && rootNavigation) {
      animationStack.unsubscribe = rootNavigation.addListener('state', () => {
        updateModalStack(animationStack, getRootState?.());
      });
    }
    updateModalStack(animationStack, rootState);
  }, [
    animationStack,
    disableEnterExitAnimation,
    disableEnterScaleAnimation,
    disableStackAnimation,
    dimsWhenCovered,
    getRootState,
    hasBackdrop,
    hasStackedBackdrop,
    media.gtMd,
    rootNavigation,
    rootRouteKey,
    screenHeight,
  ]);

  useLayoutEffect(() => {
    const screen = modalScreenRef.current;
    return () => {
      const entry = animationStack.entries.get(rootRouteKey);
      if (entry?.screen !== screen) {
        return;
      }
      animationStack.entries.delete(rootRouteKey);
      if (entry.dimsWhenCovered) {
        notifyCoverChange(animationStack);
      }
      if (animationStack.entries.size === 0) {
        animationStack.unsubscribe?.();
        animationStack.unsubscribe = undefined;
      }
    };
  }, [animationStack, rootRouteKey]);

  useLayoutEffect(() => {
    const screen = modalScreenRef.current;
    if (!screen) {
      return;
    }
    const finishEntering = () => {
      const entry = animationStack.entries.get(rootRouteKey);
      if (entry?.screen === screen) {
        entry.entering = false;
        updateModalStack(animationStack, getRootState?.());
      }
    };
    if (media.gtMd && disableEnterExitAnimation) {
      finishEntering();
      setOpacityAtOnce(screen, '1');
      const { current: backdrop } = backdropRef;
      if (backdrop) {
        setOpacityAtOnce(backdrop, '1');
      }
      const { current: stackedBackdrop } = stackedBackdropRef;
      if (stackedBackdrop) {
        setOpacityAtOnce(stackedBackdrop, '1');
      }
      return;
    }

    const { transition } = screen.style;
    if (media.gtMd) {
      screen.style.transition = 'none';
    }
    const routes = getRootState?.().routes;
    const modalIndex =
      routes?.findIndex((route) => route.key === rootRouteKey) ?? 0;
    const previousRoute = routes?.[modalIndex - 1];
    const previousScreen =
      previousRoute && animationStack.entries.get(previousRoute.key)?.screen;
    const morphFromPrevious =
      media.gtMd &&
      hasCustomContentSize &&
      !disableStackAnimation &&
      canMorphFrom(previousScreen);
    if (media.gtMd) {
      screen.style.opacity = '0';
      screen.style.transform = disableEnterScaleAnimation ? '' : 'scale(0.95)';
      if (morphFromPrevious) {
        screen.style.maxWidth = `${previousScreen.offsetWidth}px`;
        screen.style.maxHeight = `${previousScreen.offsetHeight}px`;
      }
    } else if (!disableModalAnimation) {
      screen.style.transform = `translateY(${screenHeight}px)`;
    }

    // Commit the starting geometry before reenabling the transitions.
    void screen.offsetHeight;
    if (media.gtMd) {
      screen.style.transition = transition;
    }
    const animationFrame = requestAnimationFrame(finishEntering);
    return () => cancelAnimationFrame(animationFrame);
    // The enter transition belongs to the mounted screen.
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
    backdropRef.current = ref as HTMLElement | null;
  }, []);

  const stackedBackdropRefCallback = useCallback(
    (ref: TamaguiElement | null) => {
      stackedBackdropRef.current = ref as HTMLElement | null;
    },
    [],
  );

  const modalScreenRefCallback = useCallback((ref: TamaguiElement | null) => {
    modalScreenRef.current = ref as HTMLElement | null;
  }, []);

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
            {hasBackdrop ? (
              <YStack
                testID={backdropId}
                ref={backdropRefCallback}
                fullscreen
                bg="$bgBackdrop"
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

            {hasStackedBackdrop ? (
              <YStack
                fullscreen
                pointerEvents="none"
                testID="app-modal-stacked-backdrop"
                ref={stackedBackdropRefCallback}
                bg="$bgBackdrop"
                style={backdropStyle}
              />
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
