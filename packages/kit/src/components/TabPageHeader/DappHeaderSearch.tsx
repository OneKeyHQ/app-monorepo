import { useCallback, useEffect } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  HeaderIconButton,
  SearchBar,
  SizableText,
  Stack,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// The header's right slot is not width-bound: anything wider than the room
// left by the navigation paints over it. So the field steps down by
// breakpoint instead of shrinking, and turns back into the icon button below
// `gtLg`, where a connected account leaves too little room for a field.
const SEARCH_ENTRY_WIDTH = 240;
const SEARCH_ENTRY_WIDE_WIDTH = 280;
const SEARCH_ENTRY_HEIGHT = 32;
const SEARCH_SHORTCUT_KEY = '/';

const SEARCH_ENTRY_FOCUS_STYLE = {
  outlineWidth: 2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as const;

// `/` belongs to whatever field, editor or dialog has focus. The composed
// path's first node is the focused element even inside a shadow root, where
// `event.target` is only the host.
function shouldIgnoreShortcutEvent(event: KeyboardEvent) {
  const target = event.composedPath()[0] ?? event.target;
  if (!(target instanceof Element)) {
    return false;
  }
  return (
    (target instanceof HTMLElement && target.isContentEditable) ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    !!target.closest(
      'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]',
    )
  );
}

function useSearchShortcut(onTrigger: () => void) {
  // Every tab keeps its own header mounted; only the visible one listens, and
  // none while a modal route (the search itself included) covers the tab.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (platformEnv.isNative || !isFocused) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== SEARCH_SHORTCUT_KEY ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        shouldIgnoreShortcutEvent(event)
      ) {
        return;
      }
      // Keep the `/` out of the search field the modal focuses next.
      event.preventDefault();
      onTrigger();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isFocused, onTrigger]);
}

function SearchShortcutKey() {
  return (
    <Stack
      alignItems="center"
      justifyContent="center"
      minWidth="$5"
      height="$5"
      px="$1"
      borderRadius="$1"
      borderWidth="$px"
      borderColor="$borderSubdued"
      borderCurve="continuous"
    >
      <SizableText size="$bodySmMedium" color="$textSubdued">
        {SEARCH_SHORTCUT_KEY}
      </SizableText>
    </Stack>
  );
}

export function DappHeaderSearch({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  const { gtLg } = useMedia();
  useSearchShortcut(onPress);

  const placeholder = intl.formatMessage({
    id: ETranslations.market_search_token_stock_address,
  });

  const handleKeyDown = useCallback(
    (event: { key: string; preventDefault: () => void }) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onPress();
      }
    },
    [onPress],
  );

  if (!gtLg) {
    return (
      <HeaderIconButton
        size="medium"
        icon="SearchOutline"
        title={intl.formatMessage({
          id: ETranslations.global_search_everything,
        })}
        onPress={onPress}
        testID="header-right-search"
      />
    );
  }

  // The field only opens the search modal, so this wrapper is the button: it
  // takes focus, hover and press, and opens on Enter or Space. The search bar
  // inside is just its look: read-only, out of the tab order and hidden from
  // assistive tech, so no textbox sits inside the button.
  return (
    <XStack
      testID="header-right-search"
      role="button"
      focusable
      tabIndex={0}
      aria-label={placeholder}
      width={SEARCH_ENTRY_WIDTH}
      $gtXl={{ width: SEARCH_ENTRY_WIDE_WIDTH }}
      borderRadius="$full"
      borderCurve="continuous"
      bg="$bgStrong"
      hoverStyle={{ bg: '$bgStrongHover' }}
      pressStyle={{ bg: '$bgStrongActive' }}
      cursor="pointer"
      focusVisibleStyle={SEARCH_ENTRY_FOCUS_STYLE}
      onPress={onPress}
      onKeyDown={handleKeyDown}
    >
      <Stack flex={1} minWidth={0} pointerEvents="none" aria-hidden>
        <SearchBar
          size="small"
          containerProps={{
            h: SEARCH_ENTRY_HEIGHT,
            alignItems: 'center',
            bg: '$transparent',
          }}
          placeholder={placeholder}
          editable={false}
          focusable={false}
          tabIndex={-1}
          // Longer translations end in an ellipsis instead of a cut word.
          textOverflow="ellipsis"
          addOns={[{ label: <SearchShortcutKey /> }]}
        />
      </Stack>
    </XStack>
  );
}
