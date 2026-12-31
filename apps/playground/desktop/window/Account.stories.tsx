/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Who } from '@onekeyhq/components/src/desktop/parts';
import { WhoAvatar } from '@onekeyhq/kit/src/components/DesktopFrame/WhoAvatar';

import { States } from '../stage/cell';
import { ONE, TWO } from '../stage/samples';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const LONG_NAME = 'Long-term savings, do not touch';

/**
 * The wallet's account at the top of the sidebar, over its wallet's name. Its tooltip only comes
 * when a name is cut.
 */
const meta = {
  title: 'Window/Account',
  component: Who,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof Who>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  args: {
    name: 'Account #1',
    walletName: 'Wallet 1',
    picture: <WhoAvatar size="small" borderRadius="$1" {...ONE} />,
  },
};

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <States
      without={['Disabled']}
      rows={[
        {
          name: 'account',
          draw: (held) => (
            <div className="sk-side">
              <Who
                name="Account #1"
                walletName="Wallet 1"
                picture={<WhoAvatar size="small" borderRadius="$1" {...ONE} />}
                {...held}
              />
            </div>
          ),
        },
        {
          name: 'long names',
          draw: (held) => (
            <div className="sk-side">
              <Who
                name={LONG_NAME}
                walletName="OneKey Pro, the one in the office drawer"
                picture={<WhoAvatar size="small" borderRadius="$1" {...TWO} />}
                {...held}
              />
            </div>
          ),
        },
      ]}
    />
  ),
};
