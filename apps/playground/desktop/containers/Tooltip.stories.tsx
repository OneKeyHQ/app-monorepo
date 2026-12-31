/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Keys } from '@onekeyhq/components/src/desktop/tip';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@onekeyhq/components/src/desktop/ui/tooltip';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const SIDES = ['top', 'bottom', 'right'] as const;

/**
 * The first one waits a moment; moving on to the next switches at once. On a button use Tip
 * (desktop/tip.tsx), which adds the shortcut too.
 */
const meta = { title: 'Containers/Tooltip', component: Tooltip } satisfies Meta<
  typeof Tooltip
>;
export default meta;

export const Sides: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      {SIDES.map((side) => (
        <Tooltip key={side}>
          <TooltipTrigger render={<Button variant="outline" />}>
            {side}
          </TooltipTrigger>
          <TooltipContent side={side}>
            Hide sidebar
            <Keys keys={['⌃', '⌘', 'S']} />
          </TooltipContent>
        </Tooltip>
      ))}
    </>
  ),
};
