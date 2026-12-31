/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Toggle } from '@onekeyhq/components/src/desktop/ui/toggle';

import { States } from '../stage/cell';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = {
  title: 'Controls/Toggle',
  component: Toggle,
  argTypes: {
    variant: { control: 'select', options: ['default', 'outline'] },
    size: { control: 'select', options: ['sm', 'default', 'lg'] },
  },
} satisfies Meta<typeof Toggle>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  parameters: { line: true },
  args: { children: 'Trending' },
};

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  parameters: { wide: true },
  render: () => (
    <States
      rows={[
        {
          name: 'off',
          draw: (held) => <Toggle {...held}>Trending</Toggle>,
        },
        {
          name: 'on',
          draw: (held) => (
            <Toggle defaultPressed {...held}>
              Trending
            </Toggle>
          ),
        },
        {
          name: 'outline, on',
          draw: (held) => (
            <Toggle variant="outline" defaultPressed {...held}>
              Trending
            </Toggle>
          ),
        },
      ]}
    />
  ),
};
