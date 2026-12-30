/**
 * @jest-environment jsdom
 */

import type { ComponentProps, ReactNode } from 'react';

import assert from 'node:assert/strict';

import { act, render } from '@testing-library/react';

import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EPasswordMode } from '@onekeyhq/shared/types/password';

import PassCodeInput from './PassCodeInput';
import PasswordSetup from './PasswordSetup';

import type { IPasswordSetupForm } from './PasswordSetup';

interface ICapturedInputs {
  inputs: Record<string, { editable?: boolean; disabled?: boolean }>;
  buttons: Record<
    string,
    { disabled?: boolean; onPress: () => void | Promise<void> }
  >;
}

const mockForm = {
  getFieldState: () => ({}),
  setValue: jest.fn(),
  clearErrors: jest.fn(),
  reset: jest.fn(),
  setFocus: jest.fn(),
  handleSubmit:
    (callback: (data: IPasswordSetupForm) => void | Promise<void>) =>
    async () =>
      callback({
        password: 'test-password',
        confirmPassword: 'test-password',
        passwordMode: EPasswordMode.PASSCODE,
        passCode: '123456',
        confirmPassCode: '123456',
      }),
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({ Keyboard: { dismiss: jest.fn() } }));
jest.mock('@onekeyhq/components', () => {
  const captured: ICapturedInputs = { inputs: {}, buttons: {} };
  const host = ({ children }: { children?: ReactNode }) => children ?? null;
  return {
    __captured: captured,
    Button: (
      props: ICapturedInputs['buttons'][string] & { testID: string },
    ) => {
      captured.buttons[props.testID] = props;
      return null;
    },
    Dialog: { Header: host, Title: host },
    Divider: host,
    Form: Object.assign(host, { Field: host }),
    Heading: host,
    Input: (props: ICapturedInputs['inputs'][string] & { testID: string }) => {
      captured.inputs[props.testID] = props;
      return null;
    },
    Unspaced: host,
    // The repo's Jest mapping also redirects the deep useForm import.
    useForm: () => mockForm,
  };
});
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboardWithDelay: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target: unknown, key: string) => key }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeIOS: true, isNativeAndroid: false },
}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { wait: jest.fn() },
}));
jest.mock('./PassCodeInput', () => ({
  __esModule: true,
  default: jest.fn(() => null),
  AUTO_FOCUS_DELAY_MS: 380,
  PIN_CELL_COUNT: 6,
}));

const { __captured: captured } = jest.requireMock<{
  __captured: ICapturedInputs;
}>('@onekeyhq/components');

function lastPasscode(id: string): ComponentProps<typeof PassCodeInput> {
  const props = jest
    .mocked(PassCodeInput)
    .mock.calls.findLast(([p]) => p.testId === id)?.[0];
  assert(props);
  return props;
}

beforeEach(() => {
  jest.clearAllMocks();
  captured.inputs = {};
  captured.buttons = {};
  jest.mocked(timerUtils.wait).mockResolvedValue(undefined);
});

describe('PasswordSetup modal input lock', () => {
  it('makes iOS password inputs non-editable and blocks mode switching until loading ends', async () => {
    const props = {
      passwordMode: EPasswordMode.PASSWORD,
      onSetupPassword: jest.fn(),
      lockInputWhileLoading: true,
    };
    const { rerender } = render(<PasswordSetup {...props} loading={false} />);
    rerender(<PasswordSetup {...props} loading />);

    expect(captured.inputs.password.editable).toBe(false);
    expect(captured.inputs['confirm-password'].editable).toBe(false);
    expect(captured.buttons['password-btn'].disabled).toBe(true);
    await act(async () => {
      await captured.buttons['password-btn'].onPress();
    });
    expect(mockForm.reset).not.toHaveBeenCalled();

    rerender(<PasswordSetup {...props} loading={false} />);
    expect(captured.inputs.password.editable).toBeUndefined();
    expect(captured.inputs['confirm-password'].editable).toBeUndefined();
    expect(captured.buttons['password-btn'].disabled).toBe(false);
  });

  it('invalidates delayed PIN step focus and locks the hidden PIN inputs during submission', async () => {
    let resolveWait = () => {};
    jest.mocked(timerUtils.wait).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveWait = resolve;
      }),
    );
    const props = {
      passwordMode: EPasswordMode.PASSCODE,
      onSetupPassword: jest.fn(),
      lockInputWhileLoading: true,
    };
    const { rerender } = render(<PasswordSetup {...props} loading={false} />);
    let pendingStep = Promise.resolve();
    await act(async () => {
      pendingStep = Promise.resolve(lastPasscode('pass-code').onComplete?.());
    });
    rerender(<PasswordSetup {...props} loading />);

    for (const id of ['pass-code', 'confirm-pass-code']) {
      expect(lastPasscode(id).editable).toBe(false);
      expect(lastPasscode(id).lockWhileDisabled).toBe(true);
      expect(lastPasscode(id).disabledComplete).toBe(true);
    }
    // A quick failure unlocks the form before the obsolete focus timer fires.
    rerender(<PasswordSetup {...props} loading={false} />);
    await act(async () => {
      resolveWait();
      await pendingStep;
    });
    expect(mockForm.setFocus).not.toHaveBeenCalled();
    expect(lastPasscode('confirm-pass-code').editable).toBe(true);
  });
});
