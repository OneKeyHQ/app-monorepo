/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Input } from '@onekeyhq/components/src/desktop/ui/input';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * Help or an error goes under it, aligned to its left edge, also on a centred page.
 */
const meta = { title: 'Controls/Input', component: Input } satisfies Meta<
  typeof Input
>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  args: { placeholder: 'Account name', 'aria-label': 'Account name' },
};

export const Kinds: StoryObj = {
  render: () => (
    <>
      <Input placeholder="Account name" aria-label="Account name" />
      <Input defaultValue="Savings" aria-label="Name, filled" />
      <Input
        defaultValue="Savings"
        aria-label="Name, focused"
        data-is="focus"
      />
      <Input
        defaultValue="0x71C7656EC7ab88b098defB751B7401B5f6d89"
        aria-label="Address, invalid"
        aria-invalid
      />
      <Input defaultValue="Savings" aria-label="Name, disabled" disabled />
    </>
  ),
};
