/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Separator } from '@onekeyhq/components/src/desktop/ui/separator';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = {
  title: 'Controls/Separator',
  component: Separator,
} satisfies Meta<typeof Separator>;
export default meta;

export const Kinds: StoryObj = {
  render: () => (
    <>
      <span className="tw:text-sm">Ethereum</span>
      <Separator />
      <span className="tw:text-sm">Solana</span>
    </>
  ),
};
