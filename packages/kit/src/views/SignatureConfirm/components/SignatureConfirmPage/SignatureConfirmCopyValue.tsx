import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps, FocusEvent, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  Tooltip,
  XStack,
  YStack,
  preloadLazyTooltip,
  useClipboard,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useIsConfirmWide } from '../ConfirmSheet/ConfirmModalSize';

import {
  getSignatureConfirmPressProps,
  useSignatureConfirmValueAlign,
} from './SignatureConfirmRow';

type IBoxProps = ComponentProps<typeof YStack>;

// What lights up reaches 4 past the words on every side; the words stay where they were.
const PRESS_BOX: IBoxProps = {
  m: -4,
  p: 4,
  borderRadius: '$1.5',
  borderCurve: 'continuous',
};
// The value's own line (28) in a 44 target.
const VALUE_HIT_SLOP = { top: 8, bottom: 8 };
// ↗ sits by the value's first line, clear of it, and its own edge lines up with the other rows' values.
const EXPLORER_GAP = 6;
const EXPLORER_EDGE = -2;
// Its 24 in a 44 target: past its line above and below, and more into the page's side than toward the value.
const EXPLORER_HIT_SLOP = { top: 10, bottom: 10, left: 4, right: 16 };
const LINE_HEIGHT = 20;

// A pointer only crossing the page opens nothing.
const HINT_DELAY_MS = 400;

function getSelectedText() {
  return platformEnv.isNative
    ? ''
    : (globalThis.getSelection()?.toString() ?? '');
}

// Pressed in place. With a mouse or the keyboard on it, it says what pressing does.
function HintedPress({
  hint,
  name,
  onPress,
  children,
  ...boxProps
}: IBoxProps & {
  hint: string;
  // What a screen reader calls it.
  name: string;
  // The keyboard's press comes with no event.
  onPress: (event?: unknown) => void;
}) {
  const [isHintOpen, setIsHintOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hideHint = useCallback(() => {
    clearTimeout(timerRef.current);
    setIsHintOpen(false);
  }, []);
  const showHint = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setIsHintOpen(true), HINT_DELAY_MS);
  }, []);
  useEffect(() => () => clearTimeout(timerRef.current), []);
  const press = useCallback(
    (event?: unknown) => {
      hideHint();
      onPress(event);
    },
    [hideHint, onPress],
  );
  return (
    <YStack
      {...PRESS_BOX}
      {...getSignatureConfirmPressProps(press)}
      aria-label={name}
      {...(platformEnv.isNative
        ? { tabIndex: 0 as const }
        : {
            onHoverIn: showHint,
            onHoverOut: hideHint,
            onFocus: (event: FocusEvent<HTMLElement>) => {
              if (event.currentTarget.matches(':focus-visible')) {
                showHint();
              }
            },
            onBlur: hideHint,
          })}
      {...boxProps}
    >
      <Tooltip
        open={isHintOpen}
        onOpenChange={(open) => {
          if (!open) {
            hideHint();
          }
        }}
        placement="top"
        renderTrigger={<YStack>{children}</YStack>}
        renderContent={hint}
      />
    </YStack>
  );
}

// Pressed in place to open the value large. On the web, the press hands over the element pressed, for what opens to stand
// by it.
function ZoomPress({
  name,
  onZoom,
  children,
  ...boxProps
}: IBoxProps & {
  // What a screen reader calls it.
  name: string;
  onZoom: (anchor: HTMLElement | null) => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const setRef = useCallback((node: unknown) => {
    ref.current = platformEnv.isNative ? null : (node as HTMLElement | null);
  }, []);
  const press = useCallback(() => onZoom(ref.current), [onZoom]);
  return (
    <YStack
      ref={setRef}
      {...PRESS_BOX}
      {...getSignatureConfirmPressProps(press)}
      aria-label={name}
      {...boxProps}
    >
      {children}
    </YStack>
  );
}

// A value that is pressed to copy it: an address, a hash, a memo. One an explorer can show ends in ↗, which opens it
// there; the two are pressed apart. What is under the value (its tags, whose account it is) is neither.
export function SignatureConfirmCopyValue({
  label,
  text,
  copyLabel,
  onOpenExplorer,
  align,
  lineHeight = LINE_HEIGHT,
  note,
  noteGap: noteGapProp,
  children,
  onZoom,
}: {
  // What the value is.
  label: string;
  text: string;
  copyLabel: string;
  onOpenExplorer?: () => void;
  align?: 'left' | 'right';
  // Of the value's first line.
  lineHeight?: number;
  note?: ReactNode;
  noteGap?: IBoxProps['gap'];
  children: ReactNode;
  // Pressed, the value opens large instead of copying (an address, where its Copy is).
  onZoom?: (anchor: HTMLElement | null) => void;
}) {
  const intl = useIntl();
  const valueAlign = useSignatureConfirmValueAlign();
  const isLeft = (align ?? valueAlign.text) === 'left';
  const isWide = useIsConfirmWide();
  // In the desktop modal a lit value reaches 4 past its words, so what is under it starts 8 down, clear of it.
  const noteGap = noteGapProp ?? (isWide ? '$2' : '$1');
  const { copyText } = useClipboard();
  const selectionRef = useRef('');
  const noteSelection = useCallback(() => {
    selectionRef.current = getSelectedText();
  }, []);
  const copy = useCallback(
    (event?: unknown) => {
      // Letting go of a part just selected with the mouse copies nothing.
      const selection = event ? getSelectedText() : '';
      if (!selection || selection === selectionRef.current) {
        copyText(text);
      }
    },
    [copyText, text],
  );
  // Loaded before it is needed, the hint doesn't put the value together again when it first shows.
  useEffect(() => {
    if (!platformEnv.isNative) {
      void preloadLazyTooltip();
    }
  }, []);
  const openLabel = intl.formatMessage({
    id: ETranslations.global_view_in_blockchain_explorer,
  });
  const value = onZoom ? (
    <ZoomPress
      name={`${label}: ${text}`}
      onZoom={onZoom}
      hitSlop={VALUE_HIT_SLOP}
      flexShrink={1}
    >
      {children}
    </ZoomPress>
  ) : (
    <HintedPress
      hint={copyLabel}
      name={`${copyLabel}: ${text}`}
      onPressIn={noteSelection}
      onPress={copy}
      hitSlop={VALUE_HIT_SLOP}
      flexShrink={1}
    >
      {children}
    </HintedPress>
  );
  const explorer = onOpenExplorer ? (
    <YStack
      height={lineHeight}
      justifyContent="center"
      flexShrink={0}
      mr={isLeft ? undefined : EXPLORER_EDGE}
    >
      <HintedPress
        hint={openLabel}
        name={`${openLabel}: ${label}`}
        onPress={onOpenExplorer}
        hitSlop={EXPLORER_HIT_SLOP}
        // It opens the browser.
        cursor="pointer"
      >
        <Icon name="OpenOutline" size="$4" color="$iconSubdued" />
      </HintedPress>
    </YStack>
  ) : null;
  if (isLeft) {
    return (
      <YStack maxWidth="100%" alignItems="flex-start" gap={noteGap}>
        <XStack maxWidth="100%" alignItems="flex-start" gap={EXPLORER_GAP}>
          {value}
          {explorer}
        </XStack>
        {note}
      </YStack>
    );
  }
  // At the row's end, what is under the value keeps its right edge, ↗ standing past both, and has the room the row gives
  // the value rather than the value's own width.
  return (
    <XStack
      alignSelf="stretch"
      maxWidth="100%"
      alignItems="flex-start"
      gap={EXPLORER_GAP}
    >
      <YStack flexGrow={1} flexShrink={1} alignItems="flex-end" gap={noteGap}>
        {value}
        {note}
      </YStack>
      {explorer}
    </XStack>
  );
}
