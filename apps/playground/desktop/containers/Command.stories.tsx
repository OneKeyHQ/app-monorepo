/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@onekeyhq/components/src/desktop/ui/command';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const RESULTS = [
  { name: 'Wallet', glyph: 'wallet' },
  { name: 'Market', glyph: 'market' },
  { name: 'Browser', glyph: 'browser' },
] as const;

const meta = { title: 'Containers/Command', component: Command } satisfies Meta<
  typeof Command
>;
export default meta;

export const Example: StoryObj = {
  render: () => (
    <Command className="tw:h-auto tw:border">
      <CommandInput placeholder="Search" />
      <CommandList>
        <CommandGroup heading="Pages">
          {RESULTS.map(({ name, glyph }, index) => (
            <CommandItem key={name}>
              <Glyph name={glyph} />
              {name}
              <CommandShortcut>⌘{index + 1}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  ),
};
