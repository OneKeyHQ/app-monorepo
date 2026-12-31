/** @jest-environment jsdom */

import { StrictMode, createContext, useContext, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  ISwapReviewClose,
  ISwapReviewConfirm,
  ISwapReviewOpen,
  ISwapReviewReady,
} from '@onekeyhq/shared/types/swap/reviewAnalytics';
import {
  EProtocolOfExchange,
  ESwapNetworkFeeLevel,
  ESwapStepStatus,
  ESwapStepType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapStep } from '@onekeyhq/shared/types/swap/types';

import type { ISwapReviewState } from '../../utils/swapReviewState';

const emptyState: ISwapReviewState = { steps: [], preSwapData: {} };
const ReviewStateContext = createContext<
  [ISwapReviewState, Dispatch<SetStateAction<ISwapReviewState>>]
>([emptyState, () => undefined]);
function useTestSwapStepsAtom() {
  return useContext(ReviewStateContext);
}
const mockSetAtom = jest.fn();
let mockThemeName = 'light';
const mockAtoms = {
  useSwapStepsAtom: useTestSwapStepsAtom,
  useSwapStepNetFeeLevelAtom: () => [
    { networkFeeLevel: ESwapNetworkFeeLevel.MEDIUM },
    mockSetAtom,
  ],
  useSwapLimitPriceUseRateAtom: () => [undefined],
  useSwapLimitPriceMarketPriceAtom: () => [undefined],
  useSwapTypeSwitchAtom: () => [ESwapTabSwitchType.SWAP, mockSetAtom],
  useSwapSelectFromTokenAtom: () => [undefined, mockSetAtom],
  useSwapSelectToTokenAtom: () => [undefined, mockSetAtom],
  useSwapFromTokenAmountAtom: () => [undefined, mockSetAtom],
  useSwapToTokenAmountAtom: () => [undefined, mockSetAtom],
  useSwapQuoteListAtom: () => [[], mockSetAtom],
  useSwapManualSelectQuoteProvidersAtom: () => [undefined, mockSetAtom],
  useSwapBuildTxFetchingAtom: () => [false, mockSetAtom],
};
let mockSetReviewState: Dispatch<SetStateAction<ISwapReviewState>>;

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => mockAtoms);
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms',
  () => mockAtoms,
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { wallet: { id: 'hd-1', type: 'hd' } },
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsAtom: () => [{}, mockSetAtom],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useInAppNotificationAtom: () => [
    { swapHistoryPendingList: [], swapLimitOrders: [] },
    mockSetAtom,
  ],
  filterSwapHistoryPendingList: (items: unknown[]) => items,
}));
jest.mock('@onekeyhq/kit/src/hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: jest.fn(),
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {
    global_review_order: 'Review order',
    trade_privacy_mode: 'Privacy mode',
    swap_page_button_refresh_quotes: 'Refresh',
  },
}));
jest.mock('./SwapReviewBackground', () => ({
  SwapReviewVeil: ({ isDark }: { isDark: boolean }) => (
    <div data-testid="review-veil" data-dark={isDark} />
  ),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { isHwWallet: () => false, isExternalWallet: () => false },
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: { toastIfError: jest.fn(), showToastOfError: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/utils/tokenUtils', () => ({
  equalTokenNoCaseSensitive: () => false,
}));
jest.mock('@onekeyhq/shared/src/utils/miscUtils', () => ({
  generateUUID: () => 'review-1',
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { swap: { swapReview: {} } },
}));
jest.mock(
  '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapEstimateFee',
  () => ({ ESwapEventAPIStatus: { SUCCESS: 'success', FAIL: 'fail' } }),
);

jest.mock('../../utils/swapStockReviewUtils', () => ({
  buildSwapStockReviewDisplay: () => undefined,
}));
jest.mock('../../utils/quoteShowTipUtils', () => ({
  resolveQuoteShowTip: ({ quoteShowTip }: { quoteShowTip?: unknown }) =>
    quoteShowTip,
}));
jest.mock('../../utils/swapStepHistory', () => ({
  reconcileSwapStepWithHistory: jest.fn(),
}));
jest.mock('../../utils/swapReviewState', () => ({
  ...jest.requireActual<typeof import('../../utils/swapReviewState')>(
    '../../utils/swapReviewState',
  ),
  NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE: 1,
  invalidateSwapReviewForSlippageChange: jest.fn(),
  shouldShowSwapReviewToAmountSkeleton: () => false,
}));
jest.mock('../../components/PreSwapConfirmResult', () => ({
  __esModule: true,
  default: ({
    lastStep,
    onConfirm,
  }: {
    lastStep: ISwapStep;
    onConfirm: () => void;
  }) => (
    <div data-testid="swap-review-result">
      <span>{lastStep.errorMessage}</span>
      <button type="button" onClick={onConfirm}>
        result-action
      </button>
    </div>
  ),
}));
jest.mock('../../components/PreSwapInfoGroup', () => ({
  __esModule: true,
  default: () => null,
  SWAP_REVIEW_CUSTOM_NETWORK_FEE_VALUE: 'custom',
}));
jest.mock('../../components/PreSwapStep', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../components/PreSwapTokenItem', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../components/SwapReviewSlippageEditor', () => ({
  SwapReviewSlippageEditor: () => null,
}));
jest.mock('../../components/PreSwapTipInfo', () => ({
  PreSwapTipInfo: ({
    onConfirm,
    onCancel,
  }: {
    onConfirm: () => void;
    onCancel: () => void;
  }) => (
    <>
      <button type="button" onClick={onConfirm}>
        risk-continue
      </button>
      <button type="button" onClick={onCancel}>
        risk-cancel
      </button>
    </>
  ),
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    Notice: () => null,
    Button: ({
      children,
      onPress,
      disabled,
      testID,
    }: {
      children?: ReactNode;
      onPress: () => void;
      disabled?: boolean;
      testID?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        onClick={onPress}
        disabled={disabled}
      >
        {children}
      </button>
    ),
    Dialog: {
      Header: ({
        title,
        children,
      }: {
        title: string;
        children?: ReactNode;
      }) => <h1>{children ?? title}</h1>,
      Title: Container,
    },
    DialogContainer: ({
      renderContent,
      contentContainerProps,
      floatingPanelProps,
    }: {
      renderContent: ReactNode;
      contentContainerProps?: { bg: string };
      floatingPanelProps?: { overflow: string };
    }) => (
      <div
        data-testid="review-sheet"
        data-bg={contentContainerProps?.bg}
        data-card-overflow={floatingPanelProps?.overflow}
      >
        {renderContent}
      </div>
    ),
    Theme: Container,
    useThemeName: () => mockThemeName,
    Divider: () => null,
    HeightTransition: Container,
    Icon: ({ name }: { name: string }) => <span data-testid={name} />,
    isLiquidGlassAvailable: () => true,
    NumberSizeableText: Container,
    Popover: () => null,
    SizableText: Container,
    Stack: Container,
    XStack: Container,
    YStack: Container,
    useMedia: () => ({ md: false }),
  };
});

const { createSwapReviewAnalytics } =
  require('../../utils/swapReviewAnalytics') as typeof import('../../utils/swapReviewAnalytics');
const PreSwapDialogContent = (
  require('./PreSwapDialogContent') as typeof import('./PreSwapDialogContent')
).default;
const { SwapReviewInitializer } =
  require('./SwapReviewInitializer') as typeof import('./SwapReviewInitializer');

function makeState(): ISwapReviewState {
  const fromToken = {
    networkId: 'evm--1',
    contractAddress: '',
    symbol: 'ETH',
    decimals: 18,
  };
  const toToken = { ...fromToken, symbol: 'USDC', decimals: 6 };
  return {
    steps: [{ type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY }],
    preSwapData: {
      fromToken,
      toToken,
      supportPreBuild: true,
      supportNetworkFeeLevel: true,
      swapType: ESwapTabSwitchType.SWAP,
    },
    quoteResult: {
      quoteId: 'quote-1',
      protocol: EProtocolOfExchange.SWAP,
      info: {
        provider: 'provider',
        providerName: 'Provider',
        providerLogo: '',
      },
      fromTokenInfo: fromToken,
      toTokenInfo: toToken,
      fromAmount: '1',
      toAmount: '2',
      allowanceResult: { allowanceTarget: 'target', amount: '1' },
    },
  };
}

function StateProvider({
  initialState,
  children,
}: {
  initialState: ISwapReviewState;
  children: ReactNode;
}) {
  const state = useState(initialState);
  mockSetReviewState = state[1];
  return (
    <ReviewStateContext.Provider value={state}>
      {children}
    </ReviewStateContext.Provider>
  );
}

function createSession() {
  const logger = {
    swapReviewOpen: jest.fn<void, [ISwapReviewOpen]>(),
    swapReviewReady: jest.fn<void, [ISwapReviewReady]>(),
    swapReviewConfirm: jest.fn<void, [ISwapReviewConfirm]>(),
    swapReviewClose: jest.fn<void, [ISwapReviewClose]>(),
  };
  return {
    logger,
    session: createSwapReviewAnalytics({ logger, clock: () => 0 }),
  };
}

const { getSwapReviewPresentation } =
  require('./SwapReviewPrivacy') as typeof import('./SwapReviewPrivacy');
const platform = require('@onekeyhq/shared/src/platformEnv').default as {
  isNative: boolean;
};

describe('Swap and Bridge review presentation', () => {
  afterEach(() => {
    platform.isNative = false;
    mockThemeName = 'light';
    jest.useRealTimers();
  });

  it('leaves ordinary reviews and non-native dialogs unchanged', () => {
    expect(getSwapReviewPresentation(true, 'body')).toEqual({
      renderContent: 'body',
    });
    platform.isNative = true;
    expect(getSwapReviewPresentation(false, 'body')).toEqual({
      renderContent: 'body',
    });
  });

  it('updates the private sheet and veil together without remounting the review', () => {
    platform.isNative = true;
    const { dialogContainer } = getSwapReviewPresentation(
      true,
      'Order details',
    );
    const ref = { current: null };
    const { rerender } = render(dialogContainer?.({ ref }));
    const sheet = screen.getByTestId('review-sheet');
    const veil = screen.getByTestId('review-veil');
    expect(sheet.dataset.bg).toBe('$bg');
    expect(sheet.dataset.cardOverflow).toBe('hidden');
    expect(veil.dataset.dark).toBe('false');

    mockThemeName = 'dark';
    rerender(dialogContainer?.({ ref }));
    expect(screen.getByTestId('review-sheet')).toBe(sheet);
    expect(screen.getByTestId('review-veil')).toBe(veil);
    expect(sheet.dataset.bg).toBe('#101010');
    expect(sheet.dataset.cardOverflow).toBe('hidden');
    expect(veil.dataset.dark).toBe('true');
  });

  it.each([true, false])(
    'preserves the review background and title icon through submission (private %s)',
    (isPrivate) => {
      platform.isNative = true;
      const onDone = jest.fn();
      const { dialogContainer, renderContent } = getSwapReviewPresentation(
        isPrivate,
        <StateProvider initialState={makeState()}>
          <PreSwapDialogContent
            onConfirm={jest.fn()}
            onDone={onDone}
            preSwapBeforeStepActions={jest.fn()}
            preSwapStepsStart={jest.fn()}
          />
        </StateProvider>,
      );
      render(dialogContainer?.({ ref: { current: null } }) ?? renderContent);
      const veil = screen.queryByTestId('review-veil');
      expect(!!veil).toBe(isPrivate);
      const expectReviewAppearance = () => {
        const heading = screen.getByRole('heading');
        expect(heading.textContent).toBe('Review order');
        expect(
          !!heading.querySelector('[data-testid="AnonymousHiddenOutline"]'),
        ).toBe(isPrivate);
        expect(screen.queryByTestId('review-veil')).toBe(veil);
        expect(veil?.dataset.dark).toBe(isPrivate ? 'false' : undefined);
      };
      expectReviewAppearance();

      const showStep = (step: ISwapStep) => {
        act(() => mockSetReviewState((prev) => ({ ...prev, steps: [step] })));
        expectReviewAppearance();
      };
      const type = ESwapStepType.SEND_TX;
      showStep({ type, status: ESwapStepStatus.LOADING });
      showStep({ type, status: ESwapStepStatus.READY });
      showStep({ type, status: ESwapStepStatus.PENDING });
      expect(screen.getByTestId('swap-review-result')).toBeTruthy();
      showStep({ type, status: ESwapStepStatus.SUCCESS });
      showStep({
        type,
        status: ESwapStepStatus.FAILED,
        submitResultUnknown: true,
      });
      showStep({
        type,
        status: ESwapStepStatus.FAILED,
        errorMessage: 'Failure',
      });
      expect(screen.getByText('Failure')).toBeTruthy();
      fireEvent.click(screen.getByText('result-action'));
      expect(onDone).toHaveBeenCalledTimes(1);
    },
  );

  it.each([ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE])(
    'keeps disabled, risk and expiry gates for private %s',
    async (swapType) => {
      platform.isNative = true;
      jest.useFakeTimers();
      const state = makeState();
      Object.assign(state.preSwapData, {
        swapType,
        supportPreBuild: false,
        estimateNetworkFeeLoading: true,
      });
      state.quoteResult = {
        ...state.quoteResult!,
        expiredTime: 10,
        quoteShowTip: { title: 'Risk', detail: 'Risk details' },
      };
      const onConfirm = jest.fn();
      const refresh = jest.fn(async () => {});
      const { dialogContainer } = getSwapReviewPresentation(
        true,
        <StateProvider initialState={state}>
          <PreSwapDialogContent
            onConfirm={onConfirm}
            onDone={jest.fn()}
            refreshReviewQuote={refresh}
            preSwapBeforeStepActions={jest.fn()}
            preSwapStepsStart={jest.fn()}
          />
        </StateProvider>,
      );
      render(dialogContainer?.({ ref: { current: null } }));
      expect(screen.getByRole('heading').textContent).toBe('Review order');
      expect(screen.getByTestId('review-veil')).toBeTruthy();
      expect(screen.getByTestId('swap-btn').hasAttribute('disabled')).toBe(
        true,
      );
      act(() =>
        mockSetReviewState((prev) => ({
          ...prev,
          preSwapData: {
            ...prev.preSwapData,
            estimateNetworkFeeLoading: false,
          },
        })),
      );
      fireEvent.click(screen.getByTestId('swap-btn'));
      expect(onConfirm).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('risk-cancel'));
      act(() => {
        jest.advanceTimersByTime(11_000);
      });
      await act(async () => {
        fireEvent.click(screen.getByText('Refresh'));
      });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(onConfirm).not.toHaveBeenCalled();
      expect(screen.getByRole('heading').textContent).toBe('Review order');
      expect(screen.getByTestId('review-veil')).toBeTruthy();
    },
  );
});

describe('PreSwapDialogContent approval failure result', () => {
  it('shows the failed approval and retries it without closing the review', () => {
    const initial = makeState();
    initial.preSwapData.supportPreBuild = false;
    initial.steps = [
      {
        type: ESwapStepType.APPROVE_TX,
        status: ESwapStepStatus.SUCCESS,
        isResetApprove: true,
        canRetry: true,
      },
      {
        type: ESwapStepType.APPROVE_TX,
        status: ESwapStepStatus.FAILED,
        errorMessage: 'Enable Passphrase',
        canRetry: true,
      },
      { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
    ];
    const onDone = jest.fn();
    const onConfirm = jest.fn(() => {
      mockSetReviewState((prev) => ({
        ...prev,
        steps: prev.steps.map((step, index) =>
          index === 1 ? { ...step, status: ESwapStepStatus.LOADING } : step,
        ),
      }));
    });
    render(
      <StateProvider initialState={initial}>
        <PreSwapDialogContent
          onConfirm={onConfirm}
          onDone={onDone}
          preSwapBeforeStepActions={jest.fn()}
          preSwapStepsStart={jest.fn()}
        />
      </StateProvider>,
    );

    expect(screen.getByText('Enable Passphrase')).toBeTruthy();
    fireEvent.click(screen.getByText('result-action'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.queryByTestId('swap-review-result')).toBeNull();
  });

  it.each([
    { unknown: true, type: ESwapStepType.APPROVE_TX },
    { unknown: false, type: ESwapStepType.SEND_TX },
  ])(
    'keeps the existing done action for $type (unknown=$unknown)',
    ({ unknown, type }) => {
      const initial = makeState();
      initial.preSwapData.supportPreBuild = false;
      const failedStep = {
        type,
        status: ESwapStepStatus.FAILED,
        errorMessage: 'Failure',
        submitResultUnknown: unknown,
        canRetry: !unknown,
      };
      initial.steps = unknown
        ? [
            failedStep,
            { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
          ]
        : [failedStep];
      const onConfirm = jest.fn();
      const onDone = jest.fn();
      render(
        <StateProvider initialState={initial}>
          <PreSwapDialogContent
            onConfirm={onConfirm}
            onDone={onDone}
            preSwapBeforeStepActions={jest.fn()}
            preSwapStepsStart={jest.fn()}
          />
        </StateProvider>,
      );

      fireEvent.click(screen.getByText('result-action'));
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(onConfirm).not.toHaveBeenCalled();
    },
  );
});

describe('PreSwapDialogContent analytics integration', () => {
  it('ignores another Confirm until the network fee warning finishes closing', () => {
    const initial = makeState();
    initial.preSwapData.supportPreBuild = false;
    let pending = false;
    const onConfirm = jest.fn(() => {
      pending = true;
    });
    render(
      <StateProvider initialState={initial}>
        <PreSwapDialogContent
          isNetworkFeeConfirmationPending={() => pending}
          onConfirm={onConfirm}
          onDone={jest.fn()}
          preSwapBeforeStepActions={jest.fn()}
          preSwapStepsStart={jest.fn()}
        />
      </StateProvider>,
    );

    const pressConfirm = () => fireEvent.click(screen.getByTestId('swap-btn'));
    pressConfirm();
    pressConfirm();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    pending = false;
    pressConfirm();
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('resumes the original quote deadline after a batch fee change', async () => {
    jest.useFakeTimers();
    try {
      const initial = makeState();
      initial.preSwapData.supportPreBuild = false;
      initial.steps[0].type = ESwapStepType.BATCH_APPROVE_SWAP;
      if (initial.quoteResult) initial.quoteResult.expiredTime = 10;
      const onConfirm = jest.fn(() => {
        mockSetReviewState((prev) => ({
          ...prev,
          preSwapData: {
            ...prev.preSwapData,
            reviewRequiresConfirmation: true,
          },
        }));
      });
      const refresh = jest.fn(async () => {});
      render(
        <StateProvider initialState={initial}>
          <PreSwapDialogContent
            onConfirm={onConfirm}
            refreshReviewQuote={refresh}
            onDone={jest.fn()}
            preSwapBeforeStepActions={jest.fn()}
            preSwapStepsStart={jest.fn()}
          />
        </StateProvider>,
      );
      act(() => {
        jest.advanceTimersByTime(8000);
      });
      fireEvent.click(screen.getByTestId('swap-btn'));
      expect(onConfirm).toHaveBeenCalledTimes(1);
      act(() => {
        jest.advanceTimersByTime(2000);
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId('swap-btn'));
      });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    { isSwapPro: true, protocol: EProtocolOfExchange.LIMIT, category: 'Pro' },
    {
      isSwapPro: false,
      protocol: EProtocolOfExchange.LIMIT,
      category: 'Limit',
    },
    { isSwapPro: true, protocol: EProtocolOfExchange.SWAP, category: 'Swap' },
    { isSwapPro: true, protocol: EProtocolOfExchange.STOCK, category: 'Stock' },
  ])(
    'classifies Review as $category for $protocol, Pro=$isSwapPro',
    ({ isSwapPro, protocol, category }) => {
      const { session, logger } = createSession();
      const initial = makeState();
      initial.preSwapData.supportPreBuild = false;
      initial.quoteResult = { ...initial.quoteResult!, protocol };
      render(
        <StateProvider initialState={initial}>
          <PreSwapDialogContent
            isSwapPro={isSwapPro}
            reviewAnalytics={session}
            onConfirm={jest.fn()}
            onDone={jest.fn()}
            preSwapBeforeStepActions={jest.fn()}
            preSwapStepsStart={jest.fn()}
          />
        </StateProvider>,
      );
      expect(logger.swapReviewOpen).toHaveBeenCalledTimes(1);
      expect(logger.swapReviewOpen).toHaveBeenCalledWith(
        expect.objectContaining({ swapType: category }),
      );
    },
  );

  it('continues the primary confirmation when lifecycle logging throws', () => {
    const { session, logger } = createSession();
    Object.values(logger).forEach((log) => {
      log.mockImplementation(() => {
        throw new OneKeyLocalError('Telemetry unavailable');
      });
    });
    const initial = makeState();
    initial.preSwapData.supportPreBuild = false;
    const onConfirm = jest.fn();
    render(
      <StateProvider initialState={initial}>
        <PreSwapDialogContent
          reviewAnalytics={session}
          onConfirm={onConfirm}
          onDone={jest.fn()}
          preSwapBeforeStepActions={jest.fn()}
          preSwapStepsStart={jest.fn()}
        />
      </StateProvider>,
    );

    fireEvent.click(screen.getByTestId('swap-btn'));

    expect(logger.swapReviewOpen).toHaveBeenCalledTimes(1);
    expect(logger.swapReviewReady).toHaveBeenCalledTimes(1);
    expect(logger.swapReviewConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(session.isConfirmed()).toBe(true);
    session.close();
    expect(logger.swapReviewClose).not.toHaveBeenCalled();
  });

  it('waits for layout-triggered preparation even before atom loading reaches render', async () => {
    const { session, logger } = createSession();
    let finish: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const prepare = jest.fn(() => pending);
    const onConfirm = jest.fn();
    render(
      <StateProvider initialState={makeState()}>
        <PreSwapDialogContent
          reviewAnalytics={session}
          onConfirm={onConfirm}
          onDone={() => session.close()}
          preSwapBeforeStepActions={prepare}
          preSwapStepsStart={jest.fn()}
        />
      </StateProvider>,
    );
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(logger.swapReviewOpen).toHaveBeenCalledWith(
      expect.objectContaining({ needApprove: true, quoteId: 'quote-1' }),
    );
    expect(logger.swapReviewReady).not.toHaveBeenCalled();
    await act(async () => {
      finish();
      await pending;
    });
    expect(logger.swapReviewReady).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('swap-btn'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(logger.swapReviewConfirm).toHaveBeenCalledTimes(1);
    session.close();
    expect(logger.swapReviewClose).not.toHaveBeenCalled();
  });

  it('uses the supplied Market identity before passive hydration and reports Ready afterwards', () => {
    const { session, logger } = createSession();
    const initial = makeState();
    const prepare = jest.fn();
    render(
      <StrictMode>
        <StateProvider initialState={emptyState}>
          <SwapReviewInitializer reviewState={initial}>
            <PreSwapDialogContent
              reviewAnalytics={session}
              analyticsInitialState={initial}
              analyticsCreateFrom="marketDex"
              onConfirm={jest.fn()}
              onDone={jest.fn()}
              preSwapBeforeStepActions={prepare}
              preSwapStepsStart={jest.fn()}
            />
          </SwapReviewInitializer>
        </StateProvider>
      </StrictMode>,
    );
    expect(logger.swapReviewOpen).toHaveBeenCalledTimes(1);
    expect(logger.swapReviewOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        createFrom: 'marketDex',
        sourceChain: 'evm--1',
        quoteId: 'quote-1',
      }),
    );
    expect(logger.swapReviewReady).toHaveBeenCalledTimes(1);
    expect(logger.swapReviewReady).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: 'quote-1', status: 'ready' }),
    );
    expect(logger.swapReviewClose).not.toHaveBeenCalled();
  });

  it('counts the main Confirm once across risk-tip cancel and continue', () => {
    const { session, logger } = createSession();
    const initial = makeState();
    initial.preSwapData.supportPreBuild = false;
    if (initial.quoteResult)
      initial.quoteResult.quoteShowTip = {
        title: 'Risk',
        detail: 'Risk details',
      };
    const onConfirm = jest.fn();
    render(
      <StateProvider initialState={initial}>
        <PreSwapDialogContent
          reviewAnalytics={session}
          onConfirm={onConfirm}
          onDone={jest.fn()}
          preSwapBeforeStepActions={jest.fn()}
          preSwapStepsStart={jest.fn()}
        />
      </StateProvider>,
    );
    fireEvent.click(screen.getByTestId('swap-btn'));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('risk-cancel'));
    fireEvent.click(screen.getByTestId('swap-btn'));
    fireEvent.click(screen.getByText('risk-continue'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(logger.swapReviewConfirm).toHaveBeenCalledTimes(1);
  });

  it('reports the initial preparation failure and closes as error', async () => {
    const { session, logger } = createSession();
    const prepare = jest.fn(async () => {
      mockSetReviewState((previous) => ({
        ...previous,
        preSwapData: { ...previous.preSwapData, stepBeforeActionsError: true },
      }));
    });
    render(
      <StateProvider initialState={makeState()}>
        <PreSwapDialogContent
          reviewAnalytics={session}
          onConfirm={jest.fn()}
          onDone={jest.fn()}
          preSwapBeforeStepActions={prepare}
          preSwapStepsStart={jest.fn()}
        />
      </StateProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(logger.swapReviewReady).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error' }),
    );
    expect(screen.getByTestId('swap-btn').hasAttribute('disabled')).toBe(true);
    session.close('user');
    expect(logger.swapReviewClose).toHaveBeenCalledWith(
      expect.objectContaining({ closeStage: 'error', closeReason: 'user' }),
    );
  });
});
