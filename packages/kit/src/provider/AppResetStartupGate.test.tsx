/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  clearDesktopIndexedDbStartupFault,
  getDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

import { AppResetStartupGate } from './AppResetStartupGate';

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      getInterruptedAppResetId: jest.fn(),
      resumeInterruptedAppReset: jest.fn(),
      cancelInterruptedAppReset: jest.fn(),
    },
  },
}));

jest.mock('../components/HyperlinkText', () => ({ HyperlinkText: () => null }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeProfile: jest.fn(async () => ({ kind: 'standard' })),
  },
}));
jest.mock('@onekeyhq/components', () => {
  const { IntlProvider } =
    jest.requireActual<typeof import('react-intl')>('react-intl');
  const Stack = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Button: ({
      children,
      disabled,
      onPress,
      testID,
    }: PropsWithChildren<{
      disabled: boolean;
      onPress: () => void;
      testID: string;
    }>) => (
      <button
        type="button"
        disabled={disabled}
        onClick={onPress}
        data-testid={testID}
      >
        {children}
      </button>
    ),
    ConfigProvider: ({ children }: PropsWithChildren) => (
      <IntlProvider locale="en-US" onError={jest.fn()}>
        <>{children}</>
      </IntlProvider>
    ),
    Splash: Stack,
    SizableText: Stack,
    YStack: Stack,
  };
});

const app = jest.mocked(backgroundApiProxy.serviceApp);

beforeEach(() => jest.clearAllMocks());

afterEach(() => {
  clearDesktopIndexedDbStartupFault();
  jest.useRealTimers();
});

it('offers continuation before storage is ready and keeps the wallet gated when a retry fails', async () => {
  const initialCheck = Promise.withResolvers<string | undefined>();
  app.getInterruptedAppResetId.mockReturnValueOnce(initialCheck.promise);
  const resumeReset = jest
    .spyOn(app, 'resumeInterruptedAppReset')
    .mockRejectedValueOnce(new Error('Fixture cleanup failure'));
  render(
    <AppResetStartupGate>
      <div>Wallet content</div>
    </AppResetStartupGate>,
  );
  expect(screen.queryByText('Wallet content')).toBeNull();
  await act(async () => {
    initialCheck.resolve('fixture-operation');
  });
  const continueButton = await screen.findByTestId(
    'interrupted-reset-continue',
  );
  await act(async () => {
    fireEvent.click(continueButton);
  });
  expect(resumeReset).toHaveBeenCalledWith('fixture-operation');
  expect(screen.queryByText('Wallet content')).toBeNull();
  expect(continueButton).toHaveProperty('disabled', false);

  const retry = Promise.withResolvers<boolean>();
  resumeReset.mockReturnValueOnce(retry.promise);
  app.getInterruptedAppResetId.mockResolvedValueOnce(undefined);
  fireEvent.click(continueButton);
  expect(continueButton).toHaveProperty('disabled', true);
  expect(screen.queryByText('Wallet content')).toBeNull();
  await act(async () => {
    retry.resolve(false);
  });
  expect(screen.getByText('Wallet content')).toBeTruthy();
});

it('keeps the wallet gated while a cancellation restarts the renderer', async () => {
  app.getInterruptedAppResetId.mockResolvedValueOnce('fixture-operation');
  const cancelReset = jest
    .spyOn(app, 'cancelInterruptedAppReset')
    .mockResolvedValueOnce(true);
  render(
    <AppResetStartupGate>
      <div>Wallet content</div>
    </AppResetStartupGate>,
  );
  const cancel = await screen.findByTestId('interrupted-reset-cancel');
  await act(async () => {
    fireEvent.click(cancel);
  });
  expect(cancelReset).toHaveBeenCalledWith('fixture-operation');
  expect(screen.queryByText('Wallet content')).toBeNull();
  expect(cancel).toHaveProperty('disabled', true);
});

it('keeps recovery available if reading the initial reset state stalls', async () => {
  jest.useFakeTimers();
  const pending = Promise.withResolvers<string | undefined>();
  app.getInterruptedAppResetId.mockReturnValueOnce(pending.promise);
  render(
    <AppResetStartupGate>
      <div>Wallet content</div>
    </AppResetStartupGate>,
  );
  await act(async () => jest.advanceTimersByTimeAsync(5000));
  expect(getDesktopIndexedDbStartupFault()).toMatchObject({
    database: 'onekey-app-reset-control',
    category: 'timeout',
  });
  expect(screen.queryByText('Wallet content')).toBeNull();
  await act(async () => {
    pending.resolve('fixture-operation');
  });
  expect(getDesktopIndexedDbStartupFault()).toBeUndefined();
  expect(screen.getByTestId('interrupted-reset-continue')).toHaveProperty(
    'disabled',
    false,
  );
});
