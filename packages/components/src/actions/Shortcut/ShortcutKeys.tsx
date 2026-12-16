import { useMemo } from 'react';

import { shortcutsMap } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { SizableText, Stack, XStack } from '../../primitives';

import type {
  IShortcutContentProps,
  IShortcutKeyProps,
  IShortcutProps,
} from './type';

export function ShortcutKey(props: IShortcutKeyProps) {
  const { children, ...rest } = props;

  return (
    <Stack
      justifyContent="center"
      px="$0.5"
      borderRadius="$1"
      minWidth="$4"
      bg="$bgStrong"
      borderCurve="continuous"
    >
      <SizableText
        size="$headingXs"
        color="$textPlaceholder"
        textAlign="center"
        {...rest}
      >
        {children}
      </SizableText>
    </Stack>
  );
}

export function ShortcutContent({
  shortcutKey,
  userSelect,
}: IShortcutContentProps & Pick<IShortcutKeyProps, 'userSelect'>) {
  return useMemo(() => {
    const keys = shortcutsMap[shortcutKey].keys;
    return keys.map((key) => (
      <ShortcutKey key={key} userSelect={userSelect}>
        {key}
      </ShortcutKey>
    ));
  }, [shortcutKey, userSelect]);
}

/**
 * The key caps of a shortcut on every platform. `Shortcut` itself only draws
 * on desktop, where the app menu handles the keys; a screen that handles a
 * shortcut on its own elsewhere (the web header's search) shows it with this.
 */
export function ShortcutKeys(
  props: Omit<IShortcutProps, 'shortcutKey'> & IShortcutContentProps,
) {
  const { shortcutKey, ...rest } = props;

  return (
    <XStack gap="$1" {...rest}>
      <ShortcutContent shortcutKey={shortcutKey} />
    </XStack>
  );
}
