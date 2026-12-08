/** @jest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { IntlProvider } from 'react-intl';

import { privacyChainAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import enUS from '@onekeyhq/shared/src/locale/json/en_US.json';

import { SwapXmrPrivacyNotice } from './SwapXmrPrivacyNotice';

const mockRun = jest.fn();
const mockSyncAction = jest.fn(async () => undefined);
const mockTrigger = jest.fn();
let mockCanSend = true;
let mockConfirming = true;
let mockIsSource = true;
let mockSyncStatus: 'off' | 'accountPaused' | 'chainPaused' | 'on' = 'on';
let mockReducedMotion = false;

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({
      testID,
      children,
    }: {
      testID?: string;
      children: React.ReactNode;
    }) => <div data-testid={testID}>{children}</div>,
  },
  Easing: { linear: undefined },
  useAnimatedStyle: (style: () => object) => style(),
  useReducedMotion: () => mockReducedMotion,
  useSharedValue: (value: number) => ({ value }),
  withRepeat: (value: number) => value,
  withTiming: (value: number) => value,
}));
jest.mock('@onekeyhq/components', () => ({
  XStack: ({
    testID,
    children,
  }: {
    testID?: string;
    children: React.ReactNode;
  }) => <div data-testid={testID}>{children}</div>,
  Stack: () => <div />,
  SizableText: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
  Notice: ({
    testID,
    type,
    icon,
    title,
    action,
  }: {
    testID: string;
    type: string;
    icon?: string;
    title: string;
    action?: { primary: string; onPrimaryPress: () => void };
  }) => (
    <div data-testid={testID} data-type={type} data-icon={icon}>
      {title}
      {action ? (
        <button type="button" onClick={action.onPrimaryPress}>
          {action.primary}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboard: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { atom } = jest.requireActual<typeof import('jotai')>('jotai');
  const value = atom({ progress: {} as Record<string, object> });
  return { privacyChainAtom: { atom: () => value } };
});
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/privacyChainPool', () => ({
  withPrivacyChainPoolProvider: (component: unknown) => component,
}));
jest.mock('@onekeyhq/kit/src/hooks/useLocalWalletPool', () => ({
  useLocalWalletPool: () => ({
    isReady: true,
    isWalletSupported: true,
    enabled: mockSyncStatus === 'on' || mockSyncStatus === 'chainPaused',
    isSyncPaused:
      mockSyncStatus === 'accountPaused' || mockSyncStatus === 'chainPaused',
    pool: { source: 'localScan' },
  }),
}));
jest.mock('@onekeyhq/kit/src/components/LocalWalletPoolStatus', () => ({
  LocalWalletPoolStatus: (props: {
    accountId: string;
    presentation: string;
    renderEnableTrigger: (props: {
      onPress: () => Promise<void>;
      loading: boolean;
      disabled: boolean;
    }) => React.ReactNode;
  }) => {
    mockTrigger(props.accountId, props.presentation);
    return props.renderEnableTrigger({
      onPress: mockSyncAction,
      loading: false,
      disabled: false,
    });
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({
    run: mockRun,
    result: {
      scope: `xmr--0:fixture-account:${mockIsSource}`,
      state: {
        enabled: mockSyncStatus === 'on' || mockSyncStatus === 'chainPaused',
        paused: mockSyncStatus === 'accountPaused',
      },
      readiness: {
        status: mockSyncStatus === 'chainPaused' ? 'chainPaused' : undefined,
        canSend: mockCanSend,
        blocksLeft: mockCanSend ? 0 : 110,
      },
      balance: {
        spendable: '300000000000',
        frozen: [
          { reason: 'needsPassword', amountParsed: '0.5' },
          ...(mockConfirming
            ? [{ reason: 'confirming', amountParsed: '0.4' }]
            : []),
        ],
      },
    },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalWalletPoolStatus/LocalWalletPasswordAlert',
  () => ({
    LocalWalletPasswordAlert: ({ onVerified }: { onVerified: () => void }) => (
      <button type="button" onClick={onVerified}>
        Verify password
      </button>
    ),
  }),
);

function publishProgress(progress?: object) {
  getDefaultStore().set(privacyChainAtom.atom(), {
    progress: progress ? { 'xmr--0:fixture-account': progress } : {},
  } as never);
}

function renderNotice(onBalanceVerified = jest.fn()) {
  render(
    <IntlProvider locale="en" messages={enUS}>
      <SwapXmrPrivacyNotice
        accountId="fixture-account"
        networkId="xmr--0"
        fromAmount={mockIsSource ? '0.6' : undefined}
        onBalanceVerified={onBalanceVerified}
      />
    </IntlProvider>,
  );
  return onBalanceVerified;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockIsSource = true;
  mockSyncStatus = 'on';
  mockCanSend = true;
  mockReducedMotion = false;
  publishProgress();
});

it.each([true, false])(
  'keeps password verification available for spendable wallets (confirming: %s)',
  (confirming) => {
    mockCanSend = true;
    mockConfirming = confirming;
    const onBalanceVerified = renderNotice();
    expect(!!screen.queryByTestId('swap-xmr-privacy-notice')).toBe(confirming);
    fireEvent.click(screen.getByRole('button', { name: 'Verify password' }));
    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(onBalanceVerified).toHaveBeenCalledTimes(1);
  },
);

it('shows the sync requirement while the wallet cannot send', () => {
  mockCanSend = false;
  mockConfirming = true;
  renderNotice();
  expect(screen.getByTestId('swap-xmr-privacy-notice')).toBeTruthy();
  expect(screen.getByText(/110 blocks left/)).toBeTruthy();
  // Syncing is progress, shown with a spinning ring, not a warning.
  expect(screen.getByTestId('swap-xmr-syncing-ring')).toBeTruthy();
  expect(mockTrigger).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Verify password' })).toBeNull();
});

it('shows a still icon for the syncing state under reduced motion', () => {
  mockCanSend = false;
  mockReducedMotion = true;
  renderNotice();
  const notice = screen.getByTestId('swap-xmr-privacy-notice');
  expect(notice.getAttribute('data-type')).toBe('default');
  expect(notice.getAttribute('data-icon')).toBe('RefreshCwOutline');
  expect(screen.queryByTestId('swap-xmr-syncing-ring')).toBeNull();
});

it('follows the published scan progress between polls', async () => {
  mockCanSend = false;
  mockConfirming = true;
  renderNotice();
  expect(screen.getByText(/110 blocks left/)).toBeTruthy();
  const backfilling = {
    isBackfillComplete: false,
    backfillTargetHeight: 3000,
    tipLag: 0,
  };
  await act(async () => {
    publishProgress({ ...backfilling, backfillScannedHeight: 1000 });
  });
  expect(screen.getByText(/2,000 blocks left/)).toBeTruthy();
  await act(async () => {
    publishProgress({ ...backfilling, backfillScannedHeight: 2000 });
  });
  expect(screen.getByText(/1,000 blocks left/)).toBeTruthy();
  expect(mockRun).not.toHaveBeenCalled();
  // The poll decides readiness: a finished backfill asks again at once.
  await act(async () => {
    publishProgress({ ...backfilling, isBackfillComplete: true });
  });
  expect(mockRun).toHaveBeenCalledTimes(1);
});

it.each([
  { status: 'off', isSource: true, label: 'Enable', message: undefined },
  {
    status: 'accountPaused',
    isSource: true,
    label: 'Resume',
    message: undefined,
  },
  {
    status: 'off',
    isSource: false,
    label: 'Enable',
    message: 'Enable syncing to update your balance.',
  },
  {
    status: 'chainPaused',
    isSource: false,
    label: 'Resume',
    message: 'Syncing Paused',
  },
] as const)(
  'uses the Home sync action on Swap for $status',
  async ({ status, isSource, label, message }) => {
    mockSyncStatus = status;
    mockIsSource = isSource;
    renderNotice();
    expect(mockTrigger).toHaveBeenCalledWith('fixture-account', 'home');
    if (message) {
      expect(screen.getByText(message)).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(mockSyncAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockRun).toHaveBeenCalledTimes(1));
  },
);
