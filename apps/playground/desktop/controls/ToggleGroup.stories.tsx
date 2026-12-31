/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { useState } from 'react';

import {
  ToggleGroup,
  ToggleGroupItem,
} from '@onekeyhq/components/src/desktop/ui/toggle-group';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const KINDS = ['All', 'Tokens', 'Stocks', 'dApps'];

function Choices({ variant }: { variant: 'default' | 'outline' }) {
  const [chosen, setChosen] = useState(['All']);
  return (
    <ToggleGroup
      variant={variant}
      spacing={variant === 'outline' ? 0 : 1}
      value={chosen}
      onValueChange={(next) => next.length && setChosen(next)}
    >
      {KINDS.map((kind) => (
        <ToggleGroupItem key={kind} value={kind}>
          {kind}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

const meta = {
  title: 'Controls/Toggle group',
  component: ToggleGroup,
} satisfies Meta<typeof ToggleGroup>;
export default meta;

export const Basic: StoryObj = {
  render: () => (
    <ToggleGroup defaultValue={['all']} spacing={1}>
      <ToggleGroupItem value="all">All</ToggleGroupItem>
      <ToggleGroupItem value="tokens">Tokens</ToggleGroupItem>
      <ToggleGroupItem value="stocks">Stocks</ToggleGroupItem>
    </ToggleGroup>
  ),
};

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <>
      <Choices variant="default" />
      <Choices variant="outline" />
    </>
  ),
};
