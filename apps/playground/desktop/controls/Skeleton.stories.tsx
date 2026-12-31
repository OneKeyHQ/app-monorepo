/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Skeleton } from '@onekeyhq/components/src/desktop/ui/skeleton';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Controls/Skeleton', component: Skeleton } satisfies Meta<
  typeof Skeleton
>;
export default meta;

export const Kinds: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      <Skeleton className="tw:size-8" />
      <Skeleton className="tw:h-3.5 tw:w-40" />
    </>
  ),
};
