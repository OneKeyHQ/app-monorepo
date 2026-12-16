/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EApproveType } from '@onekeyhq/shared/types/staking';

import {
  depositTaskRegistry,
  getDepositTaskOwnerKey,
} from '../../earnDepositTask/registry';
import { useUniversalStake } from '../../hooks/useUniversalHooks';
import { UniversalStake } from '../UniversalStake';

const mockValidate = jest.fn<Promise<void>, unknown[]>();
const mockEstimate = jest.fn<
  Promise<{ coverFeeSeconds: number; feeFiatValue: string } | undefined>,
  unknown[]
>();
const mockBuild = jest.fn<
  Promise<{ tx: { to: string } | null; orderId: string }>,
  unknown[]
>();
const mockOrderDialog = jest.fn<
  Promise<{ status: string } | void>,
  unknown[]
>();
const mockSign = jest.fn<
  Promise<void>,
  [
    {
      onBeforeSend?: () => void | Promise<void>;
      onSuccess?: (data: { decodedTx: { txid: string } }[]) => void;
    },
  ]
>();
const mockFeeAlert = jest.fn<
  void,
  [
    {
      onConfirm: (dialog: { close: () => Promise<void> }) => Promise<void>;
      onClose: () => void;
    },
  ]
>();
let mockPress: () => Promise<void>;
let mockAllowance = '10';
const mockReadAllowance = jest.fn<
  Promise<{ allowanceParsed: string }>,
  unknown[]
>();
const mockTrackAllowance = jest.fn();

jest.mock('../EarnFooterFade', () => ({
  EarnFooterFade: ({ children }: PropsWithChildren) => <>{children}</>,
}));
jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => false,
  Easing: { bezierFn: () => (value: number) => value },
}));
jest.mock('@onekeyhq/kit/src/components/HyperlinkText', () => ({
  FormatHyperlinkText: ({ children }: PropsWithChildren) => <>{children}</>,
}));
jest.mock('./EarnFormSummary', () => ({
  ...jest.requireActual<typeof import('./EarnFormSummary')>(
    './EarnFormSummary',
  ),
  EarnFormSummary: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision', () => ({
  useEarnSelectorRevision: () => ({ isCurrent: () => true }),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout');
  return {
    ...actual,
    // The components mock has no useMedia; every window here is wide
    useIsEarnDesktopDesign: actual.isEarnDesktopDesignPlatform,
  };
});
// The ways row (WAYS-01) belongs to its own unit: here it is a state the
// form reads, idle unless a test sets it
const mockWaysState: {
  visible: boolean;
  active: boolean;
  phase: string;
  purpose: string;
  button?: { label: string; loading?: boolean; disabled?: boolean };
  run: jest.Mock;
} = {
  visible: false,
  active: false,
  phase: 'idle',
  purpose: 'fee',
  run: jest.fn(),
};
const mockFeeShortfall = { isFeeShort: false, refresh: jest.fn() };
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
  >('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils'),
  EarnFeeShortReason: ({
    children,
  }: {
    children?: import('react').ReactNode;
  }) => <span>{children}</span>,
  EarnWaysFundingValue: () => null,
  EarnWaysRow: () => <div data-testid="earn-ways-row" />,
  useEarnFeeShortReason: () => 'fee-short-reason',
  useEarnFeeShortfall: () => mockFeeShortfall,
  useEarnWays: () => mockWaysState,
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Stack: Box,
    YStack: Box,
    XStack: Box,
    Notice: Box,
    NoticeGroup: Box,
    Divider: Box,
    HeightTransition: Box,
    Icon: Box,
    IconButton: Box,
    Image: Box,
    NumberSizeableText: Box,
    SizableText: Box,
    Skeleton: { BodyMd: () => null, BodyLg: () => null },
    Page: {
      FooterActions: ({
        confirmButtonProps,
      }: {
        confirmButtonProps: {
          onPress: () => Promise<void>;
          loading: boolean;
          disabled: boolean;
        };
      }) => {
        mockPress = confirmButtonProps.onPress;
        return (
          <button
            type="button"
            disabled={confirmButtonProps.disabled || confirmButtonProps.loading}
          >
            Deposit
          </button>
        );
      },
    },
    useIsKeyboardShown: () => false,
  };
});
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  Keyboard: { dismiss: jest.fn() },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccount: () => ({ address: 'account' }),
      getAccountAddressForApi: async () => 'account',
    },
    serviceStaking: {
      checkAmount: () => ({ code: 0 }),
      getTransactionConfirmation: () => undefined,
      assertEarnApproval: (...args: unknown[]) => mockValidate(...args),
      fetchTokenAllowance: (...args: unknown[]) => mockReadAllowance(...args),
      estimateFee: (...args: unknown[]) => mockEstimate(...args),
      buildStakeTransaction: (...args: unknown[]) => mockBuild(...args),
      buildInternalDappTx: () => ({ from: 'account', to: 'staking-contract' }),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: mockSign }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({ current: {} }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnActions: () => ({ current: {} }),
}));
// The phone panel ships off here: the desktop rules
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => false,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('@onekeyhq/kit/src/utils/botWalletAccountUtils', () => ({
  isAccountIdDeactivatedBotWallet: () => false,
}));
jest.mock('@onekeyhq/kit/src/utils/botWalletWarningDialog', () => ({}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: async () => EOnChainHistoryTxStatus.Success,
}));
// The in-app keypad is native only, so these renders never show it
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypad: () => null,
  AmountKeypadPanel: () => null,
  AmountKeypadShortcut: () => null,
  AmountRejectShake: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus',
  () => ({ useAmountInputFocus: () => ({}) }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/EarnAprSuffixText',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/showProtocolListDialog',
  () => ({}),
);
jest.mock('../../hooks/useEarnPermitApprove', () => ({
  useEarnPermitApprove: () => ({}),
}));
jest.mock('../../hooks/useEarnSignMessageWithoutVerify', () => ({
  useEarnSignMessageWithoutVerify: () => undefined,
}));
jest.mock('../../hooks/usePendleLayoutState', () => ({
  usePendleLayoutState: () => ({}),
}));
jest.mock('../../hooks/useQuoteRefresh', () => ({
  useQuoteRefresh: () => ({}),
}));
jest.mock('../../hooks/useUtilsHooks', () => ({
  useTrackTokenAllowance: () => ({
    allowance: mockAllowance,
    fetchAllowanceResponse: mockReadAllowance,
    trackAllowance: mockTrackAllowance,
  }),
}));
jest.mock('../StakingAmountInput', () => ({
  useEarnAmountBoxCarry: () => null,
  StakingAmountInput: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <input
      aria-label="amount"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  useOnBlurAmountValue: () => undefined,
}));
jest.mock('../EstimateNetworkFee', () => ({
  ...jest.requireActual<typeof import('../EstimateNetworkFee')>(
    '../EstimateNetworkFee',
  ),
  EstimateNetworkFee: () => null,
  useShowStakeEstimateGasAlert: () => mockFeeAlert,
}));
jest.mock('../EarnRiskWarningDialog', () => ({
  showEarnRiskWarningDialog: () => true,
}));
jest.mock('../ServerExecutedOrderDialog', () => ({
  showServerExecutedOrderDialog: (...args: unknown[]) =>
    mockOrderDialog(...args),
}));
jest.mock('../ClaimConversionDialog', () => ({}));
jest.mock('../StakeProgress', () => ({
  EStakeProgressStep: { approve: 1 },
  StakeProgress: () => null,
  StakeTaskProgress: () => null,
}));
jest.mock('../TradeOrBuy', () => ({ TradeOrBuy: () => null }));
jest.mock('../ManagePageV2ReceiveInput', () => ({
  ManagePageV2ReceiveInput: () => null,
}));
jest.mock('../ProtocolDisplayShared', () => ({}));
jest.mock('../ProtocolDetails/PendleSharedComponents', () => ({
  usePendleTransactionDetails: () => [],
}));
jest.mock('../ProtocolDetails/EarnValidatorSelect', () => ({}));
jest.mock('../ProtocolDetails/EarnPlatformBonusSection', () => ({}));
jest.mock('../ProtocolDetails/EarnActionIcon', () => ({}));
jest.mock('../ProtocolDetails/EarnTooltip', () => ({}));
jest.mock('../ProtocolDetails/EarnText', () => ({}));
jest.mock('../BtcFeeRateInput', () => ({}));
jest.mock('../CalculationList', () => ({}));

const accountId = 'account';
const networkId = 'evm--56';
const token = {
  uniqueKey: 'usdt',
  symbol: 'USDT',
  name: 'Tether',
  decimals: 18,
  address: '0x55d398326f99059ff775485246999027b3197955',
  isNative: false,
  logoURI: '',
  totalSupply: '0',
  riskLevel: 0,
  coingeckoId: 'tether',
  networkId,
};
const spenderAddress = '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae';

function StakeForm({ provider }: { provider: string }) {
  const stake = useUniversalStake({ accountId, networkId });
  return (
    <UniversalStake
      accountId={accountId}
      networkId={networkId}
      balance="10"
      decimals={18}
      tokenSymbol="USDT"
      providerName={provider}
      transactionInputTokenAddress={token.address}
      tokenInfo={{
        token,
        balanceParsed: '10',
        price: '1',
        accountId,
        networkId,
        provider,
        vault: spenderAddress,
      }}
      protocolInfo={{
        stakeTag: '',
        earnAccount: {
          accountId,
          networkId,
          accountAddress: 'account',
          account: {
            id: accountId,
            name: 'Account',
            type: undefined,
            path: '',
            coinType: '60',
            impl: 'evm',
            pub: '',
            address: 'account',
            addressDetail: {
              isValid: true,
              networkId,
              address: 'account',
              baseAddress: 'account',
              normalizedAddress: 'account',
              displayAddress: 'account',
              allowEmptyAddress: false,
            },
          },
        },
        provider,
        networkId,
        symbol: 'USDT',
        vault: spenderAddress,
        providerDetail: { name: provider, logoURI: '' },
      }}
      approveType={EApproveType.Legacy}
      approveTarget={{ accountId, networkId, spenderAddress, token }}
      onConfirm={(action, isActionCurrent) =>
        stake({
          ...action,
          provider,
          symbol: 'USDT',
          protocolVault: spenderAddress,
          inputTokenAddress: token.address,
          inputToken: token,
          isActionCurrent,
        })
      }
    />
  );
}

const renderedProviders = new Set<string>();

async function enterAmount(provider = 'Unitas') {
  renderedProviders.add(provider);
  render(<StakeForm provider={provider} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '1' } });
  await waitFor(() =>
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  mockAllowance = '10';
  mockReadAllowance.mockResolvedValue({ allowanceParsed: '10' });
  mockBuild.mockResolvedValue({ tx: null, orderId: 'order-1' });
  mockOrderDialog.mockResolvedValue({ status: 'success' });
  mockSign.mockResolvedValue(undefined);
});

// An unfinished deposit task stays in the shared registry after its form
// unmounts, and the next form for that vault would resume it. Unmount first so
// the form hands its task to the registry, then drop it.
afterEach(() => {
  cleanup();
  renderedProviders.forEach((provider) => {
    const ownerKey = getDepositTaskOwnerKey({
      accountId,
      accountAddress: 'account',
      networkId,
      provider,
      vault: spenderAddress,
    });
    const entry = depositTaskRegistry.find(ownerKey);
    if (entry) depositTaskRegistry.release(ownerKey, entry.token);
  });
  renderedProviders.clear();
});

const defaultIsNative = platformEnv.isNative;

// Web checks a direct deposit's approval and precision scopes live; native
// captures them when the deposit starts. Both windows are wide, so only the
// platform picks the path.
describe.each([
  { platform: 'web', isNative: false },
  { platform: 'native', isNative: true },
])('on $platform', ({ isNative }) => {
  beforeAll(() => {
    platformEnv.isNative = isNative;
  });
  afterAll(() => {
    platformEnv.isNative = defaultIsNative;
  });

  it('builds one Unitas order for repeated presses before validation and while the order dialog is open', async () => {
    let validate!: () => void;
    let close!: () => void;
    mockValidate.mockReturnValue(
      new Promise<void>((resolve) => {
        validate = resolve;
      }),
    );
    mockOrderDialog.mockReturnValue(
      new Promise<void>((resolve) => {
        close = resolve;
      }),
    );
    await enterAmount();
    const press = mockPress;
    let first!: Promise<void>;
    act(() => {
      first = press();
      void press();
    });
    expect(mockBuild).not.toHaveBeenCalled();
    await act(async () => {
      validate();
    });
    expect(mockBuild).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'Unitas', amount: '1' }),
    );
    await act(async () => {
      const repeated = press();
      close();
      await repeated;
      await first;
    });
    expect(mockBuild).toHaveBeenCalledTimes(1);
    expect(mockValidate).toHaveBeenCalledTimes(1);
    expect(mockOrderDialog).toHaveBeenCalledTimes(1);
    expect(mockSign).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '1' } });
    await waitFor(() =>
      expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    await act(async () => {
      await mockPress();
    });
    expect(mockBuild).toHaveBeenCalledTimes(2);
  });

  it('allows another attempt after approval validation rejects', async () => {
    mockValidate.mockRejectedValueOnce(new Error('invalid approval'));
    await enterAmount();
    await act(async () => {
      await expect(mockPress()).rejects.toThrow('invalid approval');
    });
    expect(mockBuild).not.toHaveBeenCalled();
    await act(async () => {
      await mockPress();
    });
    expect(mockBuild).toHaveBeenCalledTimes(1);
  });

  it('holds a signed deposit through its fee warning and allows retry after dismissal', async () => {
    mockEstimate.mockResolvedValue({
      coverFeeSeconds: 6 * 86_400,
      feeFiatValue: '1',
    });
    mockBuild.mockResolvedValue({
      tx: { to: 'staking-contract' },
      orderId: 'order-2',
    });
    await enterAmount('Aave');
    const press = mockPress;
    let first!: Promise<void>;
    await act(async () => {
      first = press();
    });
    await act(async () => {
      await press();
      mockFeeAlert.mock.lastCall![0].onClose();
      await first;
    });
    expect(mockFeeAlert).toHaveBeenCalledTimes(1);
    expect(mockBuild).not.toHaveBeenCalled();
    let second!: Promise<void>;
    await act(async () => {
      second = mockPress();
    });
    await act(async () => {
      const warning = mockFeeAlert.mock.lastCall![0];
      await warning.onConfirm({ close: async () => {} });
      warning.onClose();
      await second;
    });
    expect(mockBuild).toHaveBeenCalledTimes(1);
    expect(mockSign).toHaveBeenCalledTimes(1);
    expect(mockOrderDialog).not.toHaveBeenCalled();
  });

  it('continues from a legacy approval into one signed deposit after the allowance is visible', async () => {
    mockAllowance = '0';
    mockReadAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuild.mockResolvedValue({
      tx: { to: 'staking-contract' },
      orderId: 'order-2',
    });
    await enterAmount('Aave');
    await act(async () => {
      await mockPress();
    });
    expect(mockBuild).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(mockSign).toHaveBeenCalledWith(
        expect.objectContaining({
          approvesInfo: [
            expect.objectContaining({ spender: spenderAddress, amount: '1' }),
          ],
        }),
      ),
    );
    await act(async () => {
      await mockSign.mock.calls[0][0].onBeforeSend?.();
      mockReadAllowance.mockResolvedValue({ allowanceParsed: '10' });
      mockSign.mock.calls[0][0].onSuccess?.([
        { decodedTx: { txid: 'approval-hash' } },
      ]);
    });
    await waitFor(() => expect(mockBuild).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockSign).toHaveBeenCalledTimes(2));
    expect(mockOrderDialog).not.toHaveBeenCalled();
  });

  it('tracks a Unitas server order after an initially insufficient allowance', async () => {
    mockAllowance = '0';
    mockReadAllowance.mockResolvedValue({ allowanceParsed: '0' });
    await enterAmount('Unitas');
    await act(async () => {
      const press = mockPress;
      await Promise.all([press(), press()]);
    });
    await waitFor(() =>
      expect(mockSign).toHaveBeenCalledWith(
        expect.objectContaining({
          approvesInfo: [expect.objectContaining({ spender: spenderAddress })],
        }),
      ),
    );
    await act(async () => {
      await mockSign.mock.calls[0][0].onBeforeSend?.();
      mockReadAllowance.mockResolvedValue({ allowanceParsed: '10' });
      mockSign.mock.calls[0][0].onSuccess?.([
        { decodedTx: { txid: 'approval-hash' } },
      ]);
    });
    await waitFor(() => expect(mockBuild).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockOrderDialog).toHaveBeenCalledTimes(1));
    expect(mockTrackAllowance).toHaveBeenCalledWith('approval-hash');
    expect(mockSign).toHaveBeenCalledTimes(1);
  });
});
