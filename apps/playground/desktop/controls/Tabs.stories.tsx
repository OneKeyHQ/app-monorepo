/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@onekeyhq/components/src/desktop/ui/tabs';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Controls/Tabs', component: Tabs } satisfies Meta<
  typeof Tabs
>;
export default meta;

export const Kinds: StoryObj = {
  render: () => (
    <>
      {(['default', 'line'] as const).map((variant) => (
        <Tabs key={variant} defaultValue="swap">
          <TabsList variant={variant}>
            <TabsTrigger value="swap">Swap</TabsTrigger>
            <TabsTrigger value="limit">Limit</TabsTrigger>
            <TabsTrigger value="stocks">Stocks</TabsTrigger>
            <TabsTrigger value="twap" disabled>
              TWAP
            </TabsTrigger>
          </TabsList>
        </Tabs>
      ))}
    </>
  ),
};
