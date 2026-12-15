/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, waitFor } from '@testing-library/react';

import { AppResetStartupGate } from './AppResetStartupGate';

const mockRead = jest.fn<Promise<string | undefined>, []>();
const mockContinue = jest.fn<Promise<boolean>, [string]>();
const mockCancel = jest.fn<Promise<boolean>, [string]>();
const mockReportWaiting = jest.fn<void, [boolean]>();
let mockIsDesktop = true;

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
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isDesktop() {
      return mockIsDesktop;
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
  globalThis.desktopApi = {
    ...previousApi,
    setBootResetPromptWaiting: mockReportWaiting,
  };
});
afterEach(() => {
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
    action.mockResolvedValue(false);
    const view = renderGate();
    const button = await view.findByTestId(`interrupted-reset-${decision}`);
    expect(view.queryByText('App content')).toBeNull();
    expect(mockReportWaiting.mock.calls).toEqual([[true]]);
    fireEvent.click(button);
    expect(await view.findByText('App content')).toBeTruthy();
    expect(action).toHaveBeenCalledWith('reset-fixture');
    expect(mockReportWaiting.mock.calls).toEqual([[true], [false]]);
  },
);

it('pauses on a failed read and resumes when the user retries', async () => {
  mockRead
    .mockRejectedValueOnce(new Error('read failure'))
    .mockResolvedValueOnce(undefined);
  const view = renderGate();
  const retry = await view.findByTestId('interrupted-reset-retry');
  expect(mockReportWaiting.mock.calls).toEqual([[true]]);
  fireEvent.click(retry);
  expect(await view.findByText('App content')).toBeTruthy();
  expect(mockRead).toHaveBeenCalledTimes(2);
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
});
