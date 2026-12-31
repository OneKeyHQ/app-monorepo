/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Kbd, KbdGroup } from '@onekeyhq/components/src/desktop/ui/kbd';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * One key each. A shortcut is always written with it.
 */
const meta = { title: 'Controls/Keys', component: Kbd } satisfies Meta<
  typeof Kbd
>;
export default meta;

export const Kinds: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      <Kbd>Esc</Kbd>
      <KbdGroup>
        <Kbd>⌃</Kbd>
        <Kbd>⌘</Kbd>
        <Kbd>S</Kbd>
      </KbdGroup>
    </>
  ),
};
