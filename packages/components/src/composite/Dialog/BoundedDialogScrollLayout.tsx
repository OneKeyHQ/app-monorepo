import type { ReactNode } from 'react';
import { useEffect } from 'react';

import { useWindowDimensions } from 'react-native';

import { useSafeAreaInsets } from '../../hooks';
import {
  restoreAndroidSoftInputMode,
  suspendAndroidSoftInputPan,
} from '../../hooks/useKeyboardController';
import { Stack } from '../../primitives';

import {
  DIALOG_CARD_MAX_HEIGHT_PERCENT,
  getBoundedDialogScrollMaxHeight,
} from './boundedDialogLayout';
import { DialogScrollView } from './DialogScrollView';
import { useDialogSheetLayout } from './hooks';

import type { IDialogProps } from './type';

/**
 * Native-only opt-in body for a Dialog that must stay below the status bar
 * and above the keyboard. Close/grabber chrome is overlaid so it stays
 * reachable while tall content scrolls manually. ScrollView is capped with
 * maxHeight (not height) so a short OAuth sheet still sizes to its content
 * inside the fitted overlay sheet.
 *
 * `keyboardPaddingBottom` must be the same value DialogFrame applies as
 * paddingBottom — subtract it exactly once. Overflowing email/OTP content
 * is reached by scrolling the scroll view; there is no auto-reveal.
 * Native centered dialogs place this offset outside the card and supply
 * centeredInset for equal clearance above and below the available viewport.
 * A caller-provided fixed height pins header/footer slots and lets only the
 * body shrink; the native overlay remains responsible for keyboard movement.
 */
export function BoundedDialogScrollLayout({
  chrome,
  closeButton,
  children,
  keyboardPaddingBottom,
  keepAndroidResizeMode = false,
  isCentered = false,
  centeredInset,
  fixedHeaderFooterHeight,
  header,
  footer,
}: {
  chrome?: ReactNode;
  closeButton?: ReactNode;
  children: ReactNode;
  keyboardPaddingBottom: number;
  keepAndroidResizeMode?: boolean;
  isCentered?: boolean;
  centeredInset?: number;
  fixedHeaderFooterHeight?: IDialogProps['fixedHeaderFooterHeight'];
  header?: ReactNode;
  footer?: ReactNode;
}) {
  const { height: windowHeight } = useWindowDimensions();
  const { top: topInset } = useSafeAreaInsets();
  const { maxHeight: sheetMaxHeight } = useDialogSheetLayout();
  useEffect(() => {
    // Keep DialogFrame's adjustResize on older Android. Switching to
    // adjustNothing would suppress the events that size the scroll view.
    if (keepAndroidResizeMode) return;
    suspendAndroidSoftInputPan();
    return () => {
      restoreAndroidSoftInputMode();
    };
  }, [keepAndroidResizeMode]);
  const scrollMaxHeight = getBoundedDialogScrollMaxHeight({
    windowHeight,
    topInset: isCentered ? (centeredInset ?? topInset) : topInset,
    keyboardPaddingBottom,
    isCentered,
  });
  const hasFixedChrome = fixedHeaderFooterHeight !== undefined;
  const fitsContent = fixedHeaderFooterHeight === 'auto';
  // The overlay can clip the sheet or card below the safe-area viewport.
  const fitMaxHeight = fitsContent
    ? Math.min(
        scrollMaxHeight,
        isCentered
          ? (windowHeight * DIALOG_CARD_MAX_HEIGHT_PERCENT) / 100
          : (sheetMaxHeight ?? scrollMaxHeight),
      )
    : undefined;
  const frameHeight =
    typeof fixedHeaderFooterHeight === 'number'
      ? Math.min(fixedHeaderFooterHeight, scrollMaxHeight)
      : undefined;
  const scrollFlex = frameHeight === undefined ? 0 : 1;

  return (
    <Stack
      testID={hasFixedChrome ? 'dialog-bounded-frame' : undefined}
      position="relative"
      height={frameHeight}
      maxHeight={fitMaxHeight}
    >
      {header ? <Stack flexShrink={0}>{header}</Stack> : null}
      <DialogScrollView
        testID="dialog-bounded-scroll"
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        bounces={false}
        flex={fitsContent ? undefined : scrollFlex}
        flexGrow={fitsContent ? 0 : undefined}
        flexShrink={fitsContent ? 1 : undefined}
        minHeight={hasFixedChrome ? 0 : undefined}
        maxHeight={hasFixedChrome ? undefined : scrollMaxHeight}
      >
        {children}
      </DialogScrollView>
      {footer ? <Stack flexShrink={0}>{footer}</Stack> : null}
      {chrome || closeButton ? (
        <Stack
          testID="dialog-bounded-chrome"
          position="absolute"
          top={0}
          left={0}
          right={0}
          bottom={0}
          zIndex={2}
          pointerEvents="box-none"
        >
          {chrome}
          {closeButton}
        </Stack>
      ) : null}
    </Stack>
  );
}
