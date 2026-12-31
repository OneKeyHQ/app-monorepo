/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@onekeyhq/components/src/desktop/ui/dialog';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * shadcn's own, only for the global search's window. Any other dialog is an AppDialog.
 */
const meta = { title: 'Containers/Dialog', component: Dialog } satisfies Meta<
  typeof Dialog
>;
export default meta;

export const Example: StoryObj = {
  parameters: { line: true },
  render: () => (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Dialog
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove Account #1?</DialogTitle>
          <DialogDescription>
            You can add it again from the same wallet.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <DialogClose render={<Button variant="destructive" />}>
            Remove
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};
