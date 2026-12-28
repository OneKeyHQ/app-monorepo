/**
 * @jest-environment jsdom
 */

import type { ComponentProps } from 'react';

import assert from 'node:assert/strict';

import { act, render } from '@testing-library/react';

import type backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  blurFocusedInput,
  dismissKeyboardWithDelay,
} from '@onekeyhq/shared/src/keyboard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EPasswordMode } from '@onekeyhq/shared/types/password';

import PasswordSetup from '../components/PasswordSetup';

import { createPasswordUpdateCloseGuard } from './passwordUpdateCloseGuard';
import PasswordUpdateContainer from './PasswordUpdateContainer';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      showDialogLoading: jest.fn(),
      hideDialogLoading: jest.fn(),
    },
    servicePassword: {
      encodeSensitiveText: jest.fn(),
      updatePassword: jest.fn(),
    },
  },
}));
jest.mock(
  '@onekeyhq/kit-bg/src/services/ServicePassword/biologyAuthUtils',
  () => ({ biologyAuthUtils: {} }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  usePasswordModeAtom: () => ['password'],
  usePasswordPersistAtom: () => [{}, jest.fn()],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/settings', () => ({
  useSettingsPersistAtom: () => [{ isBiologyAuthSwitchOn: false }],
}));
jest.mock(
  '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData',
  () => ({ getLocalSecretEnvelopeCredentialIssue: () => false }),
);
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { HideDialogLoading: 'HideDialogLoading' },
  appEventBus: { emit: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  blurFocusedInput: jest.fn(),
  dismissKeyboardWithDelay: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target: unknown, key: string) => key }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeIOS: true },
}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { wait: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('../components/PasswordSetup', () => ({
  __esModule: true,
  default: jest.fn(() => null),
}));

function captured(): ComponentProps<typeof PasswordSetup> {
  const props = jest.mocked(PasswordSetup).mock.calls.at(-1)?.[0];
  assert(props, 'Password setup props not captured');
  return props;
}

function submit(mode: EPasswordMode) {
  return Promise.resolve(
    captured().onSetupPassword({
      password: 'test-password',
      confirmPassword: 'test-password',
      passCode: '123456',
      confirmPassCode: '123456',
      passwordMode: mode,
    }),
  );
}

const { serviceApp, servicePassword } = jest.requireMock<{
  default: {
    serviceApp: {
      showDialogLoading: jest.MockedFunction<
        typeof backgroundApiProxy.serviceApp.showDialogLoading
      >;
      hideDialogLoading: jest.MockedFunction<
        typeof backgroundApiProxy.serviceApp.hideDialogLoading
      >;
    };
    servicePassword: {
      encodeSensitiveText: jest.MockedFunction<
        typeof backgroundApiProxy.servicePassword.encodeSensitiveText
      >;
      updatePassword: jest.MockedFunction<
        typeof backgroundApiProxy.servicePassword.updatePassword
      >;
    };
  };
}>('@onekeyhq/kit/src/background/instance/backgroundApiProxy').default;

beforeEach(() => {
  jest.clearAllMocks();
  platformEnv.isNative = true;
  platformEnv.isNativeIOS = true;
  jest.mocked(dismissKeyboardWithDelay).mockResolvedValue(undefined);
  serviceApp.showDialogLoading.mockResolvedValue(undefined);
  serviceApp.hideDialogLoading.mockResolvedValue(undefined);
  servicePassword.encodeSensitiveText.mockResolvedValue('encoded');
  servicePassword.updatePassword.mockResolvedValue('updated');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('iOS password update keyboard and loading', () => {
  it.each([EPasswordMode.PASSCODE, EPasswordMode.PASSWORD])(
    'locks %s input and waits for keyboard dismissal before displaying loading',
    async (mode) => {
      let resolveDismiss = () => {};
      jest.mocked(dismissKeyboardWithDelay).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveDismiss = resolve;
        }),
      );
      const onUpdateRes = jest.fn();
      render(
        <PasswordUpdateContainer
          oldEncodedPassword="old-encoded"
          onUpdateRes={onUpdateRes}
        />,
      );
      let updating = Promise.resolve();
      await act(async () => {
        updating = submit(mode);
      });
      expect(captured().lockInputWhileLoading).toBe(true);
      expect(captured().loading).toBe(true);
      expect(dismissKeyboardWithDelay).toHaveBeenCalledTimes(1);
      expect(serviceApp.showDialogLoading).not.toHaveBeenCalled();
      expect(servicePassword.updatePassword).not.toHaveBeenCalled();

      await act(async () => {
        await submit(mode);
      });
      expect(dismissKeyboardWithDelay).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveDismiss();
        await updating;
      });
      expect(serviceApp.showDialogLoading).toHaveBeenCalledWith({
        title: 'global_processing',
        showExitButton: false,
        disableSystemClose: true,
      });
      expect(servicePassword.encodeSensitiveText).toHaveBeenCalledWith({
        text: mode === EPasswordMode.PASSCODE ? '123456' : 'test-password',
      });
      expect(servicePassword.updatePassword).toHaveBeenCalledTimes(1);
      expect(servicePassword.updatePassword).toHaveBeenCalledWith(
        'old-encoded',
        'encoded',
        mode,
      );
      expect(serviceApp.hideDialogLoading).toHaveBeenCalledTimes(1);
      expect(onUpdateRes).toHaveBeenCalledWith('updated');
      expect(captured().loading).toBe(false);
    },
  );

  it('blocks closing the dialog from submission through the asynchronous update', async () => {
    const closeGuard = createPasswordUpdateCloseGuard();
    let resolveDismiss = () => {};
    jest.mocked(dismissKeyboardWithDelay).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveDismiss = resolve;
      }),
    );
    let resolveUpdate = (_value: string) => {};
    servicePassword.updatePassword.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    const onUpdateRes = jest.fn(() => {
      closeGuard.finish();
      expect(closeGuard.canClose()).toBe(true);
    });
    render(
      <PasswordUpdateContainer
        oldEncodedPassword="old-encoded"
        closeGuard={closeGuard}
        onUpdateRes={onUpdateRes}
      />,
    );
    let updating = Promise.resolve();
    await act(async () => {
      updating = submit(EPasswordMode.PASSCODE);
      expect(closeGuard.canClose()).toBe(false);
    });
    expect(serviceApp.showDialogLoading).not.toHaveBeenCalled();
    expect(closeGuard.canClose()).toBe(false);
    await act(async () => {
      resolveDismiss();
    });
    expect(servicePassword.updatePassword).toHaveBeenCalledTimes(1);
    expect(closeGuard.canClose()).toBe(false);
    await act(async () => {
      resolveUpdate('updated');
      await updating;
    });
    expect(onUpdateRes).toHaveBeenCalledWith('updated');
  });

  it('rejects a late submission after a close was accepted', async () => {
    const closeGuard = createPasswordUpdateCloseGuard();
    const onUpdateRes = jest.fn();
    render(
      <PasswordUpdateContainer
        oldEncodedPassword="old-encoded"
        closeGuard={closeGuard}
        onUpdateRes={onUpdateRes}
      />,
    );
    expect(closeGuard.canClose()).toBe(true);
    await act(async () => {
      await submit(EPasswordMode.PASSCODE);
    });
    expect(dismissKeyboardWithDelay).not.toHaveBeenCalled();
    expect(serviceApp.showDialogLoading).not.toHaveBeenCalled();
    expect(servicePassword.updatePassword).not.toHaveBeenCalled();
    expect(onUpdateRes).not.toHaveBeenCalled();
  });

  it('allows closing again after a failed update', async () => {
    const closeGuard = createPasswordUpdateCloseGuard();
    servicePassword.updatePassword.mockRejectedValueOnce(
      new Error('test update failure'),
    );
    render(
      <PasswordUpdateContainer
        oldEncodedPassword="old-encoded"
        closeGuard={closeGuard}
        onUpdateRes={jest.fn()}
      />,
    );
    await act(async () => {
      await submit(EPasswordMode.PASSWORD);
    });
    expect(closeGuard.canClose()).toBe(true);
  });

  it('unlocks the form on failure and supports the next legitimate submit', async () => {
    servicePassword.updatePassword.mockRejectedValueOnce(
      new Error('test update failure'),
    );
    const onUpdateRes = jest.fn();
    render(
      <PasswordUpdateContainer
        oldEncodedPassword="old-encoded"
        onUpdateRes={onUpdateRes}
      />,
    );
    await act(async () => {
      await submit(EPasswordMode.PASSWORD);
    });
    expect(serviceApp.hideDialogLoading).toHaveBeenCalledTimes(1);
    expect(onUpdateRes).not.toHaveBeenCalled();
    expect(captured().loading).toBe(false);

    await act(async () => {
      await submit(EPasswordMode.PASSWORD);
    });
    expect(dismissKeyboardWithDelay).toHaveBeenCalledTimes(2);
    expect(servicePassword.updatePassword).toHaveBeenCalledTimes(2);
    expect(serviceApp.hideDialogLoading).toHaveBeenCalledTimes(2);
    expect(onUpdateRes).toHaveBeenCalledTimes(1);
    expect(captured().loading).toBe(false);
  });

  it('blurs RN inputs if the global keyboard dismissal rejects', async () => {
    jest
      .mocked(dismissKeyboardWithDelay)
      .mockRejectedValueOnce(new Error('test keyboard failure'));
    const onUpdateRes = jest.fn();
    render(
      <PasswordUpdateContainer
        oldEncodedPassword="old-encoded"
        onUpdateRes={onUpdateRes}
      />,
    );
    await act(async () => {
      await submit(EPasswordMode.PASSCODE);
    });
    expect(blurFocusedInput).toHaveBeenCalledTimes(1);
    expect(timerUtils.wait).toHaveBeenCalledWith(80);
    expect(serviceApp.showDialogLoading).toHaveBeenCalledTimes(1);
    expect(onUpdateRes).toHaveBeenCalledWith('updated');
  });

  it.each([true, false])(
    'preserves existing non-iOS behavior (native=%s)',
    async (native) => {
      platformEnv.isNative = native;
      platformEnv.isNativeIOS = false;
      const onUpdateRes = jest.fn();
      render(
        <PasswordUpdateContainer
          oldEncodedPassword="old-encoded"
          onUpdateRes={onUpdateRes}
        />,
      );
      await act(async () => {
        await submit(EPasswordMode.PASSWORD);
      });
      expect(captured().lockInputWhileLoading).toBe(false);
      expect(dismissKeyboardWithDelay).not.toHaveBeenCalled();
      expect(blurFocusedInput).not.toHaveBeenCalled();
      expect(serviceApp.showDialogLoading).toHaveBeenCalledTimes(
        native ? 1 : 0,
      );
      expect(serviceApp.hideDialogLoading).toHaveBeenCalledTimes(
        native ? 1 : 0,
      );
      expect(onUpdateRes).toHaveBeenCalledWith('updated');
    },
  );
});
