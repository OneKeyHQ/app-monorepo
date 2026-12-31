/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * Use it wherever something is loading. The ring is shadcn's own and is not replaced by one of our
 * icons.
 */
const meta = { title: 'Controls/Spinner', component: Spinner } satisfies Meta<
  typeof Spinner
>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  parameters: { line: true },
  args: {},
};

export const Kinds: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      <Spinner className="tw:size-3" />
      <Spinner />
      <Spinner className="tw:size-6" />
      <Button disabled>
        <Spinner data-icon="inline-start" />
        Send
      </Button>
      <Button variant="outline" size="icon" disabled aria-label="Refresh">
        <Spinner />
      </Button>
    </>
  ),
};
