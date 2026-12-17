import { useCallback, useState } from 'react';

import { fn } from 'storybook/test';

import { SegmentControl } from '@onekeyhq/components/src/actions/SegmentControl';
import type { ISegmentControlProps } from '@onekeyhq/components/src/actions/SegmentControl';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const PERIOD_OPTIONS: ISegmentControlProps['options'] = [
  { label: '1D', value: '1d' },
  { label: '1W', value: '1w' },
  { label: '1M', value: '1m' },
  { label: '1Y', value: '1y' },
  { label: 'All', value: 'all' },
];

// SegmentControl is controlled-only (value + onChange), so every story goes
// through this stateful wrapper.
function ControlledSegmentControl({
  value: initialValue,
  onChange,
  ...props
}: ISegmentControlProps) {
  const [value, setValue] = useState(initialValue);
  const handleChange = useCallback(
    (v: string | number) => {
      setValue(v);
      onChange?.(v);
    },
    [onChange],
  );
  return <SegmentControl {...props} value={value} onChange={handleChange} />;
}

const meta = {
  title: 'Actions/SegmentControl',
  component: ControlledSegmentControl,
  args: {
    options: PERIOD_OPTIONS,
    value: '1d',
    fullWidth: false,
    onChange: fn(),
  },
  argTypes: {
    fullWidth: { control: 'boolean' },
  },
} satisfies Meta<typeof ControlledSegmentControl>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const FullWidth: Story = {
  args: { fullWidth: true },
};

// The touch size: a 44 px track whose segments are at least 48 x 44.
export const Large: Story = {
  args: { size: 'large', fullWidth: true },
};

// Option-level `disabled` dims the segment, drops keyboard focus and ignores
// presses, so the selection stays where it is.
export const WithDisabledOption: Story = {
  args: {
    options: [
      { label: 'Market', value: 'market' },
      { label: 'Limit', value: 'limit' },
      { label: 'TWAP', value: 'twap', disabled: true },
    ],
    value: 'market',
  },
};

// Passing `activeBackgroundColor` opts out of the floating thumb: the
// highlight is flat and the control keeps its pre-thumb geometry, text colors
// and hover states. The highlight still slides.
export const FlatHighlight: Story = {
  args: {
    slotBackgroundColor: '$transparent',
    activeBackgroundColor: '$bgActive',
    activeTextColor: '$text',
    inactiveTextColor: '$textSubdued',
  },
};
