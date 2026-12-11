/* eslint-disable react/prop-types */
import type {
  ComponentProps,
  MutableRefObject,
  PropsWithChildren,
  ReactElement,
  RefObject,
} from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  OverlayView,
  useNestedOverlayLevel,
} from '@onekeyfe/react-native-native-overlay';
import { useIntl } from 'react-intl';
import { I18nManager, Platform, useWindowDimensions } from 'react-native';

import {
  Button,
  SizableText,
  Stack,
  View,
  XStack,
  YStack,
  getTokenValue,
  useBackHandler,
  useDeferredPromise,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { IDeferredPromise, IElement } from '@onekeyhq/components';
import {
  useDeferredGuideBlocker,
  useIsDeferredGuideBlocked,
} from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { useSpotlightPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/spotlight';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ESpotlightTour } from '@onekeyhq/shared/src/spotlight';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useSplitViewDetailOffset } from '../../provider/Container/TableSplitViewContainer/SplitViewDetailOffsetContext';

import { useSpotlightAnchorVisibility } from './useSpotlightAnchorVisibility';

import type { IOverlayLevel } from '@onekeyfe/react-native-native-overlay';
import type { ViewInstance } from 'react-native';

export type ISpotlightViewProps = PropsWithChildren<{
  anchorRef?: RefObject<IElement | null>;
  onAnchorLayout?: () => void;
  containerProps?: Omit<ComponentProps<typeof View>, 'children'>;
  content: ReactElement;
  cardBorderRadius?: number;
  highlightBorderRadius?: number;
  confirmButtonBorderRadius?: ComponentProps<typeof Button>['borderRadius'];
  confirmButtonPaddingHorizontal?: number;
  cardPadding?: number;
  cardPaddingBottom?: number;
  cardGap?: number;
  cardMaxWidth?: number;
  alignCardToAnchorEnd?: boolean;
  childrenPaddingVertical?: number;
  childrenPaddingHorizontal?: number;
  showHighlightBackground?: boolean;
  highlightBackgroundOpacity?: number;
  floatingOffset?: number;
  visible: boolean;
  onConfirm?: () => void;
  confirmText?: string;
  closeOnBackdropPress?: boolean;
  matchTriggerSize?: boolean;
  deferUntilIdle?: boolean;
  replaceChildren?: ReactElement;
}>;

interface IFloatingPosition {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ISpotlightContentEvent = ISpotlightViewProps & {
  triggerRef: RefObject<ViewInstance>;
  floatingOffset: number;
  childrenPaddingVertical?: number;
  childrenPaddingHorizontal?: number;
};

export type ISpotlightProps = PropsWithChildren<{
  containerProps?: ISpotlightViewProps['containerProps'];
  isVisible?: boolean;
  message: string;
  illustration?: ReactElement;
  illustrationGap?: number;
  cardBorderRadius?: number;
  highlightBorderRadius?: number;
  confirmButtonBorderRadius?: ISpotlightViewProps['confirmButtonBorderRadius'];
  confirmButtonPaddingHorizontal?: number;
  cardPadding?: number;
  cardPaddingBottom?: number;
  cardGap?: number;
  cardMaxWidth?: number;
  alignCardToAnchorEnd?: boolean;
  confirmText?: string;
  tourName: ESpotlightTour;
  delayMs?: number;
  floatingOffset?: number;
  childrenPaddingVertical?: number;
  childrenPaddingHorizontal?: number;
  showHighlightBackground?: boolean;
  highlightBackgroundOpacity?: number;
  replaceChildren?: ReactElement;
  closeOnBackdropPress?: boolean;
  matchTriggerSize?: boolean;
  deferUntilIdle?: boolean;
  requireVisibleAnchor?: boolean;
}>;

function SpotlightContent({
  initProps,
  triggerPropsRef,
  level,
  visible,
  onClose,
}: {
  level: IOverlayLevel;
  visible: boolean;
  onClose: () => void;
  initProps: ISpotlightContentEvent;
  triggerPropsRef: MutableRefObject<{
    defer?: IDeferredPromise<unknown>;
    trigger: ((props: ISpotlightContentEvent) => void) | undefined;
  }>;
}) {
  const intl = useIntl();
  const isGuideBlocked = useIsDeferredGuideBlocked();

  const { gtMd } = useMedia();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { left: safeAreaLeft, right: safeAreaRight } = useSafeAreaInsets();
  const [props, setProps] = useState(initProps);
  const usePortalCoordinates =
    platformEnv.isNative && props.alignCardToAnchorEnd;
  // Track pane changes for measurement; the overlay itself spans the window.
  const detailOffset = useSplitViewDetailOffset();
  const portalStartOffset =
    platformEnv.isNativeAndroid && usePortalCoordinates ? detailOffset : 0;
  const portalRef = useRef<IElement | null>(null);
  const portalMeasureRequest = useRef(0);
  const [portalFrame, setPortalFrame] = useState<
    IFloatingPosition & { startOffset: number }
  >();
  const [floatingPosition, setFloatingPosition] = useState<IFloatingPosition>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  });

  // Keep the closing guide's offset, but require a fresh report on every
  // opening (including a reopen before the previous exit finishes).
  const correctAnchorByWindowOffset = Platform.select({
    ios: Boolean(usePortalCoordinates),
    default: false,
  });
  const needsWindowOffset = visible && correctAnchorByWindowOffset;
  const offsetCycleRef = useRef({ active: false, id: 0 });
  if (needsWindowOffset && !offsetCycleRef.current.active) {
    offsetCycleRef.current.id += 1;
  }
  offsetCycleRef.current.active = needsWindowOffset;
  const offsetCycle = offsetCycleRef.current.id;
  const [reportedOffset, setReportedOffset] = useState<{
    cycle: number;
    x: number;
    y: number;
  }>();
  const anchorWindowOffset = reportedOffset;
  const [windowOffsetRequest, setWindowOffsetRequest] = useState(0);
  const handleAnchorWindowOffset = useCallback(
    (offset: { x: number; y: number }) => {
      if (
        !offsetCycleRef.current.active ||
        offsetCycleRef.current.id !== offsetCycle
      )
        return;
      setReportedOffset((previous) =>
        previous?.cycle === offsetCycle &&
        previous.x === offset.x &&
        previous.y === offset.y
          ? previous
          : { ...offset, cycle: offsetCycle },
      );
    },
    [offsetCycle],
  );
  const anchorWindowOffsetReady =
    !correctAnchorByWindowOffset || reportedOffset?.cycle === offsetCycle;

  const md = useMedia();

  const measureTriggerInWindow = useCallback(() => {
    if (initProps.triggerRef) {
      const noNativeNavigator =
        platformEnv.isDesktopWin || platformEnv.isDesktopLinux;

      // Requires a -30px offset to compensate for window title bar height
      const extraY = noNativeNavigator ? -30 : 0;

      initProps.triggerRef.current?.measureInWindow((x, y, width, height) => {
        // The modal origin can move while the trigger keeps the same local rect.
        if (
          needsWindowOffset &&
          offsetCycleRef.current.active &&
          offsetCycleRef.current.id === offsetCycle
        ) {
          setWindowOffsetRequest((request) => request + 1);
        }
        if (
          floatingPosition.x === x &&
          floatingPosition.y === y + extraY &&
          floatingPosition.width === width &&
          floatingPosition.height === height
        ) {
          return;
        }
        setFloatingPosition({
          x,
          y: y + extraY,
          width,
          height,
        });
      });
    }
  }, [initProps.triggerRef, floatingPosition, needsWindowOffset, offsetCycle]);

  useLayoutEffect(() => {
    measureTriggerInWindow();
  }, [md, measureTriggerInWindow, windowHeight, windowWidth]);

  useLayoutEffect(() => {
    if (triggerPropsRef.current) {
      triggerPropsRef.current.trigger = (params) => {
        setProps(params);
      };
      if (triggerPropsRef.current.defer) {
        triggerPropsRef.current.defer.resolve(undefined);
      }
    }
  }, [initProps.triggerRef, measureTriggerInWindow, triggerPropsRef]);
  const {
    children,
    content,
    cardBorderRadius,
    highlightBorderRadius,
    confirmButtonBorderRadius,
    confirmButtonPaddingHorizontal,
    cardPadding,
    cardPaddingBottom,
    cardGap,
    cardMaxWidth,
    alignCardToAnchorEnd = false,
    onConfirm,
    confirmText,
    closeOnBackdropPress = false,
    matchTriggerSize = false,
    deferUntilIdle = false,
    floatingOffset,
    childrenPaddingHorizontal = 8,
    childrenPaddingVertical = 8,
    showHighlightBackground = true,
    highlightBackgroundOpacity = 1,
  } = props;

  const isRendered = floatingPosition.width > 0;
  const overlayVisible =
    visible &&
    isRendered &&
    !(deferUntilIdle && isGuideBlocked) &&
    anchorWindowOffsetReady;
  const hasPortalLayout =
    !usePortalCoordinates ||
    ((portalFrame?.width ?? 0) > 0 &&
      portalFrame?.startOffset === portalStartOffset);
  const portalX = usePortalCoordinates ? (portalFrame?.x ?? 0) : 0;
  const portalY = usePortalCoordinates ? (portalFrame?.y ?? 0) : 0;
  const portalWidth = usePortalCoordinates
    ? (portalFrame?.width ?? windowWidth)
    : windowWidth;
  const anchorLeftProperty =
    usePortalCoordinates && I18nManager.isRTL ? 'end' : 'left';
  const anchorPosition = useMemo(() => {
    if (!correctAnchorByWindowOffset || !anchorWindowOffset)
      return floatingPosition;
    return {
      ...floatingPosition,
      x: floatingPosition.x + anchorWindowOffset.x,
      y: floatingPosition.y + anchorWindowOffset.y,
    };
  }, [correctAnchorByWindowOffset, anchorWindowOffset, floatingPosition]);
  const shouldMeasurePortal = usePortalCoordinates && overlayVisible;
  const measurePortalInWindow = useCallback(() => {
    if (!usePortalCoordinates) return;
    const portal = portalRef.current;
    portalMeasureRequest.current += 1;
    const request = portalMeasureRequest.current;
    portal?.measureInWindow((x, y, width, height) => {
      if (
        request !== portalMeasureRequest.current ||
        portal !== portalRef.current
      )
        return;
      setPortalFrame((previous) =>
        previous?.x === x &&
        previous?.y === y &&
        previous?.width === width &&
        previous?.height === height &&
        previous?.startOffset === portalStartOffset
          ? previous
          : { x, y, width, height, startOffset: portalStartOffset },
      );
      measureTriggerInWindow();
    });
  }, [measureTriggerInWindow, usePortalCoordinates, portalStartOffset]);

  useLayoutEffect(() => {
    if (shouldMeasurePortal) {
      measurePortalInWindow();
    }
    return () => {
      portalMeasureRequest.current += 1;
    };
  }, [
    shouldMeasurePortal,
    measurePortalInWindow,
    windowHeight,
    windowWidth,
    portalStartOffset,
  ]);

  if (platformEnv.isDev && !isRendered) {
    console.error(
      'The Spotlight on the current page is not visible, so the measured width is 0. Please change the visibility to true when the page is focused',
    );
  }

  const floatingStyle = useMemo(() => {
    if (!isRendered) return undefined;
    const top =
      anchorPosition.y +
      anchorPosition.height +
      floatingOffset +
      childrenPaddingVertical -
      portalY;

    if (alignCardToAnchorEnd) {
      const edgePadding = getTokenValue('$2', 'space');
      // Native portals can occupy a split-view pane instead of the whole window.
      const minLeft = Math.max(0, safeAreaLeft - portalX) + edgePadding;
      const maxRight =
        Math.min(portalWidth, windowWidth - safeAreaRight - portalX) -
        edgePadding;
      const availableWidth = Math.max(0, maxRight - minLeft);
      const width = Math.min(cardMaxWidth ?? availableWidth, availableWidth);
      const anchorRight =
        anchorPosition.x +
        anchorPosition.width +
        childrenPaddingHorizontal -
        portalX;

      return {
        top,
        [anchorLeftProperty]: Math.max(
          minLeft,
          Math.min(anchorRight - width, maxRight - width),
        ),
        width,
        maxWidth: cardMaxWidth,
      };
    }

    return {
      top,
      left: gtMd ? anchorPosition.x - childrenPaddingHorizontal : '$4',
      right: gtMd ? undefined : '$4',
      maxWidth: cardMaxWidth ?? (gtMd ? 354 : undefined),
    };
  }, [
    isRendered,
    anchorPosition.y,
    anchorPosition.height,
    anchorPosition.x,
    anchorPosition.width,
    floatingOffset,
    childrenPaddingVertical,
    gtMd,
    childrenPaddingHorizontal,
    cardMaxWidth,
    alignCardToAnchorEnd,
    safeAreaLeft,
    safeAreaRight,
    windowWidth,
    portalX,
    portalY,
    portalWidth,
    anchorLeftProperty,
  ]);

  const handleBackPress = useCallback(() => true, []);
  const handleConfirm = useCallback(() => {
    if (overlayVisible) onConfirm?.();
  }, [onConfirm, overlayVisible]);
  const hasOverlayRef = useRef(false);
  if (overlayVisible) hasOverlayRef.current = true;
  const handleOverlayClose = useCallback(() => {
    hasOverlayRef.current = false;
    setPortalFrame(undefined);
    onClose();
  }, [onClose]);
  useEffect(() => {
    // A cancelled, unmeasured or deferred guide has no host exit to await.
    if (!visible && !hasOverlayRef.current) onClose();
  }, [onClose, visible]);
  useBackHandler(handleBackPress, overlayVisible);
  return (
    <OverlayView
      visible={overlayVisible}
      onClose={handleOverlayClose}
      level={level}
      presentation="fullscreen"
      dismissOnBackPress={false}
      // The offset probe needs the content mounted while the host is still
      // hidden, so the guide can be placed before it is presented.
      keepContentMounted={correctAnchorByWindowOffset}
      windowOffsetRequest={windowOffsetRequest}
      onWindowOffset={
        correctAnchorByWindowOffset ? handleAnchorWindowOffset : undefined
      }
    >
      <Stack
        ref={usePortalCoordinates ? portalRef : undefined}
        onLayout={usePortalCoordinates ? measurePortalInWindow : undefined}
        collapsable={
          platformEnv.isNativeAndroid || usePortalCoordinates
            ? false
            : undefined
        }
        testID="spotlight-content"
        transition="quick"
        animateOnly={ANIMATE_ONLY_OPACITY}
        bg={hasPortalLayout ? 'rgba(0,0,0,0.3)' : 'transparent'}
        pointerEvents={hasPortalLayout ? undefined : 'none'}
        position="absolute"
        top={0}
        bottom={0}
        {...(platformEnv.isNativeAndroid && usePortalCoordinates
          ? { start: 0, end: 0 }
          : { left: 0, right: 0 })}
        enterStyle={{
          opacity: 0,
        }}
        exitStyle={{ opacity: 0 }}
      >
        {hasPortalLayout ? (
          <>
            <Stack
              testID="spotlight-backdrop"
              position="absolute"
              inset={0}
              onPress={closeOnBackdropPress ? handleConfirm : undefined}
              accessible={false}
            />
            <Stack
              testID="spotlight-highlight"
              position="absolute"
              pointerEvents="none"
              top={anchorPosition.y - portalY - childrenPaddingVertical}
              {...{
                [anchorLeftProperty]:
                  anchorPosition.x - portalX - childrenPaddingHorizontal,
              }}
              width={
                matchTriggerSize
                  ? anchorPosition.width + childrenPaddingHorizontal * 2
                  : undefined
              }
              height={
                matchTriggerSize
                  ? anchorPosition.height + childrenPaddingVertical * 2
                  : undefined
              }
              borderRadius={highlightBorderRadius ?? '$3'}
              px={childrenPaddingHorizontal}
              py={childrenPaddingVertical}
              overflow="hidden"
            >
              {showHighlightBackground ? (
                <Stack
                  position="absolute"
                  inset={0}
                  bg="$bg"
                  opacity={highlightBackgroundOpacity}
                />
              ) : null}
              {/* The copy must occupy the same box the trigger had on the page.
                  A bare wrapper collapses flex triggers (they size from
                  `flexBasis: 0`) and their content clips to nothing. */}
              <Stack
                testID="spotlight-highlight-body"
                position="relative"
                width="100%"
                height="100%"
              >
                {children}
              </Stack>
            </Stack>
            <YStack
              testID="spotlight-card"
              position="absolute"
              bg="$bg"
              px={cardPadding ?? '$4'}
              py={cardPadding ?? '$3.5'}
              pb={cardPaddingBottom ?? cardPadding ?? '$3.5'}
              gap={cardGap ?? '$3.5'}
              borderRadius={cardBorderRadius ?? '$3'}
              outlineColor="$borderSubdued"
              outlineStyle="solid"
              outlineWidth="$px"
              elevation={20}
              {...floatingStyle}
            >
              <Stack>{content}</Stack>
              <XStack jc="flex-end">
                <Button
                  testID="spotlight-btn"
                  variant="primary"
                  borderRadius={confirmButtonBorderRadius ?? '$2'}
                  px={confirmButtonPaddingHorizontal}
                  size="small"
                  onPress={handleConfirm}
                >
                  {confirmText ??
                    intl.formatMessage({ id: ETranslations.global_done })}
                </Button>
              </XStack>
            </YStack>
          </>
        ) : null}
      </Stack>
    </OverlayView>
  );
}

export function SpotlightView({
  anchorRef,
  onAnchorLayout,
  containerProps,
  children,
  replaceChildren,
  content,
  cardBorderRadius,
  highlightBorderRadius,
  confirmButtonBorderRadius,
  confirmButtonPaddingHorizontal,
  cardPadding,
  cardPaddingBottom,
  cardGap,
  cardMaxWidth,
  alignCardToAnchorEnd,
  childrenPaddingVertical,
  childrenPaddingHorizontal,
  showHighlightBackground,
  highlightBackgroundOpacity,
  floatingOffset = 12,
  visible = false,
  onConfirm,
  confirmText,
  closeOnBackdropPress,
  matchTriggerSize,
  deferUntilIdle,
}: ISpotlightViewProps) {
  const level = useNestedOverlayLevel();
  useDeferredGuideBlocker(visible && !deferUntilIdle);
  const defer = useDeferredPromise();
  const localTriggerRef = useRef<IElement | null>(null);
  const triggerRef = anchorRef ?? localTriggerRef;
  const [contentMounted, setContentMounted] = useState(visible);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  useEffect(() => {
    if (visible) setContentMounted(true);
  }, [visible]);
  const handleClose = useCallback(() => {
    if (!visibleRef.current) setContentMounted(false);
  }, []);
  const triggerPropsRef = useRef<{
    trigger: ((props: ISpotlightContentEvent) => void) | undefined;
    defer: IDeferredPromise<unknown>;
  }>({
    trigger: undefined,
    defer,
  });
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      await defer.promise;
      if (cancelled) return;
      triggerPropsRef.current.trigger?.({
        visible,
        children: replaceChildren || children,
        content,
        cardBorderRadius,
        highlightBorderRadius,
        confirmButtonBorderRadius,
        confirmButtonPaddingHorizontal,
        cardPadding,
        cardPaddingBottom,
        cardGap,
        cardMaxWidth,
        alignCardToAnchorEnd,
        onConfirm,
        confirmText,
        closeOnBackdropPress,
        matchTriggerSize,
        deferUntilIdle,
        triggerRef: triggerRef as RefObject<ViewInstance>,
        floatingOffset,
        childrenPaddingVertical,
        childrenPaddingHorizontal,
        showHighlightBackground,
        highlightBackgroundOpacity,
      });
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    children,
    content,
    cardBorderRadius,
    highlightBorderRadius,
    confirmButtonBorderRadius,
    confirmButtonPaddingHorizontal,
    cardPadding,
    cardPaddingBottom,
    cardGap,
    cardMaxWidth,
    alignCardToAnchorEnd,
    defer,
    floatingOffset,
    onConfirm,
    confirmText,
    closeOnBackdropPress,
    matchTriggerSize,
    deferUntilIdle,
    replaceChildren,
    visible,
    childrenPaddingVertical,
    childrenPaddingHorizontal,
    showHighlightBackground,
    highlightBackgroundOpacity,
    triggerRef,
  ]);

  return (
    <>
      {onAnchorLayout ? (
        <Stack
          ref={triggerRef}
          collapsable={false}
          onLayout={onAnchorLayout}
          {...containerProps}
        >
          {children}
        </Stack>
      ) : (
        <View ref={triggerRef} collapsable={false} {...containerProps}>
          {children}
        </View>
      )}
      {visible || contentMounted ? (
        <SpotlightContent
          visible={visible}
          onClose={handleClose}
          level={level}
          triggerPropsRef={triggerPropsRef}
          initProps={{
            visible,
            children: replaceChildren || children,
            content,
            cardBorderRadius,
            highlightBorderRadius,
            confirmButtonBorderRadius,
            confirmButtonPaddingHorizontal,
            cardPadding,
            cardPaddingBottom,
            cardGap,
            cardMaxWidth,
            alignCardToAnchorEnd,
            onConfirm,
            confirmText,
            closeOnBackdropPress,
            matchTriggerSize,
            deferUntilIdle,
            floatingOffset,
            childrenPaddingVertical,
            childrenPaddingHorizontal,
            showHighlightBackground,
            highlightBackgroundOpacity,
            triggerRef: triggerRef as RefObject<ViewInstance>,
          }}
        />
      ) : null}
    </>
  );
}

export const useSpotlight = (tourName: ESpotlightTour) => {
  const [{ data }] = useSpotlightPersistAtom();
  const times = data[tourName] ?? 0;
  const tourVisited = useCallback(
    async (manualTimes?: number) => {
      void backgroundApiProxy.serviceSpotlight.updateTourTimes({
        tourName,
        manualTimes,
      });
    },
    [tourName],
  );
  return useMemo(
    () => ({
      isFirstVisit: times === 0,
      tourVisited,
      tourTimes: times || 0,
    }),
    [times, tourVisited],
  );
};

export function Spotlight(props: ISpotlightProps) {
  const {
    isVisible,
    tourName,
    message,
    illustration,
    illustrationGap,
    cardBorderRadius,
    highlightBorderRadius,
    confirmButtonBorderRadius,
    confirmButtonPaddingHorizontal,
    cardPadding,
    cardPaddingBottom,
    cardGap,
    cardMaxWidth,
    alignCardToAnchorEnd,
    confirmText,
    children,
    containerProps,
    delayMs = 0,
    floatingOffset,
    childrenPaddingVertical,
    childrenPaddingHorizontal,
    showHighlightBackground,
    highlightBackgroundOpacity,
    replaceChildren,
    closeOnBackdropPress,
    matchTriggerSize,
    deferUntilIdle = false,
    requireVisibleAnchor = false,
  } = props;
  const [isLocked] = useAppIsLockedAtom();
  const isGuideBlocked = useIsDeferredGuideBlocked();
  const { isFirstVisit, tourVisited } = useSpotlight(tourName);
  const triggerRef = useRef<IElement | null>(null);
  const shouldCheckAnchor =
    requireVisibleAnchor && !!isVisible && isFirstVisit && !isLocked;
  const { isAnchorVisible, measureAnchor } = useSpotlightAnchorVisibility(
    triggerRef,
    shouldCheckAnchor,
  );
  const checkAnchorVisibility = requireVisibleAnchor
    ? measureAnchor
    : undefined;
  const canShow =
    !!isVisible &&
    !(deferUntilIdle && isGuideBlocked) &&
    (!requireVisibleAnchor || isAnchorVisible);
  const onAnchorLayout = useCallback(() => {
    if (shouldCheckAnchor) measureAnchor();
  }, [measureAnchor, shouldCheckAnchor]);
  const [isShow, setIsShow] = useState(false);
  useLayoutEffect(() => {
    if (deferUntilIdle && !canShow) setIsShow(false);
  }, [canShow, deferUntilIdle]);
  useEffect(() => {
    let cancelled = false;
    const timerId = setTimeout(
      () => {
        if (checkAnchorVisibility && canShow) {
          checkAnchorVisibility((isInViewport) => {
            if (!cancelled) setIsShow(isInViewport);
          });
        } else {
          setIsShow(canShow);
        }
      },
      canShow ? delayMs : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [delayMs, canShow, checkAnchorVisibility]);
  const visible =
    isFirstVisit && isShow && !isLocked && (!deferUntilIdle || canShow);

  return (
    <SpotlightView
      anchorRef={triggerRef}
      onAnchorLayout={requireVisibleAnchor ? onAnchorLayout : undefined}
      visible={visible}
      cardBorderRadius={cardBorderRadius}
      highlightBorderRadius={highlightBorderRadius}
      confirmButtonBorderRadius={confirmButtonBorderRadius}
      confirmButtonPaddingHorizontal={confirmButtonPaddingHorizontal}
      cardPadding={cardPadding}
      cardPaddingBottom={cardPaddingBottom}
      cardGap={cardGap}
      cardMaxWidth={cardMaxWidth}
      alignCardToAnchorEnd={alignCardToAnchorEnd}
      content={
        illustration ? (
          <YStack gap={illustrationGap ?? '$3'}>
            {illustration}
            <SizableText size="$bodyMd">{message}</SizableText>
          </YStack>
        ) : (
          <SizableText size="$bodyMd">{message}</SizableText>
        )
      }
      onConfirm={() => tourVisited()}
      confirmText={confirmText}
      closeOnBackdropPress={closeOnBackdropPress}
      matchTriggerSize={matchTriggerSize}
      deferUntilIdle={deferUntilIdle}
      containerProps={containerProps}
      floatingOffset={floatingOffset}
      childrenPaddingVertical={childrenPaddingVertical}
      childrenPaddingHorizontal={childrenPaddingHorizontal}
      showHighlightBackground={showHighlightBackground}
      highlightBackgroundOpacity={highlightBackgroundOpacity}
      replaceChildren={replaceChildren}
    >
      {children}
    </SpotlightView>
  );
}
