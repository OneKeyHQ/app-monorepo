/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enUS from '@onekeyhq/shared/src/locale/json/en_US.json';
import zhCN from '@onekeyhq/shared/src/locale/json/zh_CN.json';

import { SwapXmrPrivacyNotice } from './SwapXmrPrivacyNotice';

const mockRun = jest.fn();
const mockSyncAction = jest.fn(async () => undefined);
const mockTrigger = jest.fn();
let mockCanSend = true;
let mockConfirming = true;
let mockIsSource = true;
let mockSyncStatus: 'off' | 'accountPaused' | 'chainPaused' | 'on' = 'on';
let mockPanelSynced = false;

jest.mock('@onekeyhq/components', () => ({
  Notice: ({
    testID,
    title,
    action,
  }: {
    testID: string;
    title: string;
    action?: { primary: string; onPrimaryPress: () => void };
  }) => (
    <div data-testid={testID}>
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
jest.mock('./SwapSmoothReveal', () => ({
  SwapSmoothReveal: ({
    visible,
    children,
  }: {
    visible: boolean;
    children: React.ReactNode;
  }) => (visible ? children : null),
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboard: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/privacyChainPool', () => ({
  privacyChainPoolOwnerKey: () => 'fixture-owner',
  withPrivacyChainPoolProvider: (component: unknown) => component,
}));
jest.mock('@onekeyhq/kit/src/hooks/useTokenPrivacyStatus', () => ({
  useTokenPrivacyStatus: ({ ownerKey }: { ownerKey: string }) => {
    let state = mockSyncStatus === 'on' ? 'syncing' : 'stopped';
    if (mockPanelSynced) state = 'synced';
    return { state, detail: `1,000 / 3,000 for ${ownerKey}` };
  },
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalWalletPoolStatus/TokenPrivacyPanel',
  () => ({
    TokenPrivacyPanel: ({
      state,
      detail,
    }: {
      state: string;
      detail?: string;
    }) => (
      <div data-testid="token-privacy-panel" data-state={state}>
        {detail}
      </div>
    ),
  }),
);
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

function notice(onBalanceVerified?: () => void, locale: 'en' | 'zh-CN' = 'en') {
  return (
    <IntlProvider locale={locale} messages={locale === 'en' ? enUS : zhCN}>
      <SwapXmrPrivacyNotice
        accountId="fixture-account"
        networkId="xmr--0"
        fromAmount={mockIsSource ? '0.6' : undefined}
        onBalanceVerified={onBalanceVerified}
      />
    </IntlProvider>
  );
}

function renderNotice(onBalanceVerified = jest.fn()) {
  render(notice(onBalanceVerified));
  return onBalanceVerified;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockIsSource = true;
  mockSyncStatus = 'on';
  mockCanSend = true;
  mockPanelSynced = false;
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

it('updates the locked XMR amount and unlock time notice when the locale changes', () => {
  mockConfirming = true;
  const { rerender } = render(notice());
  const warning = () =>
    screen.getByTestId('swap-xmr-privacy-notice').textContent;
  expect(warning()).toBe(
    '0.4 XMR not yet spendable. Received funds and change unlock in about 20 minutes.',
  );
  rerender(notice(undefined, 'zh-CN'));
  expect(warning()).toBe(
    '0.4 XMR 暂不可用。收到的资金和找零约需 20 分钟解锁。',
  );
});

it('shows the wallet sync card while the wallet is still syncing', () => {
  mockCanSend = false;
  mockConfirming = true;
  renderNotice();
  // Syncing is progress: the token page's card, not a warning.
  const panel = screen.getByTestId('token-privacy-panel');
  expect(panel.getAttribute('data-state')).toBe('syncing');
  expect(screen.getByText('1,000 / 3,000 for fixture-owner')).toBeTruthy();
  expect(screen.queryByTestId('swap-xmr-privacy-notice')).toBeNull();
  expect(mockTrigger).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Verify password' })).toBeNull();
});

// Pausing and resuming change the one card in place: swapping it for a notice
// and back made the row jump between three shapes.
it('keeps the same sync card across pause and resume', () => {
  mockCanSend = false;
  const { rerender } = render(notice());
  const panel = screen.getByTestId('token-privacy-panel');
  expect(panel.getAttribute('data-state')).toBe('syncing');
  mockSyncStatus = 'accountPaused';
  rerender(notice());
  expect(screen.getByTestId('token-privacy-panel')).toBe(panel);
  expect(panel.getAttribute('data-state')).toBe('stopped');
  expect(screen.queryByTestId('swap-xmr-privacy-notice')).toBeNull();
  mockSyncStatus = 'on';
  rerender(notice());
  expect(screen.getByTestId('token-privacy-panel')).toBe(panel);
  expect(panel.getAttribute('data-state')).toBe('syncing');
});

// The card knows first: it leaves on its own, ahead of the next poll.
it('shows nothing once the card reads synced', () => {
  mockCanSend = false;
  mockPanelSynced = true;
  renderNotice();
  expect(screen.queryByTestId('token-privacy-panel')).toBeNull();
  expect(screen.queryByTestId('swap-xmr-privacy-notice')).toBeNull();
});

it.each([
  { status: 'off', isSource: true, label: 'Enable', message: undefined },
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
