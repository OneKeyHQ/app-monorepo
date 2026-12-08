import { useCallback, useEffect } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  HeaderIconButton,
  SearchBar,
  ShortcutKeys,
  Stack,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { isMacStyleKeyboard } from '@onekeyhq/shared/src/shortcuts/shortcutsKeys.enum';

// The header's right slot is not width-bound: anything wider than the room
// left by the navigation paints over it. So the field steps down by
// breakpoint instead of shrinking, and turns back into the icon button below
// `gtLg`, where a connected account leaves too little room for a field.
const SEARCH_ENTRY_WIDTH = 256;
const SEARCH_ENTRY_WIDE_WIDTH = 280;
const SEARCH_ENTRY_HEIGHT = 32;

const SEARCH_ENTRY_FOCUS_STYLE = {
  outlineWidth: 2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as const;

// ⌘K on macOS and Ctrl+K elsewhere, like the desktop app's menu accelerator
// (`EShortcutEvents.UniversalSearch`).
function isUniversalSearchShortcut(event: KeyboardEvent) {
  const commandKey = isMacStyleKeyboard ? event.metaKey : event.ctrlKey;
  const otherCommandKey = isMacStyleKeyboard ? event.ctrlKey : event.metaKey;
  if (!commandKey || otherCommandKey || event.altKey || event.shiftKey) {
    return false;
  }
  const key = event.key.toLowerCase();
  // Non-Latin layouts (Cyrillic, Greek…) report the K key's own letter, so
  // fall back to its position; Latin layouts such as Dvorak keep `key`.
  return key === 'k' || (event.code === 'KeyK' && !/^[a-z]$/.test(key));
}

// A non-route dialog stays on top of a pushed modal, so the search would open
// underneath it. The composed path's first node is the focused element even
// inside a shadow root, where `event.target` is only the host.
function isInsideDialog(event: KeyboardEvent) {
  const target = event.composedPath()[0] ?? event.target;
  return (
    target instanceof Element &&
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
    // Desktop gets the shortcut from its app menu instead.
    if (platformEnv.isNative || platformEnv.isDesktop || !isFocused) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        !isUniversalSearchShortcut(event) ||
        isInsideDialog(event)
      ) {
        return;
      }
      // Ctrl+K otherwise moves focus to the browser's address bar search.
      event.preventDefault();
      onTrigger();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isFocused, onTrigger]);
}

export function DappHeaderSearch({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  const { gtLg } = useMedia();
  useSearchShortcut(onPress);

  const placeholder = intl.formatMessage({
    id: ETranslations.universal_search_entry_placeholder__title,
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
      aria-keyshortcuts={isMacStyleKeyboard ? 'Meta+K' : 'Control+K'}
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
          addOns={[
            {
              label: (
                <Stack justifyContent="center">
                  <ShortcutKeys shortcutKey={EShortcutEvents.UniversalSearch} />
                </Stack>
              ),
            },
          ]}
        />
      </Stack>
    </XStack>
  );
}
