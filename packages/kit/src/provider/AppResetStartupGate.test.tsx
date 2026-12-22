/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';

import { AppResetStartupGate } from './AppResetStartupGate';

const mockRead = jest.fn<Promise<string | undefined>, []>();
const mockContinue = jest.fn<Promise<boolean>, [string]>();
const mockCancel = jest.fn<Promise<boolean>, [string]>();
const mockReportWaiting = jest.fn<void, [boolean]>();
const mockRetryDeepLinkStartup = jest.fn<void, []>();
const mockOn = jest.fn<void, [EAppEventBusNames, () => void]>();
const mockOff = jest.fn<void, [EAppEventBusNames, () => void]>();
const mockLogError = jest.fn<void, [string]>();
let mockIsDesktop = true;
let mockIsExtension = false;

jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    disabled,
    onPress,
    testID,
  }: {
    children: ReactNode;
    disabled?: boolean;
    onPress: () => void;
    testID: string;
  }) => (
    <button
      type="button"
      data-testid={testID}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ),
  SizableText: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Splash: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  YStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/eventBus/appEventBusNames')
  >('@onekeyhq/shared/src/eventBus/appEventBusNames'),
  appEventBus: {
    get on() {
      return mockOn;
    },
    get off() {
      return mockOff;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      error: {
        get log() {
          return mockLogError;
        },
      },
    },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isDesktop() {
      return mockIsDesktop;
    },
    get isExtension() {
      return mockIsExtension;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: { getRuntimeProfile: async () => ({ kind: 'standard' }) },
}));
jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      getInterruptedAppResetId: () => mockRead(),
      resumeInterruptedAppReset: (id: string) => mockContinue(id),
      cancelInterruptedAppReset: (id: string) => mockCancel(id),
    },
  },
}));

const previousApi = globalThis.desktopApi;
beforeEach(() => {
  jest.resetAllMocks();
  mockIsDesktop = true;
  mockIsExtension = false;
  globalThis.desktopApi = {
    ...previousApi,
    setBootResetPromptWaiting: mockReportWaiting,
    retryAppResetDeepLinkStartup: mockRetryDeepLinkStartup,
  };
});
afterEach(() => {
  jest.restoreAllMocks();
  globalThis.desktopApi = previousApi;
});

function renderGate() {
  return render(
    <AppResetStartupGate>
      <div>App content</div>
    </AppResetStartupGate>,
  );
}

it.each(['continue', 'cancel'])(
  'reports the prompt until the user chooses %s',
  async (decision) => {
    mockRead
      .mockResolvedValueOnce('reset-fixture')
      .mockResolvedValueOnce(undefined);
    const action = decision === 'continue' ? mockContinue : mockCancel;
    const cleanup = Promise.withResolvers<boolean>();
    action.mockReturnValue(cleanup.promise);
    const view = renderGate();
    const button = await view.findByTestId(`interrupted-reset-${decision}`);
    expect(view.queryByText('App content')).toBeNull();
    expect(mockReportWaiting.mock.calls).toEqual([[true]]);
    fireEvent.click(button);
    expect(view.queryByText('App content')).toBeNull();
    expect(mockReportWaiting.mock.calls).toEqual([[true]]);
    await act(async () => cleanup.resolve(false));
    expect(await view.findByText('App content')).toBeTruthy();
    expect(action).toHaveBeenCalledWith('reset-fixture');
    expect(mockReportWaiting.mock.calls).toEqual([[true], [false]]);
  },
);

it('pauses on a failed read and resumes when the user retries', async () => {
  const read = Promise.withResolvers<undefined>();
  mockRead
    .mockRejectedValueOnce(new Error('read failure'))
    .mockReturnValueOnce(read.promise);
  const view = renderGate();
  const retry = await view.findByTestId('interrupted-reset-retry');
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  expect(mockRetryDeepLinkStartup).not.toHaveBeenCalled();
  fireEvent.click(retry);
  expect(view.queryByText('App content')).toBeNull();
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  await act(async () => read.resolve(undefined));
  expect(await view.findByText('App content')).toBeTruthy();
  expect(mockRead).toHaveBeenCalledTimes(2);
  expect(mockRetryDeepLinkStartup).toHaveBeenCalledTimes(1);
  expect(mockReportWaiting.mock.calls).toEqual([[true], [false]]);
});

it('offers the reset decision after isolation times out and retries cancellation', async () => {
  const startupCheck = Promise.withResolvers<string>();
  mockRead
    .mockReturnValueOnce(startupCheck.promise)
    .mockResolvedValueOnce(undefined);
  const isolation = Promise.withResolvers<boolean>();
  mockCancel
    .mockRejectedValueOnce(
      new DOMException('Isolation timed out', 'TimeoutError'),
    )
    .mockReturnValueOnce(isolation.promise);
  const view = renderGate();
  expect(view.queryByTestId('interrupted-reset-cancel')).toBeNull();
  expect(view.queryByText('App content')).toBeNull();
  await act(async () => startupCheck.resolve('reset-fixture'));
  const cancel = await view.findByTestId('interrupted-reset-cancel');
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  await act(async () => fireEvent.click(cancel));
  expect(cancel).toHaveProperty('disabled', false);
  expect(view.queryByText('App content')).toBeNull();
  fireEvent.click(cancel);
  expect(cancel).toHaveProperty('disabled', true);
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  await act(async () => isolation.resolve(false));
  expect(await view.findByText('App content')).toBeTruthy();
  expect(mockCancel.mock.calls).toEqual([['reset-fixture'], ['reset-fixture']]);
  expect(mockReportWaiting.mock.calls).toEqual([[true], [false]]);
});

it('stays paused after cleanup fails, during retry, and until the restart replaces the document', async () => {
  mockRead.mockResolvedValueOnce('reset-fixture');
  const retry = Promise.withResolvers<boolean>();
  mockContinue
    .mockRejectedValueOnce(new Error('cleanup failure'))
    .mockReturnValueOnce(retry.promise);
  const view = renderGate();
  const next = await view.findByTestId('interrupted-reset-continue');
  await act(async () => fireEvent.click(next));
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  fireEvent.click(next);
  await act(async () => retry.resolve(true));
  expect(mockContinue).toHaveBeenCalledTimes(2);
  expect(view.queryByText('App content')).toBeNull();
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  view.unmount();
  expect(mockReportWaiting.mock.calls).toEqual([[true], [false]]);
});

it('allows the reset prompt to work through an older desktop bridge', async () => {
  globalThis.desktopApi = { ...previousApi };
  mockRead
    .mockResolvedValueOnce('reset-fixture')
    .mockResolvedValueOnce(undefined);
  mockCancel.mockResolvedValue(false);
  const view = renderGate();
  fireEvent.click(await view.findByTestId('interrupted-reset-cancel'));
  expect(await view.findByText('App content')).toBeTruthy();
});

it('does not report the waiting prompt from other platforms', async () => {
  mockIsDesktop = false;
  mockRead.mockResolvedValue('reset-fixture');
  const view = renderGate();
  await waitFor(() =>
    expect(view.getByTestId('interrupted-reset-continue')).toBeTruthy(),
  );
  expect(mockReportWaiting).not.toHaveBeenCalled();
  expect(mockOn).not.toHaveBeenCalled();
});

it.each([
  ['both succeed', false, false, []],
  [
    'localStorage fails',
    true,
    false,
    [['Extension localStorage.clear() failed']],
  ],
  [
    'sessionStorage fails',
    false,
    true,
    [['Extension sessionStorage.clear() failed']],
  ],
  [
    'both fail',
    true,
    true,
    [
      ['Extension localStorage.clear() failed'],
      ['Extension sessionStorage.clear() failed'],
    ],
  ],
])(
  'clears extension page storage and logs failures when %s',
  async (_scenario, localFails, sessionFails, expectedLogs) => {
    mockIsDesktop = false;
    mockIsExtension = true;
    mockRead.mockResolvedValue(undefined);

    const { localStorage, sessionStorage } = globalThis;
    const clearLocalStorage = localStorage.clear.bind(localStorage);
    const clearSessionStorage = sessionStorage.clear.bind(sessionStorage);
    const fail = () => {
      throw new DOMException('storage failure fixture', 'SecurityError');
    };
    const clear = jest
      .spyOn(Storage.prototype, 'clear')
      .mockImplementationOnce(localFails ? fail : clearLocalStorage)
      .mockImplementationOnce(sessionFails ? fail : clearSessionStorage);
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const view = renderGate();
    expect(await view.findByText('App content')).toBeTruthy();
    expect(mockOn.mock.calls).toEqual([
      [EAppEventBusNames.ClearStorageOnExtension, expect.any(Function)],
    ]);
    const [[event, clearStorage]] = mockOn.mock.calls;
    clearStorage();

    expect(clear).toHaveBeenCalledTimes(2);
    expect(clear.mock.contexts[0]).toBe(localStorage);
    expect(clear.mock.contexts[1]).toBe(sessionStorage);
    expect(mockLogError.mock.calls).toEqual(expectedLogs);
    expect(consoleError).not.toHaveBeenCalled();

    view.unmount();
    expect(mockOff.mock.calls).toEqual([[event, clearStorage]]);
  },
);

it('keeps the watchdog paused through a failed cleanup, a retry and then reload', async () => {
  mockRead.mockResolvedValue('reset-fixture');
  const retry = Promise.withResolvers<boolean>();
  mockContinue
    .mockRejectedValueOnce(new Error('cleanup failed'))
    .mockReturnValueOnce(retry.promise);
  const view = renderGate();
  const button = await view.findByTestId('interrupted-reset-continue');
  await act(async () => fireEvent.click(button));
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  fireEvent.click(button);
  await act(async () => retry.resolve(true));
  expect(view.queryByText('App content')).toBeNull();
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  view.unmount();
  expect(mockReportWaiting.mock.calls).toEqual([[true], [false]]);
});
