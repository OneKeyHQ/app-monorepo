/** @jest-environment jsdom */
import type { ComponentProps } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import {
  dismissNativeStorageRecovery,
  requestNativeStorageRecovery,
} from '@onekeyhq/shared/src/storage/nativeStorageRecovery';
import {
  EPasswordMode,
  EPasswordVerifyStatus,
} from '@onekeyhq/shared/types/password';

import { LockField } from '../../../provider/Container/AppStateLockContainer/desktop/LockField';

import { PassField } from './PassField.desktop';

// jest maps every `@onekeyhq/components/...` onto one shared mock: here the field is the real one.
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<object>(
    '../../../../../components/src/desktop/PasscodeField',
  ),
  ...jest.requireActual<object>(
    '../../../../../components/src/desktop/ui/button',
  ),
  FIRST_FRAME_ID: 'unl-boot',
  Dialog: { confirm: jest.fn() },
  Icon: () => null,
  onVisibilityStateChange: () => () => undefined,
  useForm:
    jest.requireActual<typeof import('react-hook-form')>('react-hook-form')
      .useForm,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  usePasswordPersistManualLockStateAtom: () => [{ manualLocking: false }],
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target: unknown, key: string) => key }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { setting: { page: { biologyAuthDebug: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isDesktopMac: true, symbol: 'desktop' },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      checkBiometricAuthChanged: jest.fn().mockResolvedValue(false),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useBiometricAuthInfo', () => ({
  useBiometricAuthInfo: () => ({ icon: 'TouchId2Outline', title: 'Touch ID' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Setting/hooks', () => ({
  inAppStateLockDialogProps: {},
}));
jest.mock('../hooks/useClearInputValueAfterVerified', () => ({
  useClearInputValueAfterVerified: () => ({ current: null }),
}));

const animate = jest.fn();
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(300);
  });

const show = (
  props?: Partial<ComponentProps<typeof PassField>>,
  Field: typeof PassField | typeof LockField = PassField,
  container?: HTMLElement,
) => {
  const calls = { onBiologyAuth: jest.fn(), onInputPasswordAuth: jest.fn() };
  const element = (more?: Partial<ComponentProps<typeof PassField>>) => (
    <Field
      authType={[]}
      inAppStateLock
      isEnable={false}
      passwordMode={EPasswordMode.PASSWORD}
      status={{ value: EPasswordVerifyStatus.DEFAULT }}
      onPasswordChange={() => undefined}
      {...calls}
      {...props}
      {...more}
    />
  );
  const view = render(element(), { container });
  const input = view.getByTestId('password-input') as HTMLInputElement;
  return {
    ...view,
    ...calls,
    input,
    form: input.form as HTMLFormElement,
    now: (more: Partial<ComponentProps<typeof PassField>>) =>
      view.rerender(element(more)),
  };
};
const typeEarly = (typed: string, isSent: boolean) => {
  document.body.innerHTML =
    '<div id="unl-boot"><div class="unl-waiting"><input></div></div>';
  const box = document.querySelector('input') as HTMLInputElement;
  box.value = typed;
  if (isSent) box.dataset.sent = '';
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
  jest.clearAllMocks();
  document.body.innerHTML = '';
  Element.prototype.animate = animate;
  globalThis.matchMedia = jest
    .fn()
    .mockReturnValue({ matches: false }) as unknown as typeof matchMedia;
});
afterEach(() => {
  dismissNativeStorageRecovery();
  jest.useRealTimers();
});

it('has the focus at once, and what was typed before it was there', async () => {
  typeEarly('abc', false);
  const { input, onInputPasswordAuth } = show({}, LockField);
  expect(input.value).toBe('abc');
  expect(document.activeElement).toBe(input);
  await settle();
  expect(onInputPasswordAuth).not.toHaveBeenCalled();
});

it('sends what was sent before it was there, once', async () => {
  typeEarly('abc', true);
  const { onInputPasswordAuth, now } = show({}, LockField);
  await settle();
  now({ isEnable: true });
  await settle();
  expect(onInputPasswordAuth).toHaveBeenCalledTimes(1);
  expect(onInputPasswordAuth.mock.calls[0][0]).toMatchObject({
    password: 'abc',
  });
});

it('sends what is typed on Return', async () => {
  const { input, form, onInputPasswordAuth } = show();
  fireEvent.change(input, { target: { value: 'typed' } });
  fireEvent.submit(form);
  await settle();
  expect(onInputPasswordAuth).toHaveBeenCalledTimes(1);
});

it('sends nothing while it has to be waited', async () => {
  const { input, form, getByTestId, getByText, onInputPasswordAuth } = show({
    confirmBtnDisabled: true,
    alertText: 'wait 5 minutes',
  });
  fireEvent.change(input, { target: { value: 'typed' } });
  fireEvent.submit(form);
  await settle();
  expect(onInputPasswordAuth).not.toHaveBeenCalled();
  expect(
    (getByTestId('verifying-password') as HTMLButtonElement).disabled,
  ).toBe(true);
  getByText('wait 5 minutes');
});

it.each([
  [true, 1],
  [false, 0],
])(
  'asks for the finger on Return when empty, with Touch ID on: %s',
  async (isEnable, times) => {
    const { form, onBiologyAuth, onInputPasswordAuth } = show({
      isEnable,
      // Closed once, which is why it does not ask by itself.
      status: { value: EPasswordVerifyStatus.RETRY },
    });
    await settle();
    expect(onBiologyAuth).not.toHaveBeenCalled();
    fireEvent.submit(form);
    await settle();
    expect(onBiologyAuth).toHaveBeenCalledTimes(times);
    expect(onInputPasswordAuth).not.toHaveBeenCalled();
  },
);

it('asks for the finger by itself, but not over what was typed early', async () => {
  const asks = show({ isEnable: true });
  await settle();
  expect(asks.onBiologyAuth).toHaveBeenCalledTimes(1);
  asks.unmount();
  typeEarly('abc', false);
  const typed = show({ isEnable: true }, LockField);
  await settle();
  expect(typed.onBiologyAuth).not.toHaveBeenCalled();
});

it('asks for no finger while the storage is being repaired', async () => {
  requestNativeStorageRecovery('appStorage');
  const { form, onBiologyAuth } = show({ isEnable: true });
  await settle();
  fireEvent.submit(form);
  await settle();
  expect(onBiologyAuth).not.toHaveBeenCalled();
});

it('says what is wrong, and is taken over by what is typed next', async () => {
  const { input, getByText, now } = show();
  fireEvent.change(input, { target: { value: 'wrong' } });
  now({
    status: { value: EPasswordVerifyStatus.RETRY, message: 'not that one' },
  });
  await settle();
  getByText('not that one');
  expect(input.getAttribute('aria-invalid')).toBeNull();
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);
  expect(animate).toHaveBeenCalled();
  now({
    status: { value: EPasswordVerifyStatus.ERROR, message: '3 more' },
  });
  await settle();
  expect(input.getAttribute('aria-invalid')).toBe('true');
});

it('does not shake its head when Touch ID’s prompt is closed', async () => {
  const { now } = show({ isEnable: true });
  now({ isEnable: true, status: { value: EPasswordVerifyStatus.RETRY } });
  await settle();
  expect(animate).not.toHaveBeenCalled();
});

it('shows that it is checking only when that takes a while', () => {
  const { container, input, now } = show();
  fireEvent.change(input, { target: { value: 'typed' } });
  now({ status: { value: EPasswordVerifyStatus.VERIFYING } });
  act(() => {
    jest.advanceTimersByTime(140);
  });
  expect(container.querySelector('[data-slot="spinner"]')).toBeNull();
  act(() => {
    jest.advanceTimersByTime(20);
  });
  expect(container.querySelector('[data-slot="spinner"]')).not.toBeNull();
  expect(input.readOnly).toBe(true);
});

it('takes nothing that was typed at the lock’s door anywhere else', () => {
  typeEarly('abc', true);
  const { input } = show();
  expect(input.value).toBe('');
  expect(
    document.querySelector<HTMLInputElement>('#unl-boot input')?.value,
  ).toBe('abc');
});

it.each([
  ['at the lock’s door', LockField, 2],
  ['anywhere else', PassField, 1],
])('shakes with what is around it only %s', async (_name, Field, times) => {
  document.body.innerHTML =
    '<div class="unl"><i class="unl-mark"></i><div id="here"></div></div>';
  show(
    { status: { value: EPasswordVerifyStatus.RETRY, message: 'not that one' } },
    Field,
    document.querySelector<HTMLElement>('#here') ?? undefined,
  );
  await settle();
  expect(animate).toHaveBeenCalledTimes(times);
});

it('keeps the caret where it is as the passcode is shown', () => {
  const { input, getByLabelText } = show();
  fireEvent.change(input, { target: { value: 'typed' } });
  input.setSelectionRange(2, 2);
  fireEvent.click(getByLabelText('Show passcode'));
  expect(input.type).toBe('text');
  expect([input.selectionStart, input.selectionEnd]).toEqual([2, 2]);
  fireEvent.click(getByLabelText('Hide passcode'));
  expect(input.type).toBe('password');
});

it('keeps its dots once it was right and they are wiped', () => {
  const { input, now } = show();
  fireEvent.change(input, { target: { value: 'typed' } });
  now({ status: { value: EPasswordVerifyStatus.VERIFIED } });
  expect(input.placeholder).toBe('•••••');
});
