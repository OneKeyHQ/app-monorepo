/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const BADGES = [
  { variant: 'default', says: 'Prime' },
  { variant: 'secondary', says: '10x' },
  { variant: 'outline', says: 'Testnet' },
  { variant: 'destructive', says: 'Malicious' },
  { variant: 'ghost', says: 'Watch-only' },
  { variant: 'link', says: 'Learn more' },
] as const;

const meta = {
  title: 'Controls/Badge',
  component: Badge,
  argTypes: {
    variant: {
      control: 'select',
      options: BADGES.map(({ variant }) => variant),
    },
  },
} satisfies Meta<typeof Badge>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  parameters: { line: true },
  args: { variant: 'secondary', children: 'Staked' },
};

export const Kinds: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      {BADGES.map(({ variant, says }) => (
        <Badge key={variant} variant={variant}>
          {says}
        </Badge>
      ))}
    </>
  ),
};
