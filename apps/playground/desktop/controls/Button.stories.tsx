/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';

import { Line, States } from '../stage/cell';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const BUTTONS = [
  { variant: 'default', says: 'Send' },
  { variant: 'secondary', says: 'Receive' },
  { variant: 'outline', says: 'Disconnect' },
  { variant: 'ghost', says: 'Cancel' },
  { variant: 'destructive', says: 'Remove wallet' },
  { variant: 'link', says: 'View in explorer' },
] as const;

const SIZES = ['xs', 'sm', 'default', 'lg'] as const;
const ICON_SIZES = ['icon-xs', 'icon-sm', 'icon', 'icon-lg'] as const;

/**
 * An action. Pressed, it shrinks a little in place; a button that opens a menu does not, because
 * the menu is aligned to it. For an icon button in a top bar use Tool (Window/Bar button), for a
 * page in the sidebar Row (Window/Page).
 */
const meta = {
  title: 'Controls/Button',
  component: Button,
  argTypes: {
    variant: {
      control: 'select',
      options: BUTTONS.map(({ variant }) => variant),
    },
    size: { control: 'select', options: [...SIZES, ...ICON_SIZES] },
  },
} satisfies Meta<typeof Button>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  parameters: { line: true },
  args: { children: 'Send' },
};

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  parameters: { wide: true },
  render: () => (
    <States
      rows={BUTTONS.map(({ variant, says }) => ({
        name: variant,
        draw: (held) => (
          <Button variant={variant} {...held}>
            {says}
          </Button>
        ),
      }))}
    />
  ),
};

export const Sizes: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <>
      <Line>
        {SIZES.map((size) => (
          <Button key={size} variant="secondary" size={size}>
            Receive
          </Button>
        ))}
      </Line>
      <Line>
        {SIZES.map((size) => (
          <Button key={size} variant="outline" size={size}>
            <Glyph name="plus" />
            Add wallet
          </Button>
        ))}
      </Line>
      <Line>
        {ICON_SIZES.map((size) => (
          <Button key={size} variant="outline" size={size} aria-label="Copy">
            <Glyph name="copy" />
          </Button>
        ))}
      </Line>
    </>
  ),
};

export const Open: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      <Button variant="outline">
        Ethereum
        <Glyph name="chevronDown" />
      </Button>
      <Button variant="outline" aria-expanded>
        Ethereum
        <Glyph name="chevronDown" />
      </Button>
    </>
  ),
};
