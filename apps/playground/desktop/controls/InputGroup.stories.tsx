/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@onekeyhq/components/src/desktop/ui/input-group';
import { Kbd, KbdGroup } from '@onekeyhq/components/src/desktop/ui/kbd';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = {
  title: 'Controls/Input group',
  component: InputGroup,
} satisfies Meta<typeof InputGroup>;
export default meta;

export const Kinds: StoryObj = {
  render: () => (
    <>
      <InputGroup>
        <InputGroupAddon>
          <Glyph name="search" />
        </InputGroupAddon>
        <InputGroupInput placeholder="Search tokens" aria-label="Search" />
        <InputGroupAddon align="inline-end">
          <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </KbdGroup>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput
          placeholder="Address or domain"
          aria-label="Recipient"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton>Paste</InputGroupButton>
          <InputGroupButton size="icon-xs" aria-label="Address book">
            <Glyph name="book" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput
          defaultValue="125.5"
          aria-label="Amount, invalid"
          aria-invalid
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>ETH</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </>
  ),
};
