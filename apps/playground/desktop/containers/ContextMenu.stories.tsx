/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@onekeyhq/components/src/desktop/ui/context-menu';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = {
  title: 'Containers/Context menu',
  component: ContextMenu,
} satisfies Meta<typeof ContextMenu>;
export default meta;

export const Example: StoryObj = {
  render: () => (
    <ContextMenu>
      <ContextMenuTrigger className="tw:flex tw:h-16 tw:items-center tw:justify-center tw:rounded-lg tw:border tw:border-dashed tw:text-sm tw:text-muted-foreground">
        Right-click here
      </ContextMenuTrigger>
      <ContextMenuContent className="tw:w-52">
        <ContextMenuGroup>
          <ContextMenuItem>
            <Glyph name="pin" />
            Pin
          </ContextMenuItem>
          <ContextMenuItem>
            <Glyph name="pencil" />
            Rename
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuItem variant="destructive">
            <Glyph name="closeAll" />
            Close all
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  ),
};
