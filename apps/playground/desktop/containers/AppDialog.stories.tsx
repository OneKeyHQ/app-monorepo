/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { useState } from 'react';

import {
  AppDialog,
  DialogFoot,
} from '@onekeyhq/components/src/desktop/AppDialog';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { Input } from '@onekeyhq/components/src/desktop/ui/input';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * Asks one thing, and can be left: its × is no answer. What has to be answered before going on is an
 * alert dialog, and what only wants an "OK" is no dialog at all. Its button goes in a DialogFoot, as
 * wide as what is above it. What comes later goes at the end of what is in it.
 */
const meta = {
  title: 'Containers/AppDialog',
  component: AppDialog,
} satisfies Meta<typeof AppDialog>;
export default meta;

function Rename() {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('Account #1');
  const close = () => setIsOpen(false);
  return (
    <>
      <Button variant="outline" onClick={() => setIsOpen(true)}>
        App dialog
      </Button>
      <AppDialog title="Rename account" isOpen={isOpen} onClose={close}>
        <Input
          aria-label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <DialogFoot>
          <Button disabled={!name} onClick={close}>
            Save
          </Button>
        </DialogFoot>
      </AppDialog>
    </>
  );
}

export const Example: StoryObj = {
  parameters: { line: true },
  render: () => <Rename />,
};
