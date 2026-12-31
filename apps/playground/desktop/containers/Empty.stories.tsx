/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@onekeyhq/components/src/desktop/ui/empty';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Containers/Empty', component: Empty } satisfies Meta<
  typeof Empty
>;
export default meta;

export const Example: StoryObj = {
  render: () => (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Glyph name="search" />
        </EmptyMedia>
        <EmptyTitle>No results</EmptyTitle>
        <EmptyDescription>
          Try another name, or paste an address.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm">
          Clear search
        </Button>
      </EmptyContent>
    </Empty>
  ),
};
