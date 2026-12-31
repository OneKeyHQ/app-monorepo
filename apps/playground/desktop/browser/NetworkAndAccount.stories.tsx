/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import {
  Chip,
  ChipAccount,
  ChipNetwork,
  ChipStack,
} from '@onekeyhq/kit/src/views/Discovery/desktop/parts';

import { Line, States } from '../stage/cell';
import { ONE, TWO, eth, sol } from '../stage/samples';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * The site's network and its account, at the right end of the address.
 */
const meta = {
  title: 'Browser/Network and account',
  component: Chip,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof Chip>;
export default meta;

export const Basic: StoryObj = {
  render: () => (
    <Chip>
      <ChipNetwork id={eth} name="Ethereum" />
    </Chip>
  ),
};

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <>
      <States
        rows={[
          {
            name: 'network',
            draw: (held) => (
              <Chip {...held}>
                <ChipNetwork id={eth} name="Ethereum" />
              </Chip>
            ),
          },
        ]}
      />
      <Line>
        <Chip data-open="">
          <ChipAccount {...ONE} name="Account #1" />
        </Chip>
        <Chip>
          <ChipAccount {...TWO} name="Account #1" walletName="Wallet 2" />
        </Chip>
        <Chip>
          <ChipStack ids={[eth, sol]} />
        </Chip>
      </Line>
    </>
  ),
};
