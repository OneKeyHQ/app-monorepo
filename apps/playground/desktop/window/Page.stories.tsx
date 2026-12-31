/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Row } from '@onekeyhq/components/src/desktop/parts';

import { States } from '../stage/cell';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * A page in the sidebar, or its icon alone in the sidebar's footer. Pressed, it keeps the look
 * it has under the pointer, and does not shrink: it is a whole row of the navigation.
 */
const meta = {
  title: 'Window/Page',
  component: Row,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof Row>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  args: { label: 'Wallet', glyph: 'wallet' },
};

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <States
      without={['Disabled']}
      rows={[
        {
          name: 'page',
          draw: (held) => (
            <div className="sk-side">
              <Row label="Wallet" glyph="wallet" {...held} />
            </div>
          ),
        },
        {
          name: 'selected',
          draw: (held) => (
            <div className="sk-side">
              <Row label="Market" glyph="market" active {...held} />
            </div>
          ),
        },
        {
          name: 'icon only',
          draw: (held) => (
            <Row label="Referral" glyph="gift" iconOnly {...held} />
          ),
        },
      ]}
    />
  ),
};
