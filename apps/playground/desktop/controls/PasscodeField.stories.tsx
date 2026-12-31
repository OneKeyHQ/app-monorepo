/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { PasscodeField } from '@onekeyhq/components/src/desktop/PasscodeField';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * Where the passcode is typed. As big as any other field. What went wrong is said under it in grey, and
 * goes as soon as one types again.
 */
const meta = {
  title: 'Controls/PasscodeField',
  component: PasscodeField,
} satisfies Meta<typeof PasscodeField>;
export default meta;

const nothing = () => undefined;
const finger = { label: 'Use Touch ID', onClick: nothing };
const send = { label: 'Confirm' };

export const Basic: StoryObj<typeof meta> = {
  args: { label: 'Passcode', state: 'finger', finger },
};

export const Kinds: StoryObj = {
  render: () => (
    <>
      <PasscodeField label="Passcode" state="finger" finger={finger} />
      <PasscodeField
        label="Passcode, typed"
        state="typed"
        send={send}
        defaultValue="passcode"
      />
      <PasscodeField
        label="Passcode, checking"
        state="checking"
        defaultValue="passcode"
      />
      <PasscodeField label="Passcode, right" state="done" dots={8} />
      <PasscodeField
        label="Passcode, wrong"
        state="typed"
        send={send}
        defaultValue="passcode"
        said="That didn't work. Please try again."
      />
    </>
  ),
};
