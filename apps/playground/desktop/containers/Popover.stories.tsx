/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@onekeyhq/components/src/desktop/ui/popover';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Containers/Popover', component: Popover } satisfies Meta<
  typeof Popover
>;
export default meta;

export const Example: StoryObj = {
  parameters: { line: true },
  render: () => (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        Popover
      </PopoverTrigger>
      <PopoverContent>
        <PopoverHeader>
          <PopoverTitle>lido.fi</PopoverTitle>
          <PopoverDescription>
            Connected to Account #1 on Ethereum.
          </PopoverDescription>
        </PopoverHeader>
        <Button variant="outline">Disconnect</Button>
      </PopoverContent>
    </Popover>
  ),
};
