/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@onekeyhq/components/src/desktop/ui/select';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Controls/Select', component: Select } satisfies Meta<
  typeof Select
>;
export default meta;

const KINDS = ['Taproot', 'Nested SegWit', 'Native SegWit', 'Legacy'];

export const Kinds: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      {(['sm', 'default'] as const).map((size) => (
        <Select key={size} defaultValue={KINDS[0]}>
          <SelectTrigger size={size} aria-label="Address type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {kind}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ))}
      <Select disabled defaultValue={KINDS[0]}>
        <SelectTrigger aria-label="Address type">
          <SelectValue />
        </SelectTrigger>
      </Select>
    </>
  ),
};
