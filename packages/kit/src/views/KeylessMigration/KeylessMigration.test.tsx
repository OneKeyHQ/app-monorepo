import type { ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import {
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationAccountOption,
  type IKeylessMigrationPlan,
} from '@onekeyhq/shared/types/keylessMigration';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { KeylessMigrationPreviewPage } from './KeylessMigrationPreviewPage';
import { KeylessMigrationSourceAccountsPage } from './KeylessMigrationSourceAccountsPage';
import { KeylessMigrationTargetAccountPage } from './KeylessMigrationTargetAccountPage';
import { KeylessMigrationTargetSetupPage } from './KeylessMigrationTargetSetupPage';
import { KeylessSunsetHomeBanner } from './KeylessSunsetHomeBanner';

const mockPush = jest.fn();
const mockPushModal = jest.fn();
const mockNavigate = jest.fn();
const mockPop = jest.fn();
const mockPopStack = jest.fn();
const mockLoginOneKeyId = jest.fn(async () => undefined);
const mockCopyText = jest.fn();
const mockDialogConfirm = jest.fn();
const mockDialogShow = jest.fn();

const mockState = {
  isKeylessSunset: true,
  sunsetPhase: EKeylessSunsetPhase.RecoveryOnly,
  activeWalletId: 'hd-keyless-1',
  wallets: [] as Array<{
    id: string;
    name: string;
    backuped?: boolean;
    deprecated?: boolean;
  }>,
  accountOptionsByWalletId: {} as Record<
    string,
    IKeylessMigrationAccountOption[]
  >,
  plan: undefined as IKeylessMigrationPlan | undefined,
  routeParams: {} as Record<string, unknown>,
};

jest.mock('react-native', () => ({
  StyleSheet: {
    flatten: (style: unknown) => style,
  },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'zh-CN',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: mockState.routeParams }),
  useFocusEffect: (cb: () => void) => {
    const React = require('react') as typeof import('react');
    React.useEffect(() => {
      cb();
    }, [cb]);
  },
}));

jest.mock('@onekeyhq/components', () => {
  const React = require('react') as typeof import('react');
  const createEl = (
    tag: string,
    props: Record<string, unknown>,
    ...children: ReactNode[]
  ): ReactNode => React.createElement(tag, props, ...children);
  const Page = ({ children }: { children?: ReactNode }) =>
    createEl('View', {}, children);
  Page.Header = ({
    title,
    headerRight,
  }: {
    title?: string;
    headerRight?: () => ReactNode;
  }) => createEl('View', {}, createEl('Text', {}, title), headerRight?.());
  Page.Body = ({ children }: { children?: ReactNode }) =>
    createEl('View', {}, children);
  Page.Footer = ({ children }: { children?: ReactNode }) =>
    createEl('View', {}, children);

  return {
    Page,
    ScrollView: ({ children }: { children?: ReactNode }) =>
      createEl('View', {}, children),
    YStack: ({ children, testID }: { children?: ReactNode; testID?: string }) =>
      createEl('View', { testID }, children),
    XStack: ({
      children,
      testID,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) => createEl('View', { testID, onPress }, children),
    Stack: ({ children }: { children?: ReactNode }) =>
      createEl('View', {}, children),
    SizableText: ({ children }: { children?: ReactNode }) =>
      createEl('Text', {}, children),
    Badge: ({ children }: { children?: ReactNode }) =>
      createEl('Text', {}, children),
    Icon: () => createEl('View', {}),
    Spinner: () => createEl('View', { testID: 'spinner' }),
    Button: ({
      children,
      onPress,
      testID,
      disabled,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
      disabled?: boolean;
    }) =>
      createEl(
        'View',
        { testID, onPress: disabled ? undefined : onPress },
        createEl('Text', {}, children),
      ),
    Dialog: {
      confirm: (...args: unknown[]) => {
        mockDialogConfirm(...args);
        return { close: jest.fn(async () => undefined) };
      },
      show: (...args: unknown[]) => {
        mockDialogShow(...args);
        return { close: jest.fn(async () => undefined) };
      },
    },
    Toast: {
      success: jest.fn(),
      error: jest.fn(),
      message: jest.fn(),
    },
    useClipboard: () => ({
      copyText: mockCopyText,
    }),
  };
});

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    push: mockPush,
    pushModal: mockPushModal,
    navigate: mockNavigate,
    pop: mockPop,
    popStack: mockPopStack,
  }),
}));

jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    loginOneKeyId: mockLoginOneKeyId,
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/components/KeylessWallet/useKeylessWallet',
  () => ({
    useKeylessWalletIsSunset: () => mockState.isKeylessSunset,
    useKeylessSunsetConfig: () => ({
      phase: mockState.sunsetPhase,
      sunsetTimestamp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    }),
  }),
);

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      wallet: { id: mockState.activeWalletId },
    },
  }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/keyless', () => ({
  useKeylessMigrationProgressAtom: () => [
    {
      phase: EKeylessMigrationPhase.Idle,
      scanScannedCount: 0,
      scanTotalCount: 0,
      totalCount: 0,
      completedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      skippedCount: 0,
      items: [],
    },
  ],
}));

const mockScanSourceWalletAssets = jest.fn<Promise<unknown>, unknown[]>();
const mockBuildMigrationPlan = jest.fn<Promise<unknown>, unknown[]>();
const mockGetMigrationPlan = jest.fn<
  Promise<IKeylessMigrationPlan | undefined>,
  unknown[]
>();
const mockCancelScan = jest.fn(async () => undefined);
const mockIsPrimeLoggedIn = jest.fn(async () => true);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePrime: {
      isLoggedIn: () => mockIsPrimeLoggedIn(),
    },
    serviceKeylessMigration: {
      getEligibleTargetWallets: jest.fn(async () => mockState.wallets),
      getWalletAccountOptions: jest.fn(
        async ({ walletId }: { walletId: string }) =>
          mockState.accountOptionsByWalletId[walletId] ?? [],
      ),
      scanSourceWalletAssets: (...args: unknown[]) =>
        mockScanSourceWalletAssets(...args),
      buildMigrationPlan: (...args: unknown[]) =>
        mockBuildMigrationPlan(...args),
      getMigrationPlan: (...args: unknown[]) => mockGetMigrationPlan(...args),
      cancelScan: () => mockCancelScan(),
    },
  },
}));

describe('KeylessMigration UI flows', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.isKeylessSunset = true;
    mockState.sunsetPhase = EKeylessSunsetPhase.RecoveryOnly;
    mockState.activeWalletId = 'hd-keyless-1';
    mockState.wallets = [];
    mockState.accountOptionsByWalletId = {};
    mockState.plan = undefined;
    mockState.routeParams = {};
  });

  it('renders sunset home banner for active Keyless wallet and triggers 1-click OneKey ID login when logged out', async () => {
    mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
    const { getByTestId } = render(<KeylessSunsetHomeBanner />);
    expect(getByTestId('keyless-sunset-home-banner')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId('keyless-sunset-home-banner-cta'));
    });

    expect(mockLoginOneKeyId).toHaveBeenCalledTimes(1);
    expect(mockPushModal).toHaveBeenCalledTimes(1);
  });

  it('allows multi-selecting source Keyless accounts in Step 1 and pushes selected IDs to Step 2', async () => {
    mockState.routeParams = { sourceWalletId: 'hd-keyless-1' };
    mockState.accountOptionsByWalletId['hd-keyless-1'] = [
      {
        id: 'hd-keyless-1--0',
        name: 'Account #1',
        addressPreview: '0x1111111111111111111111111111111111111111',
        existingNetworkCount: 3,
        isIndexedAccount: true,
      },
      {
        id: 'hd-keyless-1--1',
        name: 'Account #2',
        addressPreview: '0x2222222222222222222222222222222222222222',
        existingNetworkCount: 1,
        isIndexedAccount: true,
      },
    ];

    const view = render(<KeylessMigrationSourceAccountsPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-source-account-hd-keyless-1--0'),
      ).toBeTruthy();
      expect(
        view.getByTestId('keyless-migration-source-account-hd-keyless-1--1'),
      ).toBeTruthy();
    });

    // Uncheck Account #2, keep Account #1 selected
    fireEvent.press(
      view.getByTestId('keyless-migration-source-account-hd-keyless-1--1'),
    );
    fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));

    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetSetup', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
    });
  });

  it('enforces software wallet backup gate in Step 2 and opens onboarding to add wallets', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
    };
    mockState.wallets = [{ id: 'hd-keyless-1', name: 'Keyless' }];

    const emptyView = render(<KeylessMigrationTargetSetupPage />);
    await waitFor(() => {
      expect(
        emptyView.getByTestId('keyless-migration-empty-target-wallets'),
      ).toBeTruthy();
      expect(
        emptyView.getByTestId('keyless-migration-add-wallet-onboarding-btn'),
      ).toBeTruthy();
    });

    fireEvent.press(
      emptyView.getByTestId('keyless-migration-add-wallet-onboarding-btn'),
    );
    expect(mockNavigate).toHaveBeenCalledTimes(1);

    mockState.wallets = [
      { id: 'hd-keyless-1', name: 'Keyless', backuped: true },
      { id: 'hd-unbacked', name: 'Unbacked HD', backuped: false },
      { id: 'hd-2', name: 'Backed Up HD', backuped: true },
    ];
    const listView = render(<KeylessMigrationTargetSetupPage />);
    await waitFor(() => {
      expect(
        listView.getByTestId('keyless-migration-backup-wallet-hd-unbacked'),
      ).toBeTruthy();
      expect(
        listView.getByTestId('keyless-migration-target-wallet-hd-2'),
      ).toBeTruthy();
    });

    // Attempting to select unbacked wallet does not switch away from backed-up hd-2
    fireEvent.press(
      listView.getByTestId('keyless-migration-target-wallet-hd-unbacked'),
    );
    fireEvent.press(listView.getByTestId('keyless-migration-step2-next-btn'));

    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetAccount', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetWalletName: 'Backed Up HD',
    });
  });

  it('selects a receiving account in Step 3 and scans selected source accounts', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetWalletName: 'Backed Up HD',
    };
    mockState.accountOptionsByWalletId['hd-2'] = [
      {
        id: 'hd-2--0',
        name: 'Account #1',
        existingNetworkCount: 2,
        isIndexedAccount: true,
      },
      {
        id: 'hd-2--1',
        name: 'Account #2',
        existingNetworkCount: 1,
        isIndexedAccount: true,
      },
    ];
    mockScanSourceWalletAssets.mockResolvedValueOnce({
      sourceWalletId: 'hd-keyless-1',
      sourceWalletName: 'Keyless',
      assets: [],
      nonDirectHoldings: {
        defiFiatValue: '0',
        defiPositionCount: 0,
        perpsEquityUsd: '0',
        nftCount: 0,
        hasAny: false,
      },
      totalFiatValue: '0',
      scannedAt: Date.now(),
    });
    mockBuildMigrationPlan.mockResolvedValueOnce({
      planId: 'plan-step3',
      targetIndexedAccountId: 'hd-2--1',
    });

    const view = render(<KeylessMigrationTargetAccountPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-target-account-hd-2--1'),
      ).toBeTruthy();
    });

    fireEvent.press(
      view.getByTestId('keyless-migration-target-account-hd-2--1'),
    );
    await act(async () => {
      fireEvent.press(view.getByTestId('keyless-migration-start-scan-btn'));
    });

    expect(mockScanSourceWalletAssets).toHaveBeenCalledWith({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
    });
    expect(mockBuildMigrationPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        targetIndexedAccountId: 'hd-2--1',
      }),
    );
    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationPreview', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      planId: 'plan-step3',
    });
  });

  it('renders emergency gas two-stage dialog and native gas secondary confirmation dialog on preview page', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      planId: 'plan-1',
    };

    const samplePlan: IKeylessMigrationPlan = {
      planId: 'plan-1',
      sourceWalletId: 'hd-keyless-1',
      sourceWalletName: 'My Keyless',
      targetWalletId: 'hd-2',
      targetWalletName: 'My HD Wallet',
      requiresOneKeyIdLoginForSubsidy: true,
      hasNativeGasItems: true,
      hasNonNativeTokenItems: true,
      totalItemCount: 2,
      readyItemCount: 1,
      insufficientGasChainCount: 1,
      unsupportedChainCount: 0,
      totalFiatValue: '1600.00',
      createdAt: Date.now(),
      nonDirectHoldings: {
        defiFiatValue: '50.00',
        defiPositionCount: 1,
        perpsEquityUsd: '0.00',
        nftCount: 2,
        hasAny: true,
      },
      items: [],
      chains: [
        {
          groupKey: 'evm--1::acc1',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          sourceAccountId: 'acc1',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xKeylessEmergencyAddr',
          targetAddress: '0xTargetAddr',
          nativeSymbol: 'ETH',
          nativeBalance: '0.0001',
          estimatedTotalGasNative: '0.005',
          usesSubsidy: false,
          insufficientGas: true,
          requiredEmergencyNativeGasAmount: '0.0057',
          unsupportedTarget: false,
          items: [
            {
              id: 'usdt',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xKeylessEmergencyAddr',
              tokenAddress: '0xusdt',
              symbol: 'USDT',
              name: 'Tether USD',
              decimals: 6,
              balance: '100',
              balanceParsed: '100',
              fiatValue: '100',
              isNative: false,
              isNativeMaxSweep: false,
              status: EKeylessMigrationItemStatus.InsufficientGas,
              payer: 'user',
              requiredEmergencyNativeGasAmount: '0.0057',
            },
            {
              id: 'eth',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xKeylessEmergencyAddr',
              tokenAddress: '',
              symbol: 'ETH',
              name: 'Ethereum',
              decimals: 18,
              balance: '0.5',
              balanceParsed: '0.5',
              fiatValue: '1500',
              isNative: true,
              isNativeMaxSweep: true,
              status: EKeylessMigrationItemStatus.Ready,
              payer: 'user',
            },
          ],
        },
      ],
    };

    mockGetMigrationPlan.mockResolvedValueOnce(samplePlan);

    const view = render(<KeylessMigrationPreviewPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-login-subsidy-card'),
      ).toBeTruthy();
      expect(
        view.getByTestId('keyless-migration-non-direct-holdings-card'),
      ).toBeTruthy();
      expect(view.getByTestId('keyless-emergency-gas-btn-evm--1')).toBeTruthy();
    });

    // Click emergency gas button -> stage 1 warning dialog opens.
    fireEvent.press(view.getByTestId('keyless-emergency-gas-btn-evm--1'));
    expect(mockDialogConfirm).toHaveBeenCalledTimes(1);

    // Confirm stage 1 -> stage 2 controlled address dialog opens.
    const stage1Args = mockDialogConfirm.mock.calls[0][0] as {
      onConfirm?: () => void;
    };
    act(() => {
      stage1Args.onConfirm?.();
    });
    expect(mockDialogShow).toHaveBeenCalledTimes(1);

    // Click confirm transfer -> native gas secondary confirmation dialog opens.
    fireEvent.press(view.getByTestId('keyless-migration-confirm-transfer-btn'));
    expect(mockDialogShow).toHaveBeenCalledTimes(2);
  });
});
