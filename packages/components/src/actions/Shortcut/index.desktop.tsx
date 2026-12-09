import { XStack } from '../../primitives';

import { ShortcutContent, ShortcutKey } from './ShortcutKeys';

import type { IShortcutProps } from './type';

export function Shortcut(props: IShortcutProps) {
  const { children, shortcutKey, ...rest } = props;

  return (
    <XStack gap="$1" {...rest}>
      {shortcutKey ? <ShortcutContent shortcutKey={shortcutKey} /> : children}
    </XStack>
  );
}

Shortcut.Key = ShortcutKey;

export { ShortcutKeys } from './ShortcutKeys';
export * from './type';
