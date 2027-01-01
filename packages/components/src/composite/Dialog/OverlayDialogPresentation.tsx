import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ComponentProps, PropsWithChildren } from 'react';

import {
  DEFAULT_OVERLAY_ANIMATIONS,
  overlayStore,
} from '@onekeyfe/react-native-native-overlay';
import { Animated, Platform, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useKeyboardTranslation } from '../../hooks/useKeyboardAnimation';
import { useSafeAreaFrame, useSafeAreaInsets } from '../../hooks/useLayout';
import { OVERLAY_SHEET_MAX_WIDTH } from '../../hooks/useOverlayWidthClass';
import { useTheme } from '../../hooks/useStyle';
import { useIPadModalPageWidth } from '../../layouts/Page/iPadModalPageContext';
import { ScrollView } from '../../layouts/ScrollView';
import { ThemeableStack } from '../../primitives';
import { HostedOverlayView as OverlayView } from '../../shared/HostedOverlayView';

import { DIALOG_CARD_MAX_HEIGHT_PERCENT } from './boundedDialogLayout';
import { DialogSheetPresentationContext } from './context';

import type { IDialogSheetLayout } from './context';
import type {
  IOverlayBackdrop,
  IOverlayDismissReason,
  IOverlayLevel,
  IOverlayRequestDismissReason,
  IOverlaySheetOptions,
} from '@onekeyfe/react-native-native-overlay';
import type { LayoutChangeEvent } from 'react-native';

const MAX_CONTENT_WIDTH = 400;
const WINDOW_FRAME_STYLE = {
  flex: 1,
  alignItems: 'center',
  justifyContent: 'flex-end',
} as const;
const SHEET_CORNER_RADIUS = 24;
const CENTER_SIDE_GUTTER = 20;
const CENTER_THEME_DARK = { outlineColor: '$neutral5' } as const;
const CENTER_CARD_STYLE = { outlineStyle: 'solid' } as const;
// Another window of the page, e.g. a floating one, has a size of its own and
// is small: the card may fill it.
const HOSTED_CENTER_CARD_PROPS = {
  maxWidth: '100%',
  maxHeight: '100%',
} as const;
const GESTURE_ROOT_FIT_STYLE = { flexGrow: 0, flexShrink: 1 } as const;
// The overlay's default sheet cap, passed explicitly so content can fit it.
const NATIVE_SHEET_MAX_HEIGHT_RATIO = 0.92;

export function getNativeDialogSheetMaxHeight(windowHeight: number) {
  return Math.floor(windowHeight * NATIVE_SHEET_MAX_HEIGHT_RATIO);
}

export type IOverlayDialogCardProps = Omit<
  ComponentProps<typeof ThemeableStack>,
  'children'
>;

export interface IOverlayDialogPresentationProps extends PropsWithChildren {
  open: boolean;
  level: IOverlayLevel;
  /** Bottom sheet on narrow windows, centered card otherwise. */
  isSheet: boolean;
  iosSheetWithInlineKeyboard?: boolean;
  /** Measured height of the sheet's dialog body (native sheets; 0 otherwise). */
  sheetBodyHeight?: number;
  anchorSheetContentToBottom?: boolean;
  /** Theme token or literal color painted behind the sheet's content. */
  bg?: string;
  dismissOnOverlayPress: boolean;
  /** Android back. Escape never closes a dialog on web. */
  dismissOnBackPress: boolean;
  disableDrag: boolean;
  onRequestClose: () => void;
  /** The exit animation finished; `Dialog.show` unmounts its portal here. */
  onExited?: () => void;
  onVisible?: () => void;
  onAnimationComplete?: (info: { open: boolean }) => void;
  /** Page scope: the page's root-route host and the owning page. */
  page?: { hostKey: string; ownerKey: string };
  /** Centered card only: the former floating panel styling (width, bg…). */
  cardProps?: IOverlayDialogCardProps;
  testID?: string;
}

// Drive the lift on the native thread. The overlay must see a full-window
// frame so it doesn't add its own clearance above the keyboard.
function AndroidSheetFrame({
  children,
  color,
}: PropsWithChildren<{ color: string }>) {
  const { top, bottom } = useSafeAreaInsets();
  const translation = useKeyboardTranslation(bottom);
  const room = useMemo(() => new Animated.Value(0), []);
  const style = useMemo(() => {
    // Keep the top edge inside the safe area on short screens.
    const y = Animated.add(room, translation).interpolate({
      inputRange: [0, 1],
      outputRange: [0, 1],
      extrapolateLeft: 'clamp',
    });
    return { transform: [{ translateY: Animated.subtract(y, room) }] };
  }, [room, translation]);
  const onLayout = useCallback(
    ({ nativeEvent }: LayoutChangeEvent) => {
      room.setValue(Math.max(0, nativeEvent.layout.y - top));
    },
    [room, top],
  );
  const backgroundStyle = useMemo(
    () =>
      ({
        position: 'absolute',
        top: '100%',
        width: '100%',
        height: '100%',
        backgroundColor: color,
      }) as const,
    [color],
  );
  return (
    <Animated.View style={style} onLayout={onLayout}>
      {children}
      {/* Only the background extends under the IME during dismissal. */}
      <View pointerEvents="none" style={backgroundStyle} />
    </Animated.View>
  );
}

/**
 * Renders a Dialog in the native overlay: a bottom sheet or a centered card
 * at `level`, instead of a Tamagui Sheet / Dialog portal.
 */
export function OverlayDialogPresentation({
  open,
  level,
  isSheet,
  sheetBodyHeight = 0,
  anchorSheetContentToBottom = false,
  iosSheetWithInlineKeyboard = false,
  bg,
  dismissOnOverlayPress,
  dismissOnBackPress,
  disableDrag,
  onRequestClose,
  onExited,
  onVisible,
  onAnimationComplete,
  page,
  cardProps,
  testID,
  children,
}: IOverlayDialogPresentationProps) {
  const visibilityState = useRef<'pending' | 'presented' | 'reported'>(
    'pending',
  );
  const notifyVisible = useCallback(() => {
    if (!open || !onVisible || visibilityState.current !== 'presented') {
      return;
    }
    // Page overlays can mount and animate while the page host is hidden.
    if (
      page &&
      (!overlayStore.isPageHostFocused(page.hostKey) ||
        !overlayStore
          .getSnapshot()
          .entries.some(
            (entry) =>
              entry.hostKey === page.hostKey &&
              entry.ownerKey === page.ownerKey &&
              entry.phase === 'active' &&
              !entry.suspended,
          ))
    ) {
      return;
    }
    visibilityState.current = 'reported';
    onVisible();
  }, [open, onVisible, page]);

  useEffect(() => {
    if (!open) {
      visibilityState.current = 'pending';
      return;
    }
    if (!onVisible || !page) return;
    notifyVisible();
    return overlayStore.subscribe(notifyVisible);
  }, [open, onVisible, page, notifyVisible]);

  const theme = useTheme();
  const hostDocument = useHostDocument();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const modalPageWidth = useIPadModalPageWidth();
  // A page-scoped card starts at the iPad modal's origin, not the window's.
  const centerContentSize = useMemo(
    () =>
      page && !isSheet && modalPageWidth && modalPageWidth < windowWidth
        ? { width: modalPageWidth, height: windowHeight }
        : undefined,
    [isSheet, modalPageWidth, page, windowHeight, windowWidth],
  );
  const { width: contentWidth } = useSafeAreaFrame();
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  // UIKit can expand a sheet with an inline keypad. On Android a fitted
  // sheet resizes one layout behind the React content, separating the title
  // from its surface. In both cases let React own the whole surface.
  const pinToWindow =
    isSheet &&
    !page &&
    disableDrag &&
    ((platformEnv.isNativeIOS && iosSheetWithInlineKeyboard) ||
      (platformEnv.isNativeAndroid && anchorSheetContentToBottom));
  const androidWindowSheet = pinToWindow && platformEnv.isNativeAndroid;
  const sheetPresentation = pinToWindow ? 'fullscreen' : 'sheet';
  const sheetAnimation = useMemo(() => {
    if (!pinToWindow) return undefined;
    const { enter } = DEFAULT_OVERLAY_ANIMATIONS.sheet;
    // The Android host can start before its child has a frame. Give it an
    // off-screen origin even on the first layout with the keyboard open.
    return {
      enter: androidWindowSheet ? { ...enter, distance: windowHeight } : enter,
    };
  }, [androidWindowSheet, pinToWindow, windowHeight]);
  // iOS lays sheet content out at the width UIKit gives the sheet (the
  // overlay reports it). Android draws the sheet in the app's content view,
  // which stops at a side navigation bar, so cap the content there; the
  // overlay's max-width surface is never narrower than this.
  const sheetWidth = page
    ? undefined
    : Platform.select({
        ios: pinToWindow
          ? Math.min(windowWidth, OVERLAY_SHEET_MAX_WIDTH)
          : undefined,
        android: Math.min(contentWidth, OVERLAY_SHEET_MAX_WIDTH),
      });
  // Global iOS sheets use UIKit's UISheetPresentationController, which
  // reserves the bottom safe area itself, and Android overlays pad sheets
  // above the navigation bar natively. iOS page and window overlays
  // reach the host's bottom edge, so pad the surface once here.
  const sheetBottomInset =
    (page || pinToWindow) && safeAreaBottom > 0
      ? Platform.select({ ios: safeAreaBottom })
      : undefined;
  const surfaceColor = useMemo(() => {
    if (!bg) {
      return String(theme.bg.val);
    }
    // A dialog may paint its content with a literal color (a branded panel)
    // instead of a theme token. Resolving that literal as a token lands on the
    // ambient theme's bg, which is the wrong color behind dark content and
    // leaves the sheet's bottom safe-area tail white on a light app theme
    // (OK-67133).
    if (!bg.startsWith('$')) {
      return bg;
    }
    const token = bg.slice(1) as keyof typeof theme;
    return String(theme[token]?.val ?? theme.bg.val);
  }, [bg, theme]);

  const sheetMaxHeight = getNativeDialogSheetMaxHeight(windowHeight);
  const sheetLayout = useMemo<IDialogSheetLayout>(
    () => ({
      isSheet,
      // The bottom inset pads the surface outside the measured body.
      maxHeight:
        isSheet && platformEnv.isNative
          ? sheetMaxHeight - (sheetBottomInset ?? 0)
          : undefined,
      bodyHeight: sheetBodyHeight,
    }),
    [isSheet, sheetBodyHeight, sheetBottomInset, sheetMaxHeight],
  );

  const backdrop = useMemo<IOverlayBackdrop>(
    () => ({
      color: String(theme.bgBackdrop.val),
      dismissOnPress: dismissOnOverlayPress,
    }),
    [dismissOnOverlayPress, theme.bgBackdrop.val],
  );
  const sheet = useMemo<IOverlaySheetOptions>(
    () => ({
      maxWidth: OVERLAY_SHEET_MAX_WIDTH,
      cornerRadius: SHEET_CORNER_RADIUS,
      showHandle: false,
      backgroundColor: surfaceColor,
      dismissOnPanDown: !disableDrag,
      maxHeight: platformEnv.isNative ? sheetMaxHeight : undefined,
    }),
    [disableDrag, sheetMaxHeight, surfaceColor],
  );

  const handleRequestDismiss = useCallback(
    (_reason: IOverlayRequestDismissReason) => {
      onRequestClose();
    },
    [onRequestClose],
  );
  const handleClose = useCallback(
    (reason: IOverlayDismissReason) => {
      visibilityState.current = 'pending';
      // The store closed it on its own; keep the caller's state in sync.
      if (reason === 'replaced' || reason === 'page-removed') {
        onRequestClose();
      }
      if (isSheet) onAnimationComplete?.({ open: false });
      onExited?.();
    },
    [isSheet, onAnimationComplete, onExited, onRequestClose],
  );

  const handlePresented = useCallback(() => {
    if (!open) return;
    if (visibilityState.current === 'pending') {
      visibilityState.current = 'presented';
    }
    notifyVisible();
    if (isSheet) onAnimationComplete?.({ open: true });
  }, [open, isSheet, onAnimationComplete, notifyVisible]);
  const needsGestureRoot = platformEnv.isNativeAndroid && !page;
  const centerContent = platformEnv.isNative ? (
    // Yoga measures the card in AtMost mode, so `flex: 1` children
    // collapse; a ScrollView measures its content unconstrained, as
    // the Tamagui dialog did. It must not grow: React Native keeps Yoga's
    // legacy stretch, which grows it to the card's max height when the card
    // has no fixed width (the color picker's `width: 'auto'`).
    <ScrollView
      bounces={false}
      keyboardShouldPersistTaps="handled"
      flexGrow={0}
    >
      {children}
    </ScrollView>
  ) : (
    children
  );

  const surface = isSheet ? (
    <ThemeableStack
      width={sheetWidth}
      maxHeight={
        pinToWindow
          ? sheetMaxHeight + (androidWindowSheet ? safeAreaBottom : 0)
          : undefined
      }
      bg={bg ?? '$bg'}
      pb={androidWindowSheet ? safeAreaBottom : sheetBottomInset}
      borderTopLeftRadius="$6"
      borderTopRightRadius="$6"
      borderCurve="continuous"
      // Use Yoga's scroll measurement so flex children retain intrinsic height.
      overflow={platformEnv.isNative ? 'scroll' : 'hidden'}
    >
      <DialogSheetPresentationContext.Provider value={sheetLayout}>
        {needsGestureRoot ? (
          <GestureHandlerRootView style={GESTURE_ROOT_FIT_STYLE}>
            {children}
          </GestureHandlerRootView>
        ) : (
          children
        )}
      </DialogSheetPresentationContext.Provider>
    </ThemeableStack>
  ) : null;

  const sheetContent = pinToWindow ? (
    // Keep this wrapper in the native tree. The overlay uses
    // the frame of its direct child to determine keyboard avoidance.
    <View
      collapsable={false}
      pointerEvents="box-none"
      style={WINDOW_FRAME_STYLE}
    >
      {androidWindowSheet ? (
        <AndroidSheetFrame color={surfaceColor}>{surface}</AndroidSheetFrame>
      ) : (
        surface
      )}
    </View>
  ) : (
    surface
  );

  return (
    <OverlayView
      visible={open}
      level={level}
      scope={page ? 'page' : 'global'}
      hostKey={page?.hostKey}
      ownerKey={page?.ownerKey}
      presentation={isSheet ? sheetPresentation : 'center'}
      animation={sheetAnimation}
      contentSize={centerContentSize}
      sheet={isSheet && !pinToWindow ? sheet : undefined}
      backdrop={backdrop}
      dismissOnBackPress={platformEnv.isNative ? dismissOnBackPress : false}
      onRequestDismiss={handleRequestDismiss}
      onClose={handleClose}
      onPresented={handlePresented}
      testID={testID}
    >
      {isSheet ? (
        sheetContent
      ) : (
        // The card is the overlay root's direct child, centered by auto
        // margins: native reads the root's children to find the content for
        // the scale origin and the keyboard lift.
        <ThemeableStack
          // Separate auto margins: `marginVertical: 'auto'` is dropped on web.
          alignSelf="center"
          mt="auto"
          mb="auto"
          width={MAX_CONTENT_WIDTH}
          maxWidth={
            (centerContentSize?.width ?? windowWidth) - CENTER_SIDE_GUTTER * 2
          }
          maxHeight={`${DIALOG_CARD_MAX_HEIGHT_PERCENT}%`}
          bg={bg ?? '$bg'}
          borderRadius="$4"
          borderCurve="continuous"
          // The outline separates the card from the backdrop, matching the
          // former Tamagui dialog; no drop shadow.
          outlineWidth={1}
          outlineOffset={0}
          outlineColor="$neutral3"
          $theme-dark={CENTER_THEME_DARK}
          style={CENTER_CARD_STYLE}
          {...cardProps}
          {...(hostDocument ? HOSTED_CENTER_CARD_PROPS : undefined)}
        >
          {needsGestureRoot ? (
            <GestureHandlerRootView style={GESTURE_ROOT_FIT_STYLE}>
              {centerContent}
            </GestureHandlerRootView>
          ) : (
            centerContent
          )}
        </ThemeableStack>
      )}
    </OverlayView>
  );
}
