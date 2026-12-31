/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@onekeyhq/components/src/desktop/ui/item';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const ITEMS = [
  { variant: 'default', size: 'default' },
  { variant: 'outline', size: 'sm' },
  { variant: 'muted', size: 'xs' },
] as const;

const meta = { title: 'Containers/Item', component: Item } satisfies Meta<
  typeof Item
>;
export default meta;

export const Kinds: StoryObj = {
  render: () => (
    <>
      {ITEMS.map(({ variant, size }) => (
        <Item key={variant} variant={variant} size={size}>
          <ItemMedia variant="icon">
            <Glyph name="device" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>OneKey Pro</ItemTitle>
            <ItemDescription>
              {variant}, {size}
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button variant="outline" size="sm">
              Update
            </Button>
          </ItemActions>
        </Item>
      ))}
    </>
  ),
};
