import { fn } from 'storybook/test';

import { Notice, NoticeGroup } from '@onekeyhq/components/src/actions/Notice';
import type { INoticeType } from '@onekeyhq/components/src/actions/Notice';
import { YStack } from '@onekeyhq/components/src/primitives/Stack';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const TYPES: INoticeType[] = [
  'default',
  'info',
  'success',
  'warning',
  'critical',
];

const meta = {
  title: 'Actions/Notice',
  component: Notice,
  args: {
    type: 'info',
    title: 'New version available',
    description: 'Update now to get the latest security patches.',
  },
  argTypes: {
    type: { control: 'select', options: TYPES },
    // Not every type takes an icon; see TopicIcon.
    icon: { control: false },
    title: { control: 'text' },
    description: { control: 'text' },
  },
} satisfies Meta<typeof Notice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const AllTypes: Story = {
  render: ({ description }) => (
    <YStack gap="$3">
      {TYPES.map((type) => (
        <Notice key={type} type={type} title={type} description={description} />
      ))}
    </YStack>
  ),
};

// `info`, `success` and `default` can show what the notice is about instead.
export const TopicIcon: Story = {
  args: {
    icon: 'GasOutline',
    title: 'Switched to the gas price the dApp suggests',
    description: undefined,
  },
};

// A notice that takes a paragraph, with nothing to sum it up in a title.
export const Paragraph: Story = {
  args: {
    title: undefined,
    description:
      'KRC20 transfers need two confirmations on your device. Do not cancel the second one, or the KAS sent by the first may be hard to recover.',
  },
};

// Next to the text while there is room for both, under it otherwise.
export const WithAction: Story = {
  args: {
    type: 'warning',
    title: 'Backup not verified',
    description: 'Verify your recovery phrase to secure this wallet.',
    action: { primary: 'Verify', onPrimaryPress: fn() },
  },
};

// For a narrow column, where a short title would wrap to make room for it.
export const WithActionKeptUnder: Story = {
  args: {
    type: 'warning',
    title: '0.33880113 XMR needs verifying',
    action: { primary: 'Verify', onPrimaryPress: fn(), placement: 'under' },
  },
};

export const WithTwoActions: Story = {
  args: {
    type: 'warning',
    title: 'Not enough USDC to repay',
    action: {
      primary: 'Receive',
      onPrimaryPress: fn(),
      secondary: 'Swap',
      onSecondaryPress: fn(),
      secondaryVariant: 'secondary',
    },
  },
};

export const ActionsUnderText: Story = {
  args: {
    type: 'warning',
    title: 'Device has been reset',
    description: 'Add the device again to keep using this wallet.',
    action: {
      primary: 'Add device',
      onPrimaryPress: fn(),
      secondary: 'Remove',
      onSecondaryPress: fn(),
    },
  },
};

export const Closable: Story = {
  args: { onClose: fn() },
};

export const ClosableWithAction: Story = {
  args: {
    onClose: fn(),
    action: { primary: 'Learn more', onPrimaryPress: fn() },
  },
};

export const ClosableWithActionAfterHeading: Story = {
  args: {
    icon: 'BellOutline',
    title: 'Turn on notifications to follow your wallet',
    description: undefined,
    onClose: fn(),
    action: { primary: 'Enable', onPrimaryPress: fn() },
  },
};

export const FullBleed: Story = {
  args: {
    fullBleed: true,
    type: 'critical',
    title: 'This site may be malicious',
    description: undefined,
    action: { primary: 'Details', onPrimaryPress: fn() },
  },
};

export const Group: Story = {
  render: () => (
    <NoticeGroup>
      <Notice type="critical" title="Not enough BNB for the network fee" />
      <Notice
        type="warning"
        title="Solana transactions expire after about 30 seconds"
      />
    </NoticeGroup>
  ),
};
