/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import type { ComponentProps } from 'react';

import { Door } from '@onekeyhq/components/src/desktop/lock/Door';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { PassField } from '@onekeyhq/kit/src/provider/Container/AppStateLockContainer/desktop/PassField';
import {
  EPasswordMode,
  EPasswordVerifyStatus,
} from '@onekeyhq/shared/types/password';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const nothing = () => undefined;
const LABEL = 'Enter your passcode';

function Locked({
  status = { value: EPasswordVerifyStatus.DEFAULT },
}: Partial<Pick<ComponentProps<typeof PassField>, 'status'>>) {
  return (
    <div className="sk-window">
      <Door
        data-base-ui-portal=""
        label={LABEL}
        loadingLabel="Loading"
        asked={
          <PassField
            authType={[]}
            isEnable={false}
            passwordMode={EPasswordMode.PASSWORD}
            status={status}
            onPasswordChange={nothing}
            onBiologyAuth={nothing}
            onInputPasswordAuth={nothing}
          />
        }
        foot={
          <Button variant="ghost" size="sm" className="unl-forgot">
            Forgot passcode?
          </Button>
        }
      />
    </div>
  );
}

// The door looks at the clock, which here says what the story asks.
const at = (hour: number) => () => {
  // oxlint-disable-next-line typescript/unbound-method -- only kept, to be put back
  const { getHours } = Date.prototype;
  // oxlint-disable-next-line no-extend-native -- put back when the story closes
  Date.prototype.getHours = () => hour;
  return () => {
    // oxlint-disable-next-line no-extend-native -- as it was
    Date.prototype.getHours = getHours;
  };
};

/**
 * The lock screen: two doors, with the passcode under the seam. The sky behind the upper one is the
 * hour's: dawn from 5, day from 8, dusk from 17, night from 20.
 */
const meta = {
  title: 'Lock/Door',
  component: Door,
  // It fills its window, so it is not on the page of docs with the others.
  tags: ['!autodocs'],
  parameters: { bare: true },
} satisfies Meta<typeof Door>;
export default meta;

const locked = () => <Locked />;
export const Dawn: StoryObj = { beforeEach: at(6), render: locked };
export const Day: StoryObj = { beforeEach: at(12), render: locked };
export const Dusk: StoryObj = { beforeEach: at(18), render: locked };
export const Night: StoryObj = { beforeEach: at(23), render: locked };
export const WrongPasscode: StoryObj = {
  beforeEach: at(12),
  render: () => (
    <Locked
      status={{
        value: EPasswordVerifyStatus.ERROR,
        message: 'Incorrect passcode',
      }}
    />
  ),
};
