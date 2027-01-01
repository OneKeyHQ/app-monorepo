import type { ComponentProps, ForwardedRef } from 'react';
import {
  cloneElement,
  createContext,
  createRef,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  useNestedOverlayLevel,
  useOverlayPageScope,
} from '@onekeyfe/react-native-native-overlay';
import { NavigationRouteContext } from '@react-navigation/native';
import { FocusScope } from '@tamagui/focus-scope';
import { setStringAsync } from 'expo-clipboard';
import { isNil } from 'lodash';
import { useIntl } from 'react-intl';
import { Dimensions, Keyboard as NativeKeyboard, Platform } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors/errors/localError';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { HostDocumentProvider } from '@onekeyhq/shared/src/hostDocument';
import {
  createLazyModuleComponent,
  preloadLazyComponents,
} from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import { Toast } from '../../actions/Toast';
import { Keyboard } from '../../content/Keyboard';
import { SheetGrabber } from '../../content/SheetGrabber';
import {
  EPageType,
  EPortalContainerConstantName,
  usePageType,
} from '../../hocs';
import {
  useKeyboardEventWithoutNavigation,
  useModalNavigatorContextPortalId,
  useSafeAreaInsets,
} from '../../hooks';
import { useDeferredGuideBlocker } from '../../hooks/useDeferredGuideBlocker';
import { useKeyboardAnimation } from '../../hooks/useKeyboardAnimation';
import { useOverlayWidthClass } from '../../hooks/useOverlayWidthClass';
import { usePageContext } from '../../layouts/Page/PageContext';
import { ScrollView } from '../../layouts/ScrollView';
import { SizableText, Spinner, Stack } from '../../primitives';
import { assertOverlayProps } from '../../shared/assertOverlayProps';

import { getDialogKeyboardPaddingBottom } from './boundedDialogLayout';
import { BoundedDialogScrollLayout } from './BoundedDialogScrollLayout';
import { Content } from './Content';
import { DialogContext } from './context';
import { addDialogInstance, removeDialogInstance } from './dialogInstances';
import { DialogScrollView } from './DialogScrollView';
import { Footer, FooterAction } from './Footer';
import {
  DialogDescription,
  DialogHeader,
  DialogHeaderCloseButton,
  DialogHeaderContext,
  DialogHyperlinkTextDescription,
  DialogIcon,
  DialogRichDescription,
  DialogTitle,
  SetDialogHeader,
} from './Header';
import { HeaderDragZone } from './HeaderDragZone';
import { OverlayDialogPresentation } from './OverlayDialogPresentation';
import { renderToContainer } from './renderToContainer';

import type { IOverlayDialogCardProps } from './OverlayDialogPresentation';
import type {
  IDialogCancelProps,
  IDialogConfirmProps,
  IDialogContainerProps,
  IDialogForm,
  IDialogFormProps,
  IDialogHeaderProps,
  IDialogInstance,
  IDialogProps,
  IDialogShowProps,
} from './type';
import type { IPortalManager } from '../../hocs';
import type { UseFormReturn } from '../../hooks';
import type { IYStackProps } from '../../primitives';
import type { IColorTokens } from '../../types';
import type { IOverlayLevel } from '@onekeyfe/react-native-native-overlay';
import type { LayoutChangeEvent } from 'react-native';

type IDialogFormModule = typeof import('./DialogForm');
type IDialogFormFieldProps = ComponentProps<
  (typeof import('./DialogForm'))['DialogFormField']
>;

let loadDialogFormModulePromise: Promise<IDialogFormModule> | undefined;
function loadDialogFormModule() {
  if (!loadDialogFormModulePromise) {
    loadDialogFormModulePromise = import('./DialogForm')
      .then(async (dialogFormModule) => {
        await dialogFormModule.preloadDialogForm();
        return dialogFormModule;
      })
      .catch((error: unknown) => {
        loadDialogFormModulePromise = undefined;
        throw error;
      });
  }
  return loadDialogFormModulePromise;
}

const LazyDialogFormFieldComponent = createLazyModuleComponent<
  IDialogFormFieldProps,
  IDialogFormModule
>(loadDialogFormModule, ({ DialogFormField }) => DialogFormField);

async function loadDialogFormComponentModule() {
  const dialogFormModule = await loadDialogFormModule();
  await LazyDialogFormFieldComponent.preload();
  return dialogFormModule;
}

const LazyDialogFormComponent = createLazyModuleComponent<
  IDialogFormProps,
  IDialogFormModule
>(loadDialogFormComponentModule, ({ DialogForm }) => DialogForm);

export function preloadDialogFormComponents() {
  return preloadLazyComponents([
    LazyDialogFormComponent,
    LazyDialogFormFieldComponent,
  ]);
}

export * from './dialogInstances';
export * from './hooks';
export type {
  IDialogCancelProps,
  IDialogConfirmProps,
  IDialogContainerProps,
  IDialogInstance,
  IDialogShowProps,
} from './type';

// Still used by the Tamagui Popover sheet until Popover migrates (P5).
export const FIX_SHEET_PROPS = {
  display: 'block',
} satisfies IYStackProps;

const INITIAL_BOTTOM_INSET = initialWindowMetrics?.insets.bottom || 0;

const DEFAULT_KEYBOARD_HEIGHT = 330;
const useSafeKeyboardAnimationStyle = ({
  useInitialSafeAreaBottomInsetFallback = false,
  trackKeyboardPadding = false,
  trackKeyboardFrames = false,
}: {
  useInitialSafeAreaBottomInsetFallback?: boolean;
  trackKeyboardPadding?: boolean;
  trackKeyboardFrames?: boolean;
}) => {
  const { bottom } = useSafeAreaInsets();
  // Root-sibling portals can report zero before safe-area context propagates.
  // Opt in only for flows that must preserve the initial window inset.
  const safeAreaBottom =
    useInitialSafeAreaBottomInsetFallback && bottom === 0
      ? INITIAL_BOTTOM_INSET
      : bottom;
  const isNativeAndroid = Boolean(platformEnv.isNativeAndroid);
  const { height: keyboardHeight } = useKeyboardAnimation();
  const [trackedKeyboardHeight, setTrackedKeyboardHeight] = useState(0);
  // Keep the dialog clear of both the home indicator and the keyboard.
  // These are two independent concerns collapsed into one paddingBottom:
  //   - bottom safe-area inset: always required (static)
  //   - keyboard height: only while the keyboard is shown (dynamic)
  // Android keyboard events exclude the bottom system-bar inset, while iOS
  // keyboard events already include it. Only restore the inset on Android.
  // Read the keyboard-controller animation on every native frame. A portal-
  // mounted fit Sheet can miss or defer a one-shot keyboardWillShow layout
  // update, leaving its input behind the iOS keyboard until a later render.
  const animatedStyles = useAnimatedStyle(() => ({
    paddingBottom: getDialogKeyboardPaddingBottom({
      keyboardHeight: Math.abs(keyboardHeight.value),
      safeAreaBottom,
      isNativeAndroid,
    }),
  }));

  useKeyboardEventWithoutNavigation({
    keyboardWillShow: (e) => {
      const height =
        e.endCoordinates.height < 0
          ? DEFAULT_KEYBOARD_HEIGHT
          : e.endCoordinates.height;
      if (trackKeyboardPadding) {
        setTrackedKeyboardHeight(height);
      }
    },
    keyboardWillHide: () => {
      if (trackKeyboardPadding) {
        setTrackedKeyboardHeight(0);
      }
    },
  });
  useEffect(() => {
    if (!platformEnv.isNative || !trackKeyboardFrames) return;
    // A visible keyboard can change height without another show event. Match
    // the native overlay's viewport without adding a second movement animation.
    const subscription = NativeKeyboard.addListener(
      platformEnv.isNativeIOS
        ? 'keyboardWillChangeFrame'
        : 'keyboardDidChangeFrame',
      ({ endCoordinates }) => {
        const height =
          endCoordinates.height < 0
            ? DEFAULT_KEYBOARD_HEIGHT
            : endCoordinates.height;
        // Hide frame notifications can retain the old keyboard height while
        // moving its origin below the screen.
        setTrackedKeyboardHeight(
          Math.max(
            0,
            Math.min(
              height,
              Dimensions.get('screen').height - endCoordinates.screenY,
            ),
          ),
        );
      },
    );
    return () => subscription.remove();
  }, [trackKeyboardFrames]);
  const keyboardPaddingBottom = getDialogKeyboardPaddingBottom({
    keyboardHeight: trackKeyboardPadding ? trackedKeyboardHeight : 0,
    safeAreaBottom,
    isNativeAndroid,
  });
  // On web there is no reanimated keyboard tracking, but notched iOS
  // Safari/PWA still reports a bottom inset via env(safe-area-inset-bottom).
  // The frame must apply it as a static paddingBottom so bottom-sheet dialogs
  // clear the home indicator there too — footers only carry their design
  // padding now, and rely on the frame for the inset on every platform.
  if (!platformEnv.isNative) {
    return {
      style: safeAreaBottom ? { paddingBottom: safeAreaBottom } : undefined,
      keyboardPaddingBottom: safeAreaBottom,
      keyboardOffset: 0,
    };
  }
  return {
    style: animatedStyles,
    keyboardPaddingBottom,
    keyboardOffset: trackedKeyboardHeight > 0 ? keyboardPaddingBottom : 0,
  };
};

// Without a title the header drag zone is only the grabber strip; keep it
// tall enough to catch a finger.
const HEADER_DRAG_ZONE_MIN_HEIGHT = 24;

/**
 * Renders a responsive dialog component that adapts between a sheet (for medium and larger screens) and a modal dialog (for smaller screens or web), supporting customizable content, footer actions, and platform-specific behaviors.
 *
 * Handles dialog open/close state, confirm and cancel actions (including async handlers), backdrop and back button interactions, and tracks dialog events. Supports custom header, footer, and content rendering, as well as various configuration options for appearance and interactivity.
 *
 * @returns The rendered dialog UI as a React element.
 */
// Folding or resizing a window across the expanded width while a dialog is
// open would swap sheet and card and remount its content, dropping input and
// focus, so the presentation chosen when it opened holds until it closes.
function useValueLatchedWhileOpen<T>(open: boolean, value: T): T {
  const latchedRef = useRef(value);
  const wasOpenRef = useRef(false);
  if (open && !wasOpenRef.current) {
    latchedRef.current = value;
  }
  wasOpenRef.current = open;
  // Closing still renders the exit animation with the original presentation.
  // Refresh only when the next open cycle starts.
  return latchedRef.current;
}

function DialogFrame({
  open,
  onHeaderCloseButtonPress,
  onClose,
  renderContent,
  showFooter = true,
  footerProps,
  leadingContent,
  contentContainerProps,
  onConfirm,
  onConfirmText,
  onCancel,
  onOpen,
  onVisible,
  onOpenAutoFocus,
  onCancelText,
  tone,
  confirmButtonProps,
  cancelButtonProps,
  estimatedContentHeight,
  dismissOnOverlayPress = true,
  sheetProps,
  floatingPanelProps,
  disableDrag = false,
  sheetDragArea = 'sheet',
  disableSystemClose = false,
  showHeader = true,
  trapFocus,
  showConfirmButton = true,
  showCancelButton = true,
  testID,
  isAsync,
  nativeCentered = false,
  iosSheetWithInlineKeyboard,
  overlayLevel: overlayLevelProp,
  overlayPage,
  onExited,
  trackID,
  useInitialSafeAreaBottomInsetFallback = false,
  boundedSheetLayout = false,
  fixedHeaderFooterHeight,
  anchorSheetContentToBottom,
}: IDialogProps) {
  const intl = useIntl();
  // A dialog declared inside another overlay opens above it.
  const nestedOverlayLevel = useNestedOverlayLevel();
  const overlayLevel = overlayLevelProp ?? nestedOverlayLevel;
  const { footerRef } = useContext(DialogContext);
  const effectiveTrapFocus = trapFocus ?? !platformEnv.isNative;
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) {
        void onClose();
      }
    },
    [onClose],
  );

  useEffect(() => {
    if (trackID) {
      defaultLogger.ui.dialog.dialogOpen({
        trackId: trackID,
      });
    }
    onOpen?.();
  }, [trackID, onOpen]);

  // Android back and Escape reach the overlay first: it closes the dialog
  // unless `disableSystemClose`, and swallows the key either way.

  const handleCancelButtonPress = useCallback(async () => {
    if (trackID) {
      defaultLogger.ui.dialog.dialogCancel({
        trackId: trackID,
      });
    }
    const cancel = onCancel || footerRef.props?.onCancel;
    cancel?.(() => onClose({ flag: 'cancel' }));
    if (!onCancel?.length) {
      await onClose({ flag: 'cancel' });
    }
  }, [trackID, footerRef.props?.onCancel, onCancel, onClose]);

  const handleHeaderCloseButtonPress = useCallback(async () => {
    onHeaderCloseButtonPress?.();
    await onClose?.();
  }, [onClose, onHeaderCloseButtonPress]);

  useDeferredGuideBlocker(Boolean(open));
  const { top: safeAreaTop, bottom: safeAreaBottom } = useSafeAreaInsets();
  const isNativeCentered = nativeCentered && platformEnv.isNative;
  // Expanded windows center the dialog; narrower ones use a sheet, capped in
  // width on medium windows (see useOverlayWidthClass).
  const overlayWidthClass = useOverlayWidthClass();
  const useSheetPresentation = useValueLatchedWhileOpen(
    Boolean(open),
    overlayWidthClass !== 'expanded' && !isNativeCentered,
  );
  const centeredInset = Math.max(safeAreaTop, safeAreaBottom, 16);
  const [sheetBodyHeight, setSheetBodyHeight] = useState(0);
  const measuresSheetBody = useSheetPresentation && platformEnv.isNative;
  const handleSheetBodyLayout = useCallback((e: LayoutChangeEvent) => {
    setSheetBodyHeight(e.nativeEvent.layout.height);
  }, []);

  // Native OneKey login opt-in (OK-63232): cap + scroll inside the overlay
  // sheet.
  const isBoundedDialogLayout =
    (boundedSheetLayout || isNativeCentered) && platformEnv.isNative;
  const hasFixedHeaderFooter =
    isBoundedDialogLayout &&
    (fixedHeaderFooterHeight === 'auto' ||
      (typeof fixedHeaderFooterHeight === 'number' &&
        Number.isFinite(fixedHeaderFooterHeight) &&
        fixedHeaderFooterHeight > 0));
  // Header-only drag (OK-61140): the sheet's own frame drag is switched off,
  // so a scrollable body scrolls natively with no hand-off to the sheet, and
  // the grabber + title row (HeaderDragZone) carry a pan of their own that
  // moves the sheet body and lets go of it past its thresholds.
  const isSheetDragDisabled =
    disableDrag ||
    Boolean(sheetProps?.disableDrag) ||
    sheetProps?.dismissOnSnapToBottom === false;
  const isHeaderDragOnly =
    useSheetPresentation && sheetDragArea === 'header' && !isSheetDragDisabled;
  const headerDragY = useSharedValue(0);
  useEffect(() => {
    if (open) {
      headerDragY.value = 0;
    }
  }, [open, headerDragY]);
  const dismissFromHeaderDrag = useCallback(() => {
    handleOpenChange(false);
  }, [handleOpenChange]);
  const headerDragStyle = useAnimatedStyle(() => ({
    transform: [
      {
        // A bounded dialog may already be at the top safe-area limit.
        translateY: isBoundedDialogLayout
          ? Math.max(0, headerDragY.value)
          : headerDragY.value,
      },
    ],
  }));

  const {
    style: safeKeyboardAnimationStyle,
    keyboardPaddingBottom,
    keyboardOffset,
  } = useSafeKeyboardAnimationStyle({
    useInitialSafeAreaBottomInsetFallback,
    trackKeyboardPadding: isBoundedDialogLayout,
    trackKeyboardFrames: hasFixedHeaderFooter,
  });
  // The Tamagui floating panel's styling now lands on the centered card;
  // stacking and focus props are the overlay's business.
  const { cardProps, panelOpenAutoFocus } = useMemo(() => {
    const {
      zIndex: _zIndex,
      onOpenAutoFocus: openFocus,
      onCloseAutoFocus: _closeFocus,
      trapFocus: _trapFocus,
      ...rest
    } = (floatingPanelProps ?? {}) as NonNullable<
      IDialogProps['floatingPanelProps']
    > & { trapFocus?: boolean };
    return {
      cardProps: (isNativeCentered
        ? { maxWidth: '90%', ...rest }
        : rest) as IOverlayDialogCardProps,
      panelOpenAutoFocus: openFocus,
    };
  }, [floatingPanelProps, isNativeCentered]);
  const openAutoFocus = onOpenAutoFocus ?? panelOpenAutoFocus;
  const dialogHeader = showHeader ? (
    <DialogHeader
      trackID={trackID}
      onClose={handleHeaderCloseButtonPress}
      hideCloseButton={isBoundedDialogLayout}
    />
  ) : null;
  const boundedCloseButton = useMemo(
    () =>
      isBoundedDialogLayout && showHeader ? (
        <DialogHeaderCloseButton
          testID="dialog-bounded-close"
          trackID={trackID}
          onClose={handleHeaderCloseButtonPress}
        />
      ) : null,
    [handleHeaderCloseButtonPress, isBoundedDialogLayout, showHeader, trackID],
  );
  const boundedHeaderDragChrome = useMemo(
    () =>
      isBoundedDialogLayout && isHeaderDragOnly ? (
        <HeaderDragZone
          dragY={headerDragY}
          onDismiss={dismissFromHeaderDrag}
          minHeight={HEADER_DRAG_ZONE_MIN_HEIGHT}
        >
          <SheetGrabber />
        </HeaderDragZone>
      ) : undefined,
    [
      dismissFromHeaderDrag,
      headerDragY,
      isBoundedDialogLayout,
      isHeaderDragOnly,
    ],
  );
  const dialogContent = (
    <Content
      testID={testID}
      isAsync={isAsync}
      estimatedContentHeight={estimatedContentHeight}
      nativeSheetPresentation
      {...(contentContainerProps as any)}
    >
      {renderContent}
    </Content>
  );
  const dialogFooter = (
    <Footer
      trackID={trackID}
      tone={tone}
      showFooter={showFooter}
      footerProps={footerProps}
      leadingContent={leadingContent}
      showCancelButton={showCancelButton}
      showConfirmButton={showConfirmButton}
      cancelButtonProps={cancelButtonProps}
      onConfirm={onConfirm}
      onCancel={handleCancelButtonPress}
      onConfirmText={
        onConfirmText ||
        intl.formatMessage({
          id: ETranslations.global_confirm,
        })
      }
      confirmButtonProps={confirmButtonProps}
      onCancelText={
        onCancelText ||
        intl.formatMessage({
          id: ETranslations.global_cancel,
        })
      }
    />
  );
  const dialogMain = (
    <>
      {dialogContent}
      {dialogFooter}
    </>
  );
  const fixedDialogHeader = isHeaderDragOnly ? (
    <HeaderDragZone
      dragY={headerDragY}
      onDismiss={dismissFromHeaderDrag}
      minHeight={showHeader ? undefined : HEADER_DRAG_ZONE_MIN_HEIGHT}
    >
      <SheetGrabber />
      {dialogHeader}
    </HeaderDragZone>
  ) : (
    dialogHeader
  );
  const renderDialogContent = (
    // Native overlays keep sheets clear of the home indicator / navigation
    // bar and lift them above the keyboard; web still needs the static
    // safe-area padding.
    <Animated.View
      style={platformEnv.isNative ? undefined : safeKeyboardAnimationStyle}
    >
      {isBoundedDialogLayout ? (
        <BoundedDialogScrollLayout
          keepAndroidResizeMode={
            anchorSheetContentToBottom &&
            platformEnv.isNativeAndroid &&
            Number(Platform.Version) < 30
          }
          keyboardPaddingBottom={
            isNativeCentered ? keyboardOffset : keyboardPaddingBottom
          }
          isCentered={!useSheetPresentation}
          centeredInset={isNativeCentered ? centeredInset : undefined}
          chrome={hasFixedHeaderFooter ? undefined : boundedHeaderDragChrome}
          closeButton={boundedCloseButton}
          fixedHeaderFooterHeight={
            hasFixedHeaderFooter ? fixedHeaderFooterHeight : undefined
          }
          header={hasFixedHeaderFooter ? fixedDialogHeader : undefined}
          footer={hasFixedHeaderFooter ? dialogFooter : undefined}
        >
          {hasFixedHeaderFooter ? (
            dialogContent
          ) : (
            <>
              {dialogHeader}
              {dialogMain}
            </>
          )}
        </BoundedDialogScrollLayout>
      ) : (
        <>
          {isHeaderDragOnly ? (
            <HeaderDragZone
              dragY={headerDragY}
              onDismiss={dismissFromHeaderDrag}
              minHeight={showHeader ? undefined : HEADER_DRAG_ZONE_MIN_HEIGHT}
            >
              <SheetGrabber />
              {dialogHeader}
            </HeaderDragZone>
          ) : (
            dialogHeader
          )}
          {dialogMain}
        </>
      )}
    </Animated.View>
  );

  // The overlay paints the sheet surface (and the safe-area tail below the
  // sheet content) with the content container's background, so keep the raw
  // value — a theme token or a literal color such as a branded panel.
  const contentContainerBg =
    typeof contentContainerProps?.bg === 'string'
      ? contentContainerProps.bg
      : undefined;
  // Keep the content in the same child slot when the grabber disappears.
  // Moving it from [grabber, content] to [content] remounts forms and loses
  // drafts before submission (OK-50653).
  const dialogContentStack = (
    <Stack
      bg={isHeaderDragOnly ? (contentContainerBg ?? '$bg') : undefined}
      borderTopLeftRadius={isHeaderDragOnly ? '$6' : undefined}
      borderTopRightRadius={isHeaderDragOnly ? '$6' : undefined}
      borderCurve={isHeaderDragOnly ? 'continuous' : undefined}
      onLayout={measuresSheetBody ? handleSheetBodyLayout : undefined}
    >
      {useSheetPresentation && !disableDrag && !isHeaderDragOnly ? (
        <SheetGrabber />
      ) : null}
      {renderDialogContent}
    </Stack>
  );
  const dialogBody = (
    <FocusScope
      enabled={open}
      trapped={open ? effectiveTrapFocus : undefined}
      onMountAutoFocus={openAutoFocus}
      loop
    >
      {/* This wrapper depends on the drag configuration, not the breakpoint.
          FocusScope needs a host element in both presentations. */}
      {sheetDragArea === 'header' && !disableDrag ? (
        <Animated.View style={isHeaderDragOnly ? headerDragStyle : undefined}>
          {dialogContentStack}
        </Animated.View>
      ) : (
        dialogContentStack
      )}
    </FocusScope>
  );

  return (
    <OverlayDialogPresentation
      open={Boolean(open)}
      level={overlayLevel}
      isSheet={useSheetPresentation}
      iosSheetWithInlineKeyboard={iosSheetWithInlineKeyboard}
      sheetBodyHeight={measuresSheetBody ? sheetBodyHeight : 0}
      anchorSheetContentToBottom={anchorSheetContentToBottom}
      bg={contentContainerBg}
      dismissOnOverlayPress={dismissOnOverlayPress}
      dismissOnBackPress={!disableSystemClose}
      disableDrag={isSheetDragDisabled || isHeaderDragOnly}
      onRequestClose={dismissFromHeaderDrag}
      onExited={onExited}
      onVisible={onVisible}
      onAnimationComplete={sheetProps?.onAnimationComplete}
      page={overlayPage}
      cardProps={cardProps}
      testID={testID}
    >
      {dialogBody}
    </OverlayDialogPresentation>
  );
}

type ICustomDialogMount = Pick<
  IDialogContainerProps,
  | 'overlayLevel'
  | 'overlayPage'
  | 'onExited'
  | 'onClose'
  | 'onBeforeClose'
  | 'isExist'
> & {
  sourceBeforeClose?: IDialogContainerProps['onBeforeClose'];
};

const CustomDialogMountContext = createContext<ICustomDialogMount | undefined>(
  undefined,
);

function BaseDialogContainer(
  {
    onOpen,
    onClose,
    onBeforeClose,
    renderContent,
    title,
    tone,
    description,
    icon,
    renderIcon,
    showExitButton,
    open,
    isExist,
    onOpenChange,
    onCloseRequested,
    ...props
  }: IDialogContainerProps,
  ref: ForwardedRef<IDialogInstance>,
) {
  const customMount = useContext(CustomDialogMountContext);
  const ownOnExited = props.onExited;
  const effectiveOnBeforeClose =
    customMount && onBeforeClose === customMount.sourceBeforeClose
      ? customMount.onBeforeClose
      : (onBeforeClose ?? customMount?.onBeforeClose);
  const effectiveIsExist = isExist ?? customMount?.isExist;
  const forwardOnClose = useCallback(
    async (extra?: { flag?: string }) => {
      if (customMount && onClose && onClose !== customMount.onClose) {
        const mountClose = customMount.onClose(extra);
        try {
          await onClose(extra);
        } finally {
          await mountClose;
        }
      } else {
        await (onClose ?? customMount?.onClose)?.(extra);
      }
    },
    [customMount, onClose],
  );
  const forwardOnExited = useCallback(() => {
    if (customMount && ownOnExited !== customMount.onExited) {
      try {
        ownOnExited?.();
      } finally {
        customMount.onExited?.();
      }
    } else {
      ownOnExited?.();
    }
  }, [customMount, ownOnExited]);
  const presentationProps = customMount
    ? {
        ...props,
        overlayLevel: customMount.overlayLevel,
        overlayPage: customMount.overlayPage,
        onExited: forwardOnExited,
      }
    : props;
  assertOverlayProps('Dialog', presentationProps);
  const [isOpenState, changeIsOpenState] = useState(true);
  const isControlled = !isNil(open);
  const isOpen = isControlled ? open : isOpenState;
  const changeIsOpen = useCallback(
    (value: boolean) => {
      if (isControlled) {
        onOpenChange?.(value);
      }
      changeIsOpenState(value);
    },
    [isControlled, onOpenChange],
  );
  const formRef = useRef<UseFormReturn<any, any, any> | undefined>(undefined);
  const pendingCloseRef = useRef<Promise<void> | undefined>(undefined);
  const handleClose = useCallback(
    (extra?: { flag?: string }) => {
      if (pendingCloseRef.current) {
        return pendingCloseRef.current;
      }
      const close = async () => {
        if (effectiveOnBeforeClose && !(await effectiveOnBeforeClose(extra))) {
          return;
        }
        if (
          props.trackID &&
          extra?.flag !== 'confirm' &&
          extra?.flag !== 'cancel'
        ) {
          defaultLogger.ui.dialog.dialogClose({ trackId: props.trackID });
        }
        onCloseRequested?.();
        changeIsOpen(false);
        // iOS tears down this entry's input without blurring another window.
        if (!platformEnv.isNativeIOS) {
          void Keyboard.dismissWithDelay(50);
        }
        await forwardOnClose(extra);
      };
      pendingCloseRef.current = close().finally(() => {
        pendingCloseRef.current = undefined;
      });
      return pendingCloseRef.current;
    },
    [
      changeIsOpen,
      forwardOnClose,
      props.trackID,
      effectiveOnBeforeClose,
      onCloseRequested,
    ],
  );

  const handleIsExist = useCallback(
    () => (effectiveIsExist ? effectiveIsExist() : false),
    [effectiveIsExist],
  );

  // `Dialog.Form` registers itself onto `formRef` from a lazily loaded module,
  // so it lands after the rest of the dialog has mounted and lands again on
  // every remount. Consumers that hold on to the instance (the footer's
  // `disabledOn` subscription) need to be told, not to re-read a ref they have
  // no reason to look at again. (OK-62416)
  const formListenersRef = useRef(new Set<() => void>());
  const registerForm = useCallback((form: IDialogForm | undefined) => {
    formRef.current = form;
    for (const listener of formListenersRef.current) {
      listener();
    }
  }, []);
  const subscribeFormChange = useCallback((listener: () => void) => {
    const listeners = formListenersRef.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const contextValue = useMemo(
    () => ({
      dialogInstance: {
        close: handleClose,
        ref: formRef,
        isExist: handleIsExist,
        registerForm,
        subscribeFormChange,
      },
      footerRef: {
        notifyUpdate: undefined,
        props: undefined,
      },
    }),
    [handleClose, handleIsExist, registerForm, subscribeFormChange],
  );

  const handleOpen = useCallback(() => {
    changeIsOpen(true);
    onOpen?.();
  }, [changeIsOpen, onOpen]);

  const handleImperativeClose = useCallback(
    (extra?: { flag?: string }) => handleClose(extra),
    [handleClose],
  );

  useImperativeHandle(
    ref,
    () => ({
      close: handleImperativeClose,
      getForm: () => formRef.current,
      isExist: handleIsExist,
    }),
    [handleImperativeClose, handleIsExist],
  );
  const [headerProps, setHeaderProps] = useState<IDialogHeaderProps>({
    title,
    tone,
    description,
    icon,
    renderIcon,
    showExitButton,
  });

  // If the header properties change, update the headerContext content.
  useLayoutEffect(() => {
    setHeaderProps((prev) => ({
      ...prev,
      title,
      tone,
      description,
      icon,
      renderIcon,
      showExitButton,
    }));
  }, [description, icon, renderIcon, showExitButton, title, tone]);
  const headerContextValue = useMemo(
    () => ({ headerProps, setHeaderProps }),
    [headerProps],
  );
  return (
    <CustomDialogMountContext.Provider value={undefined}>
      <DialogContext.Provider value={contextValue}>
        <DialogHeaderContext.Provider value={headerContextValue}>
          <DialogFrame
            contextValue={contextValue}
            open={isOpen}
            onOpen={handleOpen}
            renderContent={renderContent}
            onClose={handleClose}
            title={title}
            {...presentationProps}
          />
        </DialogHeaderContext.Provider>
      </DialogContext.Provider>
    </CustomDialogMountContext.Provider>
  );
}

export const DialogContainer = forwardRef<
  IDialogInstance,
  IDialogContainerProps
>(BaseDialogContainer);

// Longest overlay exit (spring settle) plus slack; only a safety net.
const DIALOG_EXIT_FALLBACK_MS = 1500;

// The container a dialog was opened into tells where it belongs: the lock
// screen's dialogs sit with the lock screen, password prompts at `secure`.
function overlayLevelForContainer(
  container: EPortalContainerConstantName | undefined,
): IOverlayLevel {
  switch (container) {
    case EPortalContainerConstantName.APP_STATE_LOCK_CONTAINER_OVERLAY:
      return 'lock';
    case EPortalContainerConstantName.PASSWORD_VERIFY_CONTAINER_PORTAL:
      return 'secure';
    default:
      return 'modal';
  }
}

type IDialogShowFunctionProps = IDialogShowProps & {
  dialogContainer?: (o: {
    ref: React.RefObject<IDialogInstance | null>;
  }) => JSX.Element;
};
function dialogShow({
  onClose,
  onCloseStart,
  dialogContainer,
  portalContainer,
  hostDocument,
  ...props
}: IDialogShowFunctionProps): IDialogInstance {
  assertOverlayProps('Dialog.show', props);
  void Keyboard.dismissWithDelay(50);
  let instanceRef: React.RefObject<IDialogInstance | null> | undefined =
    createRef();

  let portalRef:
    | {
        current: IPortalManager;
      }
    | undefined;

  let dialogInstance: IDialogInstance | undefined;
  let closeStarted = false;
  let finalized = false;
  let pendingBeforeMountClose: Promise<void> | undefined;
  let pendingBeforeMountGuard: Promise<boolean> | undefined;
  const sourceBeforeClose = props.onBeforeClose;
  // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop -- one stable guard per imperative dialog mount
  const sharedBeforeClose = sourceBeforeClose
    ? (extra?: { flag?: string }) =>
        pendingBeforeMountGuard ?? sourceBeforeClose(extra)
    : undefined;

  const overlayPage =
    portalContainer ===
      EPortalContainerConstantName.APP_STATE_LOCK_CONTAINER_OVERLAY ||
    portalContainer ===
      EPortalContainerConstantName.PASSWORD_VERIFY_CONTAINER_PORTAL
      ? undefined
      : props.overlayPage;

  // The window it shows in can close under it.
  const hostWindow = hostDocument?.defaultView;
  const closeWithHostWindow = () => void dialogInstance?.close();
  hostWindow?.addEventListener('pagehide', closeWithHostWindow, { once: true });

  const finalize = (extra?: { flag?: string }) => {
    if (finalized) {
      return;
    }
    finalized = true;
    hostWindow?.removeEventListener('pagehide', closeWithHostWindow);
    instanceRef = undefined;
    portalRef?.current.destroy();
    portalRef = undefined;
    if (dialogInstance) {
      removeDialogInstance(dialogInstance);
      dialogInstance = undefined;
    }
    if (!platformEnv.isNativeIOS) {
      void Keyboard.dismissWithDelay(50);
    }
    void onClose?.(extra);
  };

  // The overlay reports the end of its exit animation; the portal is
  // unmounted then instead of after a fixed delay. The fallback covers a
  // dialog closed before it ever presented.
  let exited = false;
  let exitWaiters: Array<() => void> = [];
  // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
  const handleExited = () => {
    exited = true;
    exitWaiters.forEach((resolve) => resolve());
    exitWaiters = [];
    if (!closeStarted) {
      finalize();
    }
  };
  const waitForExit = () =>
    exited
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          exitWaiters.push(resolve);
          setTimeout(resolve, DIALOG_EXIT_FALLBACK_MS);
        });

  const buildForwardOnClose = () => async (extra?: { flag?: string }) => {
    if (finalized) {
      return;
    }
    if (!closeStarted) {
      closeStarted = true;
      onCloseStart?.();
    }
    await waitForExit();
    finalize(extra);
  };
  const overlayLevel =
    props.overlayLevel ?? overlayLevelForContainer(portalContainer);
  // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
  const isExist = () => !!instanceRef?.current;
  const element = (() => {
    if (dialogContainer) {
      const e = dialogContainer({ ref: instanceRef });
      const newOnClose = buildForwardOnClose();
      // oxlint-disable-next-line react-perf/jsx-no-new-object-as-prop -- this imperative call creates one stable mount value
      const mount = {
        overlayLevel,
        overlayPage,
        onExited: handleExited,
        onClose: newOnClose,
        onBeforeClose: sharedBeforeClose,
        sourceBeforeClose,
        isExist,
      };
      const customDialog =
        e.type === DialogContainer
          ? cloneElement(e, {
              ...props,
              ...e.props,
              overlayLevel,
              overlayPage,
              onExited: e.props.onExited ?? handleExited,
              onClose: e.props.onClose ?? newOnClose,
              onBeforeClose: e.props.onBeforeClose ?? sharedBeforeClose,
              isExist,
            })
          : e;
      return (
        // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the imperative mount value is stable for this dialog lifetime
        <CustomDialogMountContext.Provider value={mount}>
          {customDialog}
        </CustomDialogMountContext.Provider>
      );
    }
    return (
      <DialogContainer
        ref={instanceRef}
        {...props}
        overlayLevel={overlayLevel}
        overlayPage={overlayPage}
        onExited={handleExited}
        onClose={buildForwardOnClose()}
        onBeforeClose={sharedBeforeClose}
        isExist={isExist}
      />
    );
  })();

  portalRef = {
    current: renderToContainer(
      portalContainer ??
        EPortalContainerConstantName.FULL_WINDOW_OVERLAY_PORTAL,
      hostDocument ? (
        <HostDocumentProvider value={hostDocument}>
          {element}
        </HostDocumentProvider>
      ) : (
        element
      ),
      overlayPage,
      () => {
        if (
          portalContainer ===
            EPortalContainerConstantName.APP_STATE_LOCK_CONTAINER_OVERLAY ||
          !instanceRef?.current
        ) {
          finalize();
        }
      },
    ),
  };
  const close = (extra?: { flag?: string }) => {
    if (pendingBeforeMountClose) {
      return pendingBeforeMountClose;
    }
    if (finalized) {
      return Promise.resolve();
    }
    if (!instanceRef?.current) {
      const closeBeforeMount = async () => {
        if (sharedBeforeClose) {
          pendingBeforeMountGuard = Promise.resolve(sharedBeforeClose(extra));
          if (!(await pendingBeforeMountGuard)) {
            return;
          }
        }
        if (finalized) {
          return;
        }
        if (instanceRef?.current) {
          await instanceRef.current.close(extra);
          return;
        }
        closeStarted = true;
        onCloseStart?.();
        finalize(extra);
      };
      pendingBeforeMountClose = closeBeforeMount().finally(() => {
        pendingBeforeMountGuard = undefined;
        pendingBeforeMountClose = undefined;
      });
      return pendingBeforeMountClose;
    }
    return instanceRef?.current?.close(extra);
  };
  dialogInstance = {
    close,
    getForm: () => instanceRef?.current?.getForm(),
    isExist,
  };
  addDialogInstance(dialogInstance);
  return dialogInstance;
}

const dialogConfirm = (props: IDialogConfirmProps) =>
  dialogShow({
    ...props,
    showFooter: true,
    showConfirmButton: true,
    showCancelButton: false,
  });

const dialogCancel = (props: IDialogCancelProps) =>
  dialogShow({
    ...props,
    showFooter: true,
    showConfirmButton: false,
    showCancelButton: true,
  });

const dialogDebugMessage = (
  props: IDialogShowProps & { debugMessage: any },
) => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const dataContent = (() => {
    if (props.debugMessage instanceof Error) {
      return stringUtils.stableStringify(
        errorUtils.toPlainErrorObject(props.debugMessage),
        null,
        4,
      );
    }
    return stringUtils.stableStringify(props.debugMessage, null, 4);
  })();
  // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
  const copyContent = async () => {
    await setStringAsync(dataContent);
    console.log('dialogDebugMessage: object >>> ', props.debugMessage);
    console.log('dialogDebugMessage: ', dataContent);
    Toast.success({
      title: 'Copied',
    });
  };
  return dialogShow({
    title: 'DebugMessage',
    showFooter: true,
    showConfirmButton: true,
    showCancelButton: true,
    onConfirmText: 'Copy',
    dismissOnOverlayPress: false,
    onConfirm: async ({ preventClose }) => {
      preventClose();
      await copyContent();
    },
    renderContent: (
      <ScrollView maxHeight="$48" nestedScrollEnabled>
        <SizableText size="$bodySm" onPress={copyContent}>
          {dataContent}
        </SizableText>
      </ScrollView>
    ),
    ...props,
  });
};

export function DialogLoadingView({
  children,
  bg,
}: {
  children?: any;
  bg?: IColorTokens;
}) {
  return (
    <Stack
      borderRadius="$3"
      p="$5"
      bg={bg ?? '$bgSubdued'}
      borderCurve="continuous"
    >
      <Spinner size="large" />
      {children}
    </Stack>
  );
}

export type IDialogLoadingProps = {
  title?: string;
  description?: string;
  showExitButton?: boolean;
  disableSystemClose?: boolean;
  overlayPage?: IDialogShowProps['overlayPage'];
};
function dialogLoading(props: IDialogLoadingProps) {
  return dialogShow({
    showExitButton: false,
    ...props,
    dismissOnOverlayPress: false,
    // disableSwipeGesture: true,
    disableDrag: true,
    showFooter: false,
    showConfirmButton: false,
    showCancelButton: false,
    renderContent: <DialogLoadingView />,
  });
}

export const Dialog = {
  Header: SetDialogHeader,
  ScrollView: DialogScrollView,
  Title: DialogTitle,
  Description: DialogDescription,
  RichDescription: DialogRichDescription,
  HyperlinkTextDescription: DialogHyperlinkTextDescription,
  Icon: DialogIcon,
  Footer: FooterAction,
  Form: LazyDialogFormComponent,
  FormField: LazyDialogFormFieldComponent,
  preloadForm: preloadDialogFormComponents,
  Loading: DialogLoadingView,
  show: dialogShow,
  confirm: dialogConfirm,
  cancel: dialogCancel,
  loading: dialogLoading,
  debugMessage: dialogDebugMessage,
};

export enum EInPageDialogType {
  inTabPages = 'inTabPages',
  inModalPage = 'inModalPage',
  inOnboardingPage = 'inOnboardingPage',
  inFullScreenPushPage = 'inFullScreenPushPage',
}
export const useInPageDialog = (dialogType?: EInPageDialogType) => {
  const navigatorPortalId = useModalNavigatorContextPortalId();
  const { pagePortalId } = usePageContext();
  const pageType = usePageType();
  const route = useContext(NavigationRouteContext);
  const type = useMemo(() => {
    if (dialogType) {
      return dialogType;
    }
    if (pageType === EPageType.modal || pageType === EPageType.webView) {
      return EInPageDialogType.inModalPage;
    }
    if (pageType === EPageType.fullScreenPush) {
      return EInPageDialogType.inFullScreenPushPage;
    }
    if (pageType === EPageType.onboarding) {
      return EInPageDialogType.inOnboardingPage;
    }
    return EInPageDialogType.inTabPages;
  }, [dialogType, pageType]);
  const portalId = useMemo(() => {
    if (type === EInPageDialogType.inTabPages) {
      return EPortalContainerConstantName.IN_PAGE_TAB_CONTAINER;
    }
    return platformEnv.isNative
      ? (pagePortalId as EPortalContainerConstantName)
      : navigatorPortalId;
  }, [navigatorPortalId, pagePortalId, type]);

  // The page's overlay host and owner: the dialog renders as a page overlay
  // (hidden while the page is covered) wherever its portal lives.
  const { hostKey, ownerKey: scopedOwnerKey } = useOverlayPageScope();
  const ownerKey = scopedOwnerKey ?? route?.key;
  const basicDialogProps = useMemo(
    () => ({
      testID: portalId,
      overlayPage: hostKey && ownerKey ? { hostKey, ownerKey } : undefined,
    }),
    [hostKey, ownerKey, portalId],
  );
  const requirePage = useCallback(() => {
    if (!basicDialogProps.overlayPage) {
      throw new OneKeyLocalError(
        'Page dialog requires a source host and owner',
      );
    }
    return basicDialogProps.overlayPage;
  }, [basicDialogProps.overlayPage]);
  return useMemo(
    () => ({
      show: (props: IDialogShowFunctionProps) => {
        return dialogShow({
          ...basicDialogProps,
          ...props,
          overlayPage: requirePage(),
        });
      },
      confirm: (props: IDialogConfirmProps) => {
        return dialogConfirm({
          ...basicDialogProps,
          ...props,
          overlayPage: requirePage(),
        });
      },
      cancel: (props: IDialogCancelProps) => {
        return dialogConfirm({
          ...basicDialogProps,
          ...props,
          overlayPage: requirePage(),
        });
      },
      loading: (props: IDialogLoadingProps) => {
        return dialogLoading({
          ...basicDialogProps,
          ...props,
          overlayPage: requirePage(),
        });
      },
    }),
    [basicDialogProps, requirePage],
  );
};

export const useInTabDialog = () =>
  useInPageDialog(EInPageDialogType.inTabPages);
export const useInModalDialog = () =>
  useInPageDialog(EInPageDialogType.inModalPage);
