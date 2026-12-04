/** @jest-environment jsdom */
import {
  type ComponentProps,
  type ReactNode,
  createContext,
  useEffect,
  useState,
} from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

const mockGetAddress = jest.fn(async () => '0xowner');
const mockNativeConfig = jest.fn<
  Promise<{ networkId: string; reserveGas: number }>,
  [{ networkId: string }]
>();
type IQuoteRequest = Parameters<
  typeof import('./earnRouterSwap').fetchEarnSwapQuote
>[0];
type IRetainedFunding = ReturnType<
  typeof import('./earnFundingRegistry').useEarnFunding
>;
let mockRetainedFunding: IRetainedFunding;
const mockReleaseReservation = jest.fn(async () => undefined);
const mockReserveFunding = jest.fn(() => ({ release: mockReleaseReservation }));
const mockRefreshFunding = jest.fn<Promise<IRetainedFunding>, [string]>();
const mockReadDeliveredAmount = jest.fn<
  Promise<string | undefined>,
  [unknown]
>();
const mockReadBalance = jest.fn<Promise<string>, [unknown]>();
const mockFinishUnquantified = jest.fn<Promise<void>, [unknown]>();
const mockShowDialog = jest.fn<void, [{ onConfirm: () => Promise<void> }]>();
const mockQuote = jest.fn<Promise<IFetchQuoteResult>, [IQuoteRequest]>();
const mockStakeSummary = jest.fn(async (_params: { amount: string }) => ({}));
const mockLendingSummary = jest.fn(
  async ({ marketAddress }: { marketAddress: string }) => ({
    marker: marketAddress,
  }),
);
const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (params: { onConfirm: () => Promise<void> }) =>
      mockShowDialog(params),
  },
  Notice: ({
    testID,
    title,
    action,
  }: {
    testID?: string;
    title?: string;
    action?: { primary: string; onPrimaryPress: () => void };
  }) => (
    <div data-testid={testID ?? 'alert'}>
      <span>{title}</span>
      {action ? (
        <button type="button" onClick={action.onPrimaryPress}>
          {action.primary}
        </button>
      ) : null}
    </div>
  ),
  HeightTransition: ({
    hide,
    children,
  }: {
    hide?: boolean;
    children?: ReactNode;
  }) => (hide ? null : <div>{children}</div>),
  SizableText: Box,
  YStack: Box,
  Toast: { error: jest.fn() },
  useDeepCompareEffect: useEffect,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccountAddressForApi: mockGetAddress },
    serviceNetwork: { getNetwork: async () => ({}) },
    serviceSwap: { fetchSwapNativeTokenConfig: mockNativeConfig },
    serviceStaking: {
      getTransactionConfirmation: mockStakeSummary,
      getBorrowTransactionConfirmation: mockLendingSummary,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: <T,>(read: () => Promise<T>, deps: unknown[]) => {
    const [result, setResult] = useState<T>();
    useEffect(() => {
      let current = true;
      void read()
        .then((value) => {
          if (current) setResult(value);
        })
        .catch(() => undefined);
      return () => {
        current = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
    return { result };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: jest.fn() }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
}));
jest.mock('@onekeyhq/kit/src/utils/fiatConvert', () => ({
  convertFiat: () => '0',
}));
jest.mock('@onekeyhq/shared/src/utils/numberUtils', () => ({
  __esModule: true,
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/numberUtils')
  >('@onekeyhq/shared/src/utils/numberUtils'),
  numberFormat: (value: string) => value,
}));
jest.mock('@onekeyhq/shared/src/utils/tokenRebaseUtils', () => ({
  __esModule: true,
  default: { isScalingBalanceMultiplier: () => false },
}));
jest.mock(
  '../../../Borrow/components/ManagePosition/modules/InfoDisplaySection/EarnLendingSummary',
  () => ({
    EarnLendingSummary: ({
      transactionConfirmation,
    }: {
      transactionConfirmation?: { marker?: string };
    }) => (
      <div data-testid="lending-summary">{transactionConfirmation?.marker}</div>
    ),
  }),
);
jest.mock('../../../Borrow/hooks/useBorrowMarketLabel', () => ({
  useBorrowMarketLabel: () => undefined,
}));
jest.mock('../../../Staking/components/EarnFormFooter', () => ({
  EarnFormFooter: ({
    confirmButtonProps,
    confirmText,
  }: {
    confirmButtonProps: {
      testID: string;
      disabled?: boolean;
      onPress?: () => void;
    };
    confirmText: string;
  }) => (
    <button
      type="button"
      data-testid={confirmButtonProps.testID}
      disabled={confirmButtonProps.disabled}
      onClick={confirmButtonProps.onPress}
    >
      {confirmText}
    </button>
  ),
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/PendleSharedComponents',
  () => ({ usePendleTransactionDetails: () => [] }),
);
jest.mock('../../../Staking/components/StakeProgress', () => ({
  EStakeProgressStep: { deposit: 2, approve: 1 },
  StakeProgress: () => null,
}));
jest.mock('../../../Staking/components/StakingAmountInput', () => ({
  useOnBlurAmountValue: () => () => undefined,
  StakingAmountInput: ({
    value,
    onChange,
    balanceProps,
    enableMaxAmount,
    tokenSelectorTriggerProps,
    onSelectPercentageStage,
  }: {
    value: string;
    onChange: (value: string) => void;
    balanceProps: { onPress?: () => void };
    enableMaxAmount?: boolean;
    tokenSelectorTriggerProps: { disabled?: boolean; onPress?: () => void };
    onSelectPercentageStage: (n: number) => void;
  }) => (
    <div>
      <input
        data-testid="amount"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        disabled={tokenSelectorTriggerProps.disabled}
        onClick={tokenSelectorTriggerProps.onPress}
      >
        Pay with
      </button>
      <button
        data-testid="max"
        disabled={!balanceProps.onPress || !enableMaxAmount}
        onClick={balanceProps.onPress}
      >
        Max
      </button>
      <button onClick={() => onSelectPercentageStage(50)}>50%</button>
      <button onClick={() => onSelectPercentageStage(100)}>100%</button>
    </div>
  ),
}));
jest.mock('../../../Staking/components/StakingAmountResultLine', () => ({
  StakingAmountResultLine: ({
    testID,
    value,
  }: {
    testID: string;
    value: string;
  }) => <div data-testid={testID}>{value}</div>,
}));
jest.mock('../../../Staking/components/StakingFormWrapper', () => ({
  __esModule: true,
  default: Box,
}));
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => ({
  EARN_BUTTON_LOOK_TRANSITION: {},
  EarnFormCompactContext: createContext(false),
  EarnFormOffersInlineContext: createContext(false),
  EarnFormSwitchingContext: createContext(false),
  EarnFormRow: Box,
  EarnFormSummary: Box,
  EarnFormSummaryPart: Box,
  buildOutcomeValueFromText: () => undefined,
  buildRewardNoteRows: () => [],
  buildRewardsOutcome: () => ({}),
  buildRowKeys: () => [],
  splitPendleRewardRows: () => ({ detailRows: [] }),
}));
jest.mock(
  '../../../Staking/components/UniversalStake/useEarnRewardTokens',
  () => ({ useEarnRewardTokens: () => [] }),
);
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    swapAnd: (v: string) => v,
    bridgeAnd: (v: string) => v,
    payWith: 'Pay',
    estAnnualRewards: 'Rewards',
    pendleRateRowTitles: [],
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('./earnFirstFrameCache', () => ({
  readFirstFrame: () => undefined,
  keepFirstFrame: jest.fn(),
  buildEmptyAmountFirstFrameKey: () => '',
  buildSupplyEmptyFirstFrameKey: () => '',
}));
jest.mock('./earnFundingRegistry', () => ({
  useEarnFunding: () => mockRetainedFunding,
  refreshEarnFunding: (scope: string) => mockRefreshFunding(scope),
  getEarnFunding: () => mockRetainedFunding,
  reserveEarnFunding: () => mockReserveFunding(),
  releaseEarnFunding: jest.fn(),
}));
jest.mock('./earnRouterSwap', () => ({
  EarnSwapError: class EarnSwapError extends Error {
    reason: string;

    constructor(reason: string) {
      super(reason);
      this.reason = reason;
    }
  },
  fetchEarnSwapQuote: (params: IQuoteRequest) => mockQuote(params),
  readDeliveredSwapAmount: (params: unknown) => mockReadDeliveredAmount(params),
  readEarnSwapBalance: (params: unknown) => mockReadBalance(params),
  finishUnquantifiedEarnSwap: (params: unknown) =>
    mockFinishUnquantified(params),
}));
jest.mock('./earnRouterSwapHistory', () => ({
  createEarnSwapRecovery: jest.fn(),
  persistEarnSwapHistory: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
}));

const { EarnRouterSwapDepositForm } = jest.requireActual<
  typeof import('./EarnRouterSwapDepositForm')
>('./EarnRouterSwapDepositForm');

const owner = {
  token: 'owner-a',
  revision: '1',
  isCurrent: () => true,
  verifyCurrent: async () => true,
  subscribe: () => () => undefined,
};
const payToken: ComponentProps<typeof EarnRouterSwapDepositForm>['payToken'] = {
  key: 'pay',
  networkId: 'evm--1',
  amount: '10',
  fiatValueUsd: '10',
  priceUsd: '1',
  isDepositToken: false,
  token: {
    $key: 'pay',
    address: '0xpay',
    symbol: 'PAY',
    name: 'Pay',
    decimals: 18,
    isNative: false,
  },
};
const depositToken = {
  address: '0xone',
  symbol: 'ONE',
  decimals: 18,
  priceUsd: '1',
};
const props: ComponentProps<typeof EarnRouterSwapDepositForm> = {
  accountId: 'external--wc--1',
  networkId: 'evm--1',
  externalOwner: owner,
  requiresExternalOwner: true,
  actionLabel: 'Deposit',
  depositLineLabel: 'You deposit',
  payToken,
  depositToken,
  initialAmount: '1',
  onOpenPayWith: jest.fn(),
  onSwapped: jest.fn(),
};

beforeEach(() => {
  jest.useFakeTimers();
  mockGetAddress.mockReset().mockResolvedValue('0xowner');
  mockQuote.mockReset();
  mockRetainedFunding = undefined;
  mockReserveFunding.mockClear();
  mockRefreshFunding.mockReset().mockResolvedValue(undefined);
  mockReadDeliveredAmount.mockReset().mockResolvedValue(undefined);
  mockReadBalance.mockReset().mockResolvedValue('10');
  mockFinishUnquantified.mockReset().mockResolvedValue(undefined);
  mockShowDialog.mockClear();
  mockReleaseReservation.mockClear();
  mockLendingSummary.mockClear();
  mockStakeSummary.mockClear();
  mockNativeConfig
    .mockReset()
    .mockResolvedValue({ networkId: 'evm--1', reserveGas: 1 });
});
afterEach(() => jest.useRealTimers());

describe('desktop funding preview and recovery', () => {
  const initialDesktop = platformEnv.isDesktop;
  const summary = {
    kind: 'staking' as const,
    provider: 'Unitas',
    symbol: 'ONE',
    vault: 'vault',
    accountAddress: '0xowner',
  };
  const action = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'Deposit' });
  const amountLine = () =>
    screen.getByTestId('earn-router-swap-deposit-amount').textContent;
  beforeEach(() => {
    platformEnv.isDesktop = true;
  });
  afterEach(() => {
    platformEnv.isDesktop = initialDesktop;
  });

  it('stops an old deposit press once the payment selection has changed', async () => {
    const funding = Promise.withResolvers<IRetainedFunding>();
    mockRefreshFunding.mockReturnValueOnce(funding.promise);
    mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
    let isCurrent = true;
    const isPaymentIntentCurrent = () => isCurrent;
    const openPayWith = jest.fn();
    const form = (isPaymentSelectionBlocked = false) => (
      <EarnRouterSwapDepositForm
        {...props}
        summaryRequest={{ ...summary, provider: 'spark' }}
        isPaymentIntentCurrent={isPaymentIntentCurrent}
        isPaymentSelectionBlocked={isPaymentSelectionBlocked}
        onOpenPayWith={openPayWith}
      />
    );
    const view = render(form());
    await act(async () => {});
    await act(async () => jest.advanceTimersByTimeAsync(500));
    await act(async () => jest.advanceTimersByTimeAsync(350));
    expect(action().disabled).toBe(false);

    fireEvent.click(action());
    expect(mockRefreshFunding).toHaveBeenCalledTimes(1);
    isCurrent = false;
    await act(async () => funding.resolve(undefined));
    expect(mockReserveFunding).not.toHaveBeenCalled();
    expect(mockQuote).toHaveBeenCalledTimes(1);
    fireEvent.click(action());
    expect(mockRefreshFunding).toHaveBeenCalledTimes(1);

    view.rerender(form(true));
    expect(action().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Pay with' }));
    expect(openPayWith).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, '3.25'])(
    'requires fresh proof for retained funding before deposit continuation (RPC amount %s)',
    async (verifiedAmount) => {
      mockRetainedFunding = {
        status: 'funded',
        txId: 'old-swap',
        receivedAmount: '7',
      };
      mockRefreshFunding.mockResolvedValue(mockRetainedFunding);
      mockReadDeliveredAmount.mockResolvedValue(verifiedAmount);
      const onSwapped = jest.fn();
      render(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={summary}
          onSwapped={onSwapped}
        />,
      );
      await act(async () => {});
      expect(action().disabled).toBe(false);
      await act(async () => fireEvent.click(action()));
      expect(mockReadDeliveredAmount).toHaveBeenCalledWith(
        expect.objectContaining({ txId: 'old-swap' }),
      );
      expect(mockReadBalance).not.toHaveBeenCalled();
      expect(onSwapped).not.toHaveBeenCalled();
      expect(mockShowDialog).toHaveBeenCalledTimes(1);
      expect(mockFinishUnquantified).not.toHaveBeenCalled();
      await mockShowDialog.mock.calls[0]?.[0].onConfirm();
      expect(mockFinishUnquantified).toHaveBeenCalledWith(
        expect.objectContaining({
          txId: 'old-swap',
          expectedStatus: 'funded',
        }),
      );
    },
  );

  it('keeps the payment picker available without quoting an unsupported funding path', async () => {
    const openPicker = jest.fn();
    render(
      <EarnRouterSwapDepositForm
        {...props}
        summaryRequest={summary}
        supportsSwapFunding={false}
        onOpenPayWith={openPicker}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(action().disabled).toBe(true);
    fireEvent.click(action());
    expect(mockQuote).not.toHaveBeenCalled();
    expect(mockReserveFunding).not.toHaveBeenCalled();
    expect(screen.getByText('global.not_available')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pay with' }));
    expect(openPicker).toHaveBeenCalledTimes(1);
  });

  it('shows a recovery notice only when funding requires reconciliation', async () => {
    mockRetainedFunding = { status: 'preparing' };
    const draw = () => (
      <EarnRouterSwapDepositForm
        {...props}
        initialAmount=""
        summaryRequest={summary}
        supportsSwapFunding={false}
      />
    );
    const view = render(draw());
    await act(async () => Promise.resolve());
    expect(screen.queryByTestId('earn-router-funding-notice')).toBeNull();
    mockRetainedFunding = { status: 'unknown' };
    view.rerender(draw());
    expect(screen.getByTestId('earn-router-funding-notice').textContent).toBe(
      'global.pending',
    );
    mockRetainedFunding = { status: 'submitted', txId: 'tx' };
    view.rerender(draw());
    expect(screen.getByTestId('earn-router-funding-notice').textContent).toBe(
      'global.pending',
    );
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'global.refresh' })
        .disabled,
    ).toBe(false);
    mockRetainedFunding = { status: 'funded', txId: 'tx', receivedAmount: '1' };
    view.rerender(draw());
    expect(screen.queryByTestId('earn-router-funding-notice')).toBeNull();
    expect(action().disabled).toBe(false);
  });

  it('blocks a new cross-chain deposit while keeping a historical bridge recoverable', async () => {
    const draw = () => (
      <EarnRouterSwapDepositForm
        {...props}
        payNetworkId="evm--56"
        summaryRequest={summary}
      />
    );
    const view = render(draw());
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    const unavailable = screen.getByTestId<HTMLButtonElement>(
      'earn-router-swap-deposit',
    );
    expect(unavailable.textContent).toBe('global.not_available');
    expect(unavailable.disabled).toBe(true);
    fireEvent.click(unavailable);
    expect(mockQuote).not.toHaveBeenCalled();
    expect(mockReserveFunding).not.toHaveBeenCalled();

    mockRetainedFunding = { status: 'submitted', txId: 'bridge' };
    view.rerender(draw());
    expect(unavailable.textContent).toBe('global.refresh');
    expect(unavailable.disabled).toBe(false);
    mockRetainedFunding = {
      status: 'funded',
      txId: 'bridge',
      receivedAmount: '1',
    };
    view.rerender(draw());
    expect(unavailable.textContent).toBe('global.refresh');
    expect(unavailable.disabled).toBe(false);
    expect(mockQuote).not.toHaveBeenCalled();
  });

  it('keeps the active CTA and estimate while funding is tracked, and only refreshes the expired preview on press', async () => {
    const preflight = Promise.withResolvers<boolean>();
    const refresh = Promise.withResolvers<IFetchQuoteResult>();
    const fresh = { toAmount: '0.76' } as IFetchQuoteResult;
    const beforeSwap = jest.fn(() => preflight.promise);
    mockQuote
      .mockResolvedValueOnce({
        toAmount: '0.7392',
        estTime: 4,
      } as IFetchQuoteResult)
      .mockResolvedValueOnce(fresh)
      .mockReturnValueOnce(refresh.promise);
    const draw = () => (
      <EarnRouterSwapDepositForm
        {...props}
        summaryRequest={{ ...summary, provider: 'spark' }}
        beforeSwap={beforeSwap}
      />
    );
    const view = render(draw());
    await act(async () => Promise.resolve());
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
    });
    expect(amountLine()).toContain('0.7392');
    expect(action().disabled).toBe(false);
    await act(async () => {
      fireEvent.click(action());
    });
    expect(beforeSwap).toHaveBeenCalledWith('0.76');
    mockRetainedFunding = { status: 'submitted', txId: 'swap' };
    view.rerender(draw());
    expect(action().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'global.refresh' })).toBeNull();
    expect(amountLine()).toContain('0.7392');
    mockRetainedFunding = undefined;
    await act(async () => {
      preflight.resolve(false);
    });
    expect(mockReleaseReservation).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(14_649);
    });
    expect(mockQuote).toHaveBeenCalledTimes(2);
    expect(action().disabled).toBe(false);
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(mockQuote).toHaveBeenCalledTimes(2);
    const refreshButton = screen.getByRole<HTMLButtonElement>('button', {
      name: 'swap_page.button_refresh_quotes',
    });
    expect(refreshButton.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(refreshButton);
      fireEvent.click(refreshButton);
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(mockQuote).toHaveBeenCalledTimes(3);
    expect(mockQuote.mock.calls[2]?.[0].onBest).toBeUndefined();
    expect(amountLine()).toContain('0.7392');
    expect(refreshButton.disabled).toBe(true);
    expect(mockReserveFunding).toHaveBeenCalledTimes(1);
    await act(async () => {
      refresh.resolve({ toAmount: '0.7391' } as IFetchQuoteResult);
    });
    expect(amountLine()).toContain('0.7391');
  });
});

it('does not retain the old estimate while a different destination token is quoted', async () => {
  const first = Promise.withResolvers<IFetchQuoteResult>();
  const second = Promise.withResolvers<IFetchQuoteResult>();
  mockQuote
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const view = render(<EarnRouterSwapDepositForm {...props} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    first.resolve({ toAmount: '13' } as IFetchQuoteResult);
    await first.promise;
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).toContain('13');
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      depositToken={{ ...depositToken, address: '0xtwo', symbol: 'TWO' }}
    />,
  );
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).not.toContain('13');
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    second.resolve({ toAmount: '7' } as IFetchQuoteResult);
    await second.promise;
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).toContain('7');
});

it('ignores late quote updates after an external owner changes', async () => {
  const first = Promise.withResolvers<IFetchQuoteResult>();
  const second = Promise.withResolvers<IFetchQuoteResult>();
  mockQuote
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  let aCurrent = true;
  const ownerA = {
    ...owner,
    isCurrent: () => aCurrent,
    verifyCurrent: async () => aCurrent,
  };
  const ownerB = { ...owner, token: 'owner-b', revision: '2' };
  const view = render(
    <EarnRouterSwapDepositForm {...props} externalOwner={ownerA} />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  expect(mockQuote).toHaveBeenCalledTimes(1);
  const oldQuote = mockQuote.mock.calls[0]?.[0] as {
    onBest: (quote: IFetchQuoteResult) => void;
  };
  aCurrent = false;
  view.rerender(
    <EarnRouterSwapDepositForm {...props} externalOwner={ownerB} />,
  );
  await act(async () => {
    oldQuote.onBest({ toAmount: '13' } as IFetchQuoteResult);
    first.resolve({ toAmount: '13' } as IFetchQuoteResult);
    await first.promise;
    await Promise.resolve();
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).not.toContain('13');
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  expect(mockQuote).toHaveBeenCalledTimes(2);
  await act(async () => {
    second.resolve({ toAmount: '7' } as IFetchQuoteResult);
    await second.promise;
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).toContain('7');
});

it('waits for the new network reserve before enabling native Max', async () => {
  const next = Promise.withResolvers<{
    networkId: string;
    reserveGas: number;
  }>();
  mockNativeConfig
    .mockResolvedValueOnce({ networkId: 'evm--1', reserveGas: 1 })
    .mockReturnValueOnce(next.promise);
  const nativePay = {
    ...payToken,
    token: { ...payToken.token, address: '', isNative: true },
  };
  const view = render(
    <EarnRouterSwapDepositForm
      {...props}
      payToken={nativePay}
      initialAmount=""
    />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  fireEvent.click(screen.getByTestId('max'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('8');
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      payToken={nativePay}
      initialAmount=""
      payNetworkId="evm--8453"
    />,
  );
  expect((screen.getByTestId('max') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('50%'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('5');
  fireEvent.click(screen.getByText('100%'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('5');
  await act(async () => {
    next.resolve({ networkId: 'evm--8453', reserveGas: 2 });
    await next.promise;
  });
  fireEvent.click(screen.getByTestId('max'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('6');
});

it('does not show a previous lending market summary after the market changes', async () => {
  mockQuote.mockResolvedValue({ toAmount: '13' } as IFetchQuoteResult);
  const summary = {
    kind: 'lending' as const,
    provider: 'aave',
    marketAddress: 'market-a',
    reserveAddress: 'reserve',
    accountId: props.accountId,
  };
  const view = render(
    <EarnRouterSwapDepositForm {...props} summaryRequest={summary} />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(350);
    await Promise.resolve();
  });
  expect(screen.getByTestId('lending-summary').textContent).toBe('market-a');
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      summaryRequest={{ ...summary, marketAddress: 'market-b' }}
    />,
  );
  expect(screen.getByTestId('lending-summary').textContent).not.toBe(
    'market-a',
  );
  await act(async () => {
    jest.advanceTimersByTime(350);
    await Promise.resolve();
  });
  expect(screen.getByTestId('lending-summary').textContent).toBe('market-b');
});

it('does not carry a no-route alert to a different token pair', async () => {
  const { EarnSwapError } =
    jest.requireMock<typeof import('./earnRouterSwap')>('./earnRouterSwap');
  const next = Promise.withResolvers<IFetchQuoteResult>();
  mockQuote
    .mockRejectedValueOnce(new EarnSwapError('noRoute'))
    .mockReturnValueOnce(next.promise);
  const view = render(<EarnRouterSwapDepositForm {...props} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  expect(screen.getByTestId('alert').textContent).toBe(
    'swap_page.alert.no_provider_supports_trade',
  );
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      depositToken={{ ...depositToken, address: '0xtwo', symbol: 'TWO' }}
    />,
  );
  expect(screen.queryByTestId('alert')).toBeNull();
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    next.resolve({ toAmount: '7' } as IFetchQuoteResult);
    await next.promise;
  });
  expect(screen.queryByTestId('alert')).toBeNull();
});

it('keeps the payment-token picker available for an authoritative desktop no-route result', async () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const { EarnSwapError } =
      jest.requireMock<typeof import('./earnRouterSwap')>('./earnRouterSwap');
    mockQuote.mockRejectedValueOnce(new EarnSwapError('noRoute'));
    const openPayWith = jest.fn();
    render(
      <EarnRouterSwapDepositForm {...props} onOpenPayWith={openPayWith} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(
      screen.getByText('swap_page.alert.no_provider_supports_trade'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pay with' }));
    expect(openPayWith).toHaveBeenCalledTimes(1);
    expect(mockQuote).toHaveBeenCalledTimes(1);
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('retries the same desktop preview without editing the amount or starting the swap', async () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const quote = Promise.withResolvers<IFetchQuoteResult>();
    mockQuote
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockReturnValueOnce(quote.promise);
    render(<EarnRouterSwapDepositForm {...props} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });
    expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
    const retry = screen.getByRole<HTMLButtonElement>('button', {
      name: 'swap_page.button_refresh_quotes',
    });
    fireEvent.click(retry);
    expect(retry.disabled).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(mockQuote).toHaveBeenCalledTimes(2);
    expect(mockQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: '1', distinguishQuoteErrors: true }),
    );
    await act(async () => {
      quote.resolve({ toAmount: '5' } as IFetchQuoteResult);
      await quote.promise;
    });
    expect(screen.queryByTestId('alert')).toBeNull();
    expect(
      screen.getByTestId('earn-router-swap-deposit-amount').textContent,
    ).toContain('5');
    expect(props.onSwapped).not.toHaveBeenCalled();
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it.each([
  {
    symbol: 'USDC',
    decimals: 6,
    inputDecimals: 18,
    quote: '0.12345678',
    request: '0.123456',
    visible: '0.123456',
  },
  {
    symbol: 'WBTC',
    decimals: 8,
    inputDecimals: undefined,
    quote: '0.12345678',
    request: '0.12345678',
    visible: '0.123456',
  },
  {
    symbol: 'WBTC',
    decimals: 8,
    inputDecimals: 8,
    quote: '0.00000001',
    request: '0.00000001',
    visible: '0.00000001',
  },
  {
    symbol: 'WETH',
    decimals: 18,
    inputDecimals: 4,
    quote: '0.12345678',
    request: '0.1234',
    visible: '0.1234',
  },
  {
    symbol: 'WBTC',
    decimals: 8,
    inputDecimals: 8,
    quote: '0.000000001',
    request: undefined,
    visible: undefined,
  },
])(
  'previews $quote $symbol at its spendable precision after the quote arrives',
  async ({ symbol, decimals, inputDecimals, quote, request, visible }) => {
    const summary = {
      kind: 'staking' as const,
      provider: 'etherfi',
      accountAddress: '0xowner',
      symbol,
      vault: 'vault',
    };
    const deferred = Promise.withResolvers<IFetchQuoteResult>();
    mockQuote.mockReturnValue(deferred.promise);
    render(
      <EarnRouterSwapDepositForm
        {...props}
        depositToken={{ ...depositToken, symbol, decimals, inputDecimals }}
        summaryRequest={summary}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(mockStakeSummary).not.toHaveBeenCalled();
    await act(async () => {
      deferred.resolve({ toAmount: quote } as IFetchQuoteResult);
      await deferred.promise;
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });
    const line = screen.getByTestId('earn-router-swap-deposit-amount');
    if (request !== undefined) {
      expect(mockStakeSummary).toHaveBeenCalledTimes(1);
      expect(mockStakeSummary).toHaveBeenCalledWith(
        expect.objectContaining({ amount: request, provider: 'etherfi' }),
      );
      expect(line.textContent).toBe(`≈ ${visible} ${symbol}`);
    } else {
      expect(mockStakeSummary).not.toHaveBeenCalled();
      expect(line.textContent).toBe('–');
    }
  },
);

it('requests separate summaries for quotes with the same displayed deposit', async () => {
  mockQuote
    .mockResolvedValueOnce({ toAmount: '0.12345678' } as IFetchQuoteResult)
    .mockResolvedValueOnce({ toAmount: '0.12345679' } as IFetchQuoteResult);
  render(
    <EarnRouterSwapDepositForm
      {...props}
      depositToken={{ ...depositToken, symbol: 'WBTC', decimals: 8 }}
      summaryRequest={{
        kind: 'staking',
        provider: 'etherfi',
        accountAddress: '0xowner',
        symbol: 'WBTC',
        vault: 'vault',
      }}
    />,
  );
  const settleQuoteAndSummary = async () => {
    await act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
      await Promise.resolve();
    });
  };
  await act(async () => {
    await Promise.resolve();
  });
  await settleQuoteAndSummary();
  fireEvent.change(screen.getByTestId('amount'), { target: { value: '2' } });
  await settleQuoteAndSummary();
  expect(mockStakeSummary.mock.calls.map(([params]) => params.amount)).toEqual([
    '0.12345678',
    '0.12345679',
  ]);
});
