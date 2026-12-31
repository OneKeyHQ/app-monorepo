/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Textarea } from '@onekeyhq/components/src/desktop/ui/textarea';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Controls/Textarea', component: Textarea } satisfies Meta<
  typeof Textarea
>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  args: { placeholder: 'Message to sign', 'aria-label': 'Message' },
};

export const Kinds: StoryObj = {
  render: () => (
    <>
      <Textarea placeholder="Message to sign" aria-label="Message" />
      <Textarea
        defaultValue="Not a valid message"
        aria-label="Message, invalid"
        aria-invalid
      />
    </>
  ),
};
