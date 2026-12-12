import { XStack } from '../../primitives';

import {
  ShortcutKey as SharedShortcutKey,
  ShortcutContent,
} from './ShortcutKeys';

import type { IShortcutKeyProps, IShortcutProps } from './type';

function ShortcutKey(props: IShortcutKeyProps) {
  return <SharedShortcutKey userSelect="none" {...props} />;
}

export function Shortcut(props: IShortcutProps) {
  const { children, shortcutKey, ...rest } = props;

  return (
    <XStack gap="$1" {...rest}>
      {shortcutKey ? (
        <ShortcutContent shortcutKey={shortcutKey} userSelect="none" />
      ) : (
        children
      )}
    </XStack>
  );
}

Shortcut.Key = ShortcutKey;

export { ShortcutKeys } from './ShortcutKeys';
export * from './type';
