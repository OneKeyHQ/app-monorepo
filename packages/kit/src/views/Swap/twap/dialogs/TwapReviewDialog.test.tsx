/** @jest-environment jsdom */

import type { PropsWithChildren, ReactElement } from 'react';

import { toNativeErrorObject } from '@onekeyfe/cross-inpage-provider-errors';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
} from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import type { IEncodedTx, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IWrappedInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import {
  OneKeyLocalError,
  OneKeyServerApiError,
} from '@onekeyhq/shared/src/errors';
import { createSwapReviewSigningFailure } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import { withBroadcastTxContext } from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorUtils';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  type ISwapTwapPreparedPlan,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapSource,
  ESwapTxHistoryStatus,
  type IQuoteTip,
} from '@onekeyhq/shared/types/swap/types';

import { showTwapReviewDialog } from './TwapReviewDialog';

let mockDismissReview: () => void;
const mockDismissStart = jest.fn();
let mockWindowHeight = 800;
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 1200, height: mockWindowHeight }),
}));
jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Dialog: {
      ScrollView: ({
        children,
        testID,
        maxHeight,
      }: PropsWithChildren<{ testID?: string; maxHeight?: number }>) => (
        <div
          data-testid={testID}
          data-max-height={maxHeight !== undefined ? String(maxHeight) : ''}
        >
          {children}
        </div>
      ),
      show: ({
        renderContent,
        onCloseStart,
        onClose,
      }: {
        renderContent: ReactElement;
        onCloseStart?: () => void;
        onClose: () => void;
      }) => {
        const { unmount } = render(
          <IntlProvider locale="en" messages={enMessages}>
            <>{renderContent}</>
          </IntlProvider>,
        );
        mockDismissReview = () => {
          onCloseStart?.();
          unmount();
          onClose();
        };
        return { close: mockDismissReview };
      },
    },
    // Let clicks through so the test exercises the execution guard as well.
    Button: ({
      children,
      testID,
      loading,
      disabled,
      onPress,
    }: PropsWithChildren<{
      testID?: string;
      loading: boolean;
      disabled: boolean;
      onPress: () => void;
    }>) => (
      <button
        type="button"
        data-testid={testID}
        aria-busy={loading}
        aria-disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    useMedia: () => ({ md: false }),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    XStack: Stack,
    YStack: Stack,
    SizableText: ({
      children,
      onPress,
    }: PropsWithChildren<{ onPress?: () => void }>) =>
      onPress ? (
        <button type="button" onClick={onPress}>
          {children}
        </button>
      ) : (
        <div>{children}</div>
      ),
    Notice: () => null,
    LottieView: () => null,
    NumberSizeableText: Stack,
    Select: ({ onChange }: { onChange: (value: string) => void }) => (
      <select onChange={(event) => onChange(event.target.value)}>
        <option value="1">Normal</option>
        <option value="0">Slow</option>
        <option value="2">Fast</option>
      </select>
    ),
    Image: Object.assign(() => null, { Fallback: Stack }),
    Toast: { error: jest.fn() },
    Skeleton: () => <div role="progressbar" />,
    Divider: () => null,
  };
});
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../pages/SwapProviderMirror', () => ({
  SwapProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../components/PreSwapTokenItem', () => () => null);
jest.mock('expo-linking', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap' },
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
const mockPrepare = jest.fn<Promise<ISwapTwapPreparedPlan>, []>();
const mockRegister = jest.fn<
  Promise<{
    built: ISwapTwapPreparedPlan['preBuiltCreate'];
    alreadyBroadcastTxId?: string;
  }>,
  []
>();
const mockReceipt = jest.fn<
  Promise<ESwapTxHistoryStatus | 'unseen'>,
  [{ networkId: string; txId: string; userAddress: string; amount: string }]
>();
const mockTxState = jest.fn(async () => ({
  state: ESwapTxHistoryStatus.FAILED,
}));
const mockSend = jest.fn<
  Promise<string | { txid: string; isReplayedPayload: true }>,
  [ISendParams]
>();
const mockAttempt = jest.fn<Promise<string | undefined>, []>(
  async () => undefined,
);
const mockBuild = jest.fn<void, [IBuildParams]>();
const mockCreated = jest.fn();
const mockBalance = jest.fn(async () => [{ balanceParsed: '2' }]);
const estimate = (gasPrice = '1') => ({
  common: {
    feeDecimals: 9,
    feeSymbol: 'Gwei',
    nativeDecimals: 18,
    nativeSymbol: 'ETH',
    nativeTokenPrice: 2000,
  },
  gas: [{ gasPrice, gasLimit: '120000' }],
});
const mockEstimate = jest.fn(async () => estimate());
type ISendParams = {
  unsignedTx: IUnsignedTxPro;
  preserveBroadcastTxIdOnError?: boolean;
};
type IBuildParams = {
  wrappedInfo?: IWrappedInfo;
  encodedTx?: IEncodedTx;
  prevNonce?: number;
};
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSwap: {
    prepareTwapReviewPlan: () => mockPrepare(),
    prepareTwapCreateRegistration: () => mockRegister(),
    discardPendingTwapRegistration: jest.fn(),
    fetchSwapNativeTokenConfig: async () => ({ reserveGas: '0.01' }),
    assertTwapDirectTxAllowed: jest.fn(),
    fetchTxState: () => mockTxState(),
    getTwapWrapAttemptTxId: () => mockAttempt(),
    fetchTwapWrapReceipt: (params: Parameters<typeof mockReceipt>[0]) =>
      mockReceipt(params),
    recordTwapCreateBroadcast: async (params: { createTxId: string }) => ({
      createTxId: params.createTxId,
    }),
  },
  serviceSend: {
    prepareSendConfirmUnsignedTx: async (params: IBuildParams) => {
      mockBuild(params);
      const { encodedTx, wrappedInfo } = params;
      return {
        encodedTx: wrappedInfo
          ? {
              from: wrappedInfo.from,
              to: wrappedInfo.contract,
              data: '0xd0e30db0',
              value: '0xde0b6b3a7640000',
            }
          : encodedTx,
        nonce: 43,
        uuid: generateUUID(),
      };
    },
    updateUnsignedTx: async ({ unsignedTx }: ISendParams) => unsignedTx,
    precheckUnsignedTxs: jest.fn(),
    signAndSendTransaction: async (params: ISendParams) => {
      const sent = await mockSend(params);
      return {
        ...(typeof sent === 'string' ? { txid: sent } : sent),
        rawTx: '0x1234',
        encodedTx: params.unsignedTx.encodedTx,
      };
    },
    buildDecodedTx: jest.fn(),
  },
  serviceHistory: { saveSendConfirmHistoryTxs: jest.fn() },
  serviceTransaction: { verifyTransaction: jest.fn() },
  serviceGas: {
    buildEstimateFeeParams: jest.fn(),
    estimateFee: () => mockEstimate(),
  },
  serviceToken: {
    fetchTokensDetails: () => mockBalance(),
  },
}));

const fromToken = {
  networkId: 'evm--1',
  symbol: 'USDC',
  decimals: 6,
  contractAddress: '0x01',
};
const toToken = { ...fromToken, symbol: 'USDT', contractAddress: '0x02' };
const userAddress = '0x99f2c780ff000000000000000000000000000001';
const eth = {
  networkId: 'evm--1',
  symbol: 'ETH',
  decimals: 18,
  contractAddress: '',
  isNative: true,
};
const weth = {
  ...eth,
  symbol: 'WETH',
  contractAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  isNative: false,
};
const built = {
  tx: { to: COMPOSABLE_COW_POLLER_ADDRESS, data: '0x1234', value: '0' },
  twapSalt: '0x05',
  twapStaticInput: '0x06',
  singleOrderHash: '0x07',
  orderId: 'order-id',
};

function openReview({
  native = false,
  accountId = 'hd-1--evm--1',
  priceProtectionPercent = 5,
  highProtectionConfirmedAtMs,
  receivingAddress,
  quoteShowTip,
  swapSource,
}: {
  native?: boolean;
  accountId?: string;
  priceProtectionPercent?: number;
  highProtectionConfirmedAtMs?: number;
  receivingAddress?: string;
  quoteShowTip?: IQuoteTip;
  swapSource?: ESwapSource;
} = {}) {
  showTwapReviewDialog({
    title: 'Review',
    onOrderCreated: mockCreated,
    onDismissStart: mockDismissStart,
    snapshot: {
      swapSource,
      accountId,
      userAddress,
      receivingAddress,
      storeName: EJotaiContextStoreNames.swap,
      fromToken: native ? eth : fromToken,
      toToken,
      fromAmount: native ? '1' : '10',
      numberOfParts: 2,
      intervalSeconds: 300,
      priceProtectionPercent,
      protectionMode: 'percent',
      highProtectionConfirmedAtMs,
      quote: {
        quoteShowTip,
        provider: SWAP_TWAP_PROVIDER,
        fromTokenInfo: native ? weth : fromToken,
        shouldWrappedToken: native ? weth : undefined,
        toTokenInfo: toToken,
        toAmount: '9.98',
        raw: {},
      },
    },
  });
  return screen.getByRole(
    'button',
    quoteShowTip ? { name: 'Continue' } : undefined,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWindowHeight = 800;
});

it.each([0.01, 40, 50, 80, 99.99])(
  'reports the exact protection percentage %s when review opens',
  (priceProtectionPercent) => {
    const open = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewOpen');
    mockPrepare.mockReturnValueOnce(
      Promise.withResolvers<ISwapTwapPreparedPlan>().promise,
    );
    openReview({ priceProtectionPercent });
    expect(open.mock.calls[0][0].protectionRange).toBe(priceProtectionPercent);
  },
);

it('times the visible tip separately while preparing the review in parallel', async () => {
  jest.useFakeTimers();
  const open = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewOpen');
  const ready = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewReady');
  const close = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewClose');
  const swapSource = ESwapSource.TOKEN_DETAIL;
  try {
    mockPrepare.mockResolvedValueOnce({
      effectiveSellToken: fromToken,
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      requiredApproveAmount: '10',
      needsApprove: false,
      shouldResetApprove: false,
      preBuiltCreate: built,
    });
    const proceed = openReview({
      quoteShowTip: { title: 'Check price' },
      swapSource,
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(8000);
    });
    expect(mockPrepare).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    fireEvent.click(proceed);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toMatchObject({
      swapSource,
      tipWaitMs: 8000,
      openDelayMs: 8000,
    });
    expect(ready.mock.calls[0][0]).toMatchObject({
      swapSource,
      status: 'ready',
      totalMs: 0,
    });
    mockDismissReview();
    expect(close.mock.calls[0][0]).toMatchObject({ swapSource });
  } finally {
    jest.useRealTimers();
  }
});

it('leaves a cancelled tip outside the review funnel', () => {
  const open = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewOpen');
  const close = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewClose');
  const cancel = jest.spyOn(
    defaultLogger.swap.valueDropTip,
    'valueDropTipCancel',
  );
  mockPrepare.mockReturnValueOnce(
    Promise.withResolvers<ISwapTwapPreparedPlan>().promise,
  );
  openReview({
    quoteShowTip: { title: 'Check price', showCancelButton: true },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it('suppresses a late build error from a closed review', async () => {
  const close = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewClose');
  const stale = Promise.withResolvers<ISwapTwapPreparedPlan>();
  mockPrepare.mockReturnValueOnce(stale.promise);
  openReview();
  mockDismissReview();
  expect(mockDismissStart).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledWith(
    expect.objectContaining({ closeStage: 'loading', closeReason: 'user' }),
  );

  const error = Object.assign(new Error('Build failed'), { autoToast: true });
  await act(async () => {
    stale.reject(error);
  });
  expect(error.autoToast).toBe(false);
  expect(Toast.error).not.toHaveBeenCalled();
});

it('keeps an automatically reported build failure blocked without a second toast', async () => {
  mockPrepare.mockRejectedValueOnce(
    Object.assign(new Error('Build failed'), { autoToast: true }),
  );
  const button = openReview();
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
  expect(Toast.error).not.toHaveBeenCalled();
  expect(button.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button);
  expect(mockRegister).not.toHaveBeenCalled();
});

it('passes the full sub-cent network fee to the fiat formatter', async () => {
  mockPrepare.mockResolvedValueOnce({
    effectiveSellToken: fromToken,
    allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    requiredApproveAmount: '10',
    needsApprove: false,
    shouldResetApprove: false,
    preBuiltCreate: built,
  });
  mockEstimate.mockResolvedValueOnce(estimate('0.01'));
  openReview();
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
  expect(screen.getByText('0.0024')).toBeTruthy();
});

it('blocks creation after preparation fails and allows it after a successful reopen', async () => {
  const ready = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewReady');
  const open = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewOpen');
  const confirm = jest.spyOn(
    defaultLogger.swap.swapReview,
    'swapReviewConfirm',
  );
  const first = Promise.withResolvers<ISwapTwapPreparedPlan>();
  mockPrepare.mockReturnValueOnce(first.promise).mockResolvedValueOnce({
    effectiveSellToken: fromToken,
    allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    requiredApproveAmount: '10',
    needsApprove: false,
    shouldResetApprove: false,
    preBuiltCreate: built,
  });
  mockEstimate.mockRejectedValueOnce(new Error('Estimate unavailable'));
  mockRegister.mockRejectedValueOnce(new Error('User rejected'));

  const button = openReview();
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(button.getAttribute('aria-busy')).toBe('false');
  expect(screen.getByRole('progressbar')).toBeTruthy();
  fireEvent.click(button);
  expect(mockRegister).not.toHaveBeenCalled();

  await act(async () => {
    first.reject(new Error('Preparation failed'));
  });
  expect(Toast.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(button.getAttribute('aria-busy')).toBe('false');
  expect(button.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button);
  expect(mockRegister).not.toHaveBeenCalled();

  cleanup();
  const reopened = openReview({
    swapSource: ESwapSource.WALLET_HOME,
    receivingAddress: userAddress.replace('f', 'F'),
  });
  await waitFor(() =>
    expect(reopened.getAttribute('aria-disabled')).toBe('false'),
  );
  await act(async () => {
    fireEvent.click(reopened);
  });
  expect(mockRegister).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(2);
  expect(open.mock.calls[1][0].isAddReceiveAddress).toBe(false);
  expect(open.mock.calls[1][0]).not.toHaveProperty('tipWaitMs');
  expect(confirm.mock.calls[0][0]).toMatchObject({
    swapSource: ESwapSource.WALLET_HOME,
    protectionRange: 5,
    highProtectionConfirmed: false,
  });
  expect(confirm.mock.calls[0][0]).not.toHaveProperty(
    'highProtectionConfirmedAtMs',
  );
  expect(open.mock.calls[0][0]).toMatchObject({
    swapType: 'TWAP',
    numberOfParts: 2,
    intervalSeconds: 300,
    protectionRange: 5,
  });
  expect(ready.mock.calls.map(([event]) => event.status)).toEqual([
    'error',
    'ready',
  ]);
  expect(ready.mock.calls[0][0].blockedReason).toBe('preparationFailed');
  expect(ready.mock.calls[1][0].needApprove).toBe(false);
});

describe('native TWAP wrap', () => {
  const txId = `0x${'1'.repeat(64)}`;
  const createTxId = `0x${'3'.repeat(64)}`;
  const receipt = {
    networkId: eth.networkId,
    accountId: 'hd-1--evm--1',
    uuid: expect.any(String),
    userAddress,
    amount: '1',
    txId,
  };
  const sentTransactions = () =>
    mockSend.mock.calls.map(([{ unsignedTx }]) => unsignedTx.encodedTx);
  const sentUuids = () =>
    mockSend.mock.calls.map(([{ unsignedTx }]) => unsignedTx.uuid);
  const wrap = {
    from: userAddress,
    to: weth.contractAddress,
    data: '0xd0e30db0',
  };

  beforeEach(async () => {
    jest.useFakeTimers();
    mockPrepare.mockResolvedValue({
      wrappedToken: weth,
      effectiveSellToken: weth,
      requiredApproveAmount: '1',
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      needsApprove: false,
      shouldResetApprove: false,
      preBuiltCreate: built,
    });
    mockRegister.mockResolvedValue({ built });
    mockAttempt.mockReset().mockResolvedValue(undefined);
    mockSend
      .mockReset()
      .mockResolvedValueOnce(txId)
      .mockResolvedValue(createTxId);
    mockReceipt.mockReset().mockResolvedValue(ESwapTxHistoryStatus.PENDING);
    openReview({ native: true });
    await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function submit(name = 'Create TWAP order') {
    const button = screen.getByRole('button', { name });
    expect(button.getAttribute('aria-disabled')).not.toBe('true');
    await act(async () => {
      fireEvent.click(button);
      await jest.advanceTimersByTimeAsync(40_000);
    });
  }

  async function finishPendingWrap() {
    mockReceipt.mockClear().mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
    await submit();
    expect(sentTransactions()).toMatchObject([wrap, built.tx]);
    expect(mockReceipt).toHaveBeenCalledWith(receipt);
    expect(mockTxState).not.toHaveBeenCalled();
    expect(mockCreated).toHaveBeenCalledWith({ createTxId });
  }

  it('records the gas blocker and the first usable fee preset in the same review', async () => {
    cleanup();
    const ready = jest
      .spyOn(defaultLogger.swap.swapReview, 'swapReviewReady')
      .mockClear();
    const confirm = jest.spyOn(
      defaultLogger.swap.swapReview,
      'swapReviewConfirm',
    );
    // Two steps fit in 0.00018 ETH only after switching to the lower fee.
    const fees = {
      ...estimate(),
      gas: [...estimate('0.5').gas, ...estimate('1').gas],
    };
    for (let i = 0; i < 2; i += 1) {
      mockBalance.mockResolvedValueOnce([{ balanceParsed: '1.00018' }]);
      mockEstimate.mockResolvedValueOnce(fees).mockResolvedValueOnce(fees);
    }
    const button = openReview({ native: true });
    await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '0' } });
    await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
    mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
    await submit();
    const { reviewSessionId } = confirm.mock.calls[0][0];
    expect(
      ready.mock.calls.map(([item]) => [
        item.reviewSessionId,
        item.status,
        item.blockedReason,
      ]),
    ).toEqual([
      [reviewSessionId, 'error', 'gasShortfall'],
      [reviewSessionId, 'ready', undefined],
    ]);
    expect(mockCreated).toHaveBeenCalledTimes(1);
  });

  it('links retries to a single confirmation and records only the persisted submission', async () => {
    cleanup();
    const open = jest
      .spyOn(defaultLogger.swap.swapReview, 'swapReviewOpen')
      .mockClear();
    const protection = {
      protectionMode: 'percent',
      protectionRange: 50.25,
      highProtectionConfirmed: true,
      highProtectionConfirmedAtMs: Date.now() - 5000,
    };
    openReview({
      native: true,
      priceProtectionPercent: protection.protectionRange,
      highProtectionConfirmedAtMs: protection.highProtectionConfirmedAtMs,
    });
    await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
    expect(open.mock.calls[0][0]).toMatchObject(protection);
    const confirm = jest.spyOn(
      defaultLogger.swap.swapReview,
      'swapReviewConfirm',
    );
    const close = jest.spyOn(defaultLogger.swap.swapReview, 'swapReviewClose');
    const report = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapSubmitResult',
    );
    await submit();
    await finishPendingWrap();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toMatchObject(protection);
    const { reviewSessionId } = confirm.mock.calls[0][0];
    expect(report.mock.calls.map(([event]) => event)).toEqual([
      {
        ...protection,
        reviewSessionId,
        attempt: 1,
        status: 'pending',
        stage: 'wrap',
        durationMs: expect.any(Number),
      },
      {
        ...protection,
        reviewSessionId,
        attempt: 2,
        status: 'recorded',
        stage: 'persist',
        hasTxId: true,
        durationMs: expect.any(Number),
      },
    ]);
    expect(close).not.toHaveBeenCalled();
  });

  it('records recovery without sending a second transaction even when reporting throws', async () => {
    mockRegister.mockResolvedValueOnce({
      built,
      alreadyBroadcastTxId: createTxId,
    });
    const report = jest
      .spyOn(defaultLogger.swap.swapTwap, 'swapTwapSubmitResult')
      .mockImplementationOnce(() => {
        throw new OneKeyLocalError('telemetry unavailable');
      });
    await submit();
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockCreated).toHaveBeenCalledWith({ createTxId });
    expect(mockDismissStart).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'persist', status: 'recorded' }),
    );
  });

  it('starts one wrap for two clicks in the same render', async () => {
    const report = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapSubmitResult',
    );
    const confirm = screen.getByRole('button');
    expect(confirm.getAttribute('aria-disabled')).toBe('false');
    await act(async () => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      await jest.advanceTimersByTimeAsync(40_000);
    });
    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(sentTransactions()).toMatchObject([wrap]);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('rechecks the original hash across pending and unavailable receipts before creating', async () => {
    const checkPending = async () => {
      mockReceipt.mockClear();
      await submit();
      expect(sentTransactions()).toMatchObject([wrap]);
      expect(mockReceipt).toHaveBeenLastCalledWith(receipt);
      expect(mockCreated).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    };
    await checkPending();
    await checkPending();
    mockReceipt.mockRejectedValue(new Error('Receipt unavailable'));
    await checkPending();
    await finishPendingWrap();
  });

  it('chains the wrap nonce only during the original execution', async () => {
    mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
    await submit();
    expect(mockBuild.mock.calls.at(-1)?.[0].prevNonce).toBe(43);
  });

  it('lets the background refresh the nonce when another transfer can have landed between clicks', async () => {
    await submit();
    await finishPendingWrap();
    expect(mockBuild.mock.calls.at(-1)?.[0].prevNonce).toBeUndefined();
  });

  it('retries only creation after the wrap succeeds and creation fails', async () => {
    mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
    mockSend.mockRejectedValueOnce(new Error('Create failed'));
    await submit();
    expect(sentTransactions()).toMatchObject([wrap, built.tx]);
    await submit('Retry');
    expect(mockReceipt).toHaveBeenCalledTimes(1);
    expect(sentTransactions()).toMatchObject([wrap, built.tx, built.tx]);
    expect(mockCreated).toHaveBeenCalledWith({ createTxId });
  });

  it('ignores a late fee selection while the deposit response is in flight', async () => {
    const sent = Promise.withResolvers<string>();
    mockSend
      .mockReset()
      .mockReturnValueOnce(sent.promise)
      .mockResolvedValue(createTxId);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(sentTransactions()).toMatchObject([wrap]);
    mockBalance.mockResolvedValue([{ balanceParsed: '0.05' }]);
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), {
        target: { value: '2' },
      });
    });
    mockBalance.mockResolvedValue([{ balanceParsed: '2' }]);
    await act(async () => {
      sent.resolve(txId);
      await jest.advanceTimersByTimeAsync(40_000);
    });
    await finishPendingWrap();
  });

  it.each([true, false])(
    'does not reserve the deposited ETH again when the fee preset changes (lost response: %s)',
    async (lost) => {
      if (lost)
        mockSend
          .mockReset()
          .mockRejectedValueOnce(new Error('Bridge disconnected'))
          .mockResolvedValue(createTxId);
      await submit();
      if (lost) mockAttempt.mockResolvedValueOnce(txId);
      mockBalance.mockResolvedValueOnce([{ balanceParsed: '0.05' }]);
      fireEvent.change(screen.getByRole('combobox'), {
        target: { value: '2' },
      });
      await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
      await finishPendingWrap();
    },
  );

  it.each(['Network timeout', 'User cancelled'])(
    'reconciles the signed hash after an uncertain broadcast error (%s)',
    async (message) => {
      const report = jest.spyOn(
        defaultLogger.swap.swapTwap,
        'swapTwapSubmitResult',
      );
      mockSend
        .mockReset()
        .mockRejectedValueOnce(
          withBroadcastTxContext(new Error(message), {
            networkId: eth.networkId,
            txId,
          }),
        )
        .mockResolvedValue(createTxId);
      await submit();
      await finishPendingWrap();
      expect(report.mock.calls.map(([item]) => item.status)).toEqual([
        'pending',
        'recorded',
      ]);
      expect(mockSend).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          preserveBroadcastTxIdOnError: true,
          isTwapWrap: true,
        }),
      );
    },
  );

  it.each(['Retry', 'Create TWAP order'])(
    'lets %s sign again after an internal device fails before broadcast',
    async (action) => {
      mockSend
        .mockReset()
        .mockRejectedValueOnce(
          createSwapReviewSigningFailure(new Error('Device disconnected')),
        )
        .mockResolvedValueOnce(txId)
        .mockResolvedValueOnce(createTxId);
      await submit();
      expect(mockReceipt).not.toHaveBeenCalled();
      mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
      await submit(action);
      expect(sentTransactions()).toMatchObject([wrap, wrap, built.tx]);
      expect(mockAttempt).not.toHaveBeenCalled();
      expect(mockCreated).toHaveBeenCalledWith({ createTxId });
    },
  );

  it('recovers a signed wrap without a broadcast acknowledgement after a bridge error', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(new Error('Bridge disconnected'))
      .mockResolvedValue(createTxId);
    await submit();
    mockAttempt
      .mockRejectedValueOnce(new Error('Record unavailable'))
      .mockResolvedValueOnce(txId);
    await submit();
    expect(sentTransactions()).toMatchObject([wrap]);
    await finishPendingWrap();
  });

  it('blocks another external deposit on a lost response but permits a rejected signature to retry', async () => {
    cleanup();
    const report = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapSubmitResult',
    );
    openReview({ native: true, accountId: `external--60--${userAddress}` });
    await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
    mockSend
      .mockReset()
      .mockRejectedValueOnce({ code: 4001 })
      .mockRejectedValueOnce(new Error('Wallet disconnected'));
    await submit();
    await submit();
    const confirm = screen.getByRole('button', { name: 'Create TWAP order' });
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockCreated).not.toHaveBeenCalled();
    expect(report.mock.calls.map(([item]) => item.status)).toEqual([
      'rejected',
      'failed',
    ]);
  });

  it('does not treat cancellation text in a lost internal response as proof of no submission', async () => {
    const report = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapSubmitResult',
    );
    mockSend.mockReset().mockRejectedValueOnce(new Error('User cancelled'));
    await submit();
    await submit();
    expect(report.mock.calls.map(([item]) => item.status)).toEqual([
      'pending',
      'pending',
    ]);
    expect(sentTransactions()).toMatchObject([wrap]);
    expect(mockAttempt).toHaveBeenCalled();
  });

  it('keeps checking for a lost response even if the broadcast record is unavailable', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(new Error('Bridge disconnected'))
      .mockResolvedValue(createTxId);
    await submit();
    await submit('Retry');
    await submit();
    expect(sentTransactions()).toMatchObject([wrap]);
    expect(mockCreated).not.toHaveBeenCalled();
    mockAttempt.mockResolvedValueOnce(txId);
    await finishPendingWrap();
  });

  it('does not advance the rebuilt nonce when the background replays a wrap', async () => {
    mockSend
      .mockReset()
      .mockResolvedValueOnce({ txid: txId, isReplayedPayload: true })
      .mockResolvedValue(createTxId);
    mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
    await submit();
    expect(mockReceipt).toHaveBeenCalledWith(receipt);
    expect(mockBuild.mock.calls.at(-1)?.[0].prevNonce).toBeUndefined();
    expect(mockCreated).toHaveBeenCalledWith({ createTxId });
  });

  it.each(['Retry', 'Create TWAP order'])(
    'only replays a refused wrap with its original hash and UUID on %s',
    async (action) => {
      mockSend
        .mockReset()
        .mockRejectedValueOnce(
          toNativeErrorObject(
            toPlainErrorObject(
              withBroadcastTxContext(
                new OneKeyServerApiError({ code: 40_049 }),
                {
                  networkId: eth.networkId,
                  txId,
                  replayTwapWrap: true,
                },
              ),
            ),
          ),
        )
        .mockResolvedValueOnce({ txid: txId, isReplayedPayload: true })
        .mockResolvedValue(createTxId);
      await submit();
      mockReceipt
        .mockResolvedValueOnce('unseen')
        .mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
      await submit(action);
      expect(mockSend).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ twapWrapReplayTxId: txId }),
      );
      const [first, retry] = sentUuids();
      expect(retry).toBeTruthy();
      expect(retry).toBe(first);
      expect(sentTransactions()).toMatchObject([wrap, wrap, built.tx]);
      expect(mockCreated).toHaveBeenCalledWith({ createTxId });
    },
  );

  it('keeps the same hash on a single-source revert and skips replay when the original lands', async () => {
    await submit();
    mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.FAILED);
    await submit();
    await finishPendingWrap();
  });

  it('does not relay a custom RPC send on a Wallet reporting error', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(
        withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
          networkId: eth.networkId,
          txId,
        }),
      )
      .mockResolvedValue(createTxId);
    await submit();
    await submit('Retry');
    expect(sentTransactions()).toMatchObject([wrap]);
    await finishPendingWrap();
  });

  it.each([
    { price: '0.5', balance: '1.00018', allowed: true },
    { price: '2', balance: '1.00030', allowed: false },
  ])(
    'reserves the signed wrap at $price Gwei plus create gas on retry without repricing',
    async ({ price, balance, allowed }) => {
      // Both steps preview at 1 Gwei. Signing estimates the wrap again.
      mockEstimate.mockResolvedValueOnce(estimate(price));
      mockSend
        .mockReset()
        .mockRejectedValueOnce(
          withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
            networkId: eth.networkId,
            txId,
            replayTwapWrap: true,
          }),
        )
        .mockResolvedValueOnce({ txid: txId, isReplayedPayload: true })
        .mockResolvedValue(createTxId);
      await submit();
      mockBalance.mockResolvedValueOnce([{ balanceParsed: balance }]);
      mockReceipt.mockResolvedValue('unseen');
      await submit('Retry');
      expect(mockSend).toHaveBeenCalledTimes(allowed ? 2 : 1);
      if (!allowed) {
        expect(Toast.error).toHaveBeenLastCalledWith(
          expect.objectContaining({ toastId: 'twap-insufficient-gas-evm--1' }),
        );
        await submit();
      }
      expect(mockSend).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ twapWrapReplayTxId: txId }),
      );
      mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
      await submit();
      expect(sentTransactions()).toMatchObject([wrap, wrap, built.tx]);
    },
  );

  it('still reserves create gas after preview balance and create estimation both fail', async () => {
    mockEstimate
      .mockResolvedValueOnce(estimate())
      .mockRejectedValueOnce(new Error('Create gas unavailable'))
      .mockResolvedValueOnce(estimate('0.5'));
    mockBalance.mockRejectedValueOnce(new Error('Balance unavailable'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } });
    await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
    mockSend
      .mockReset()
      .mockRejectedValueOnce(
        withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
          networkId: eth.networkId,
          txId,
          replayTwapWrap: true,
        }),
      )
      .mockResolvedValue(createTxId);
    await submit();
    mockBalance.mockResolvedValueOnce([{ balanceParsed: '1.00006' }]);
    mockReceipt.mockResolvedValue('unseen');
    await submit('Retry');
    expect(sentTransactions()).toMatchObject([wrap]);
    expect(Toast.error).toHaveBeenLastCalledWith(
      expect.objectContaining({ toastId: 'twap-insufficient-gas-evm--1' }),
    );
    await finishPendingWrap();
  });

  it('reserves the original wrap amount and gas when repricing a refused deposit', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(
        withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
          networkId: eth.networkId,
          txId,
          replayTwapWrap: true,
        }),
      )
      .mockResolvedValue(createTxId);
    await submit();
    mockBalance.mockResolvedValueOnce([{ balanceParsed: '1.00015' }]);
    const reprice = async (value: string) => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value } });
      await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
    };
    await reprice('2');
    mockReceipt.mockResolvedValue('unseen');
    mockBalance.mockResolvedValueOnce([{ balanceParsed: '1.00015' }]);
    await submit();
    expect(sentTransactions()).toMatchObject([wrap]);
    expect(Toast.error).toHaveBeenLastCalledWith(
      expect.objectContaining({ toastId: 'twap-insufficient-gas-evm--1' }),
    );
    // A delayed success must be reachable without a second fee change.
    await finishPendingWrap();
  });

  it('can check the original again after a failed receipt read while repricing', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(
        withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
          networkId: eth.networkId,
          txId,
          replayTwapWrap: true,
        }),
      )
      .mockResolvedValue(createTxId);
    await submit();
    mockReceipt.mockRejectedValueOnce(new Error('unavailable'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } });
    await waitForElementToBeRemoved(() => screen.queryByRole('progressbar'));
    await finishPendingWrap();
  });

  it('can replay the same bytes again after another explicit refusal', async () => {
    const refused = () =>
      withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
        networkId: eth.networkId,
        txId,
        replayTwapWrap: true,
      });
    mockSend
      .mockReset()
      .mockRejectedValueOnce(refused())
      .mockRejectedValueOnce(refused())
      .mockResolvedValueOnce({ txid: txId, isReplayedPayload: true })
      .mockResolvedValue(createTxId);
    await submit();
    mockReceipt
      .mockResolvedValueOnce('unseen')
      .mockResolvedValueOnce('unseen')
      .mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
    await submit('Retry');
    await submit('Retry');
    expect(mockSend).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ twapWrapReplayTxId: txId }),
    );
    expect(mockCreated).toHaveBeenCalledWith({ createTxId });
  });

  it('consumes the relay permission even if the relay response is lost', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(
        withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
          networkId: eth.networkId,
          txId,
          replayTwapWrap: true,
        }),
      )
      .mockRejectedValueOnce(new Error('Response lost'))
      .mockResolvedValue(createTxId);
    await submit();
    mockReceipt.mockResolvedValue('unseen');
    await submit('Retry');
    await submit('Retry');
    expect(sentTransactions()).toMatchObject([wrap, wrap]);
    mockReceipt.mockResolvedValue(ESwapTxHistoryStatus.SUCCESS);
    await submit();
    expect(sentTransactions()).toMatchObject([wrap, wrap, built.tx]);
    expect(mockCreated).toHaveBeenCalledWith({ createTxId });
  });

  it('holds even the original bytes when a refused wrap has a competing transaction', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(
        withBroadcastTxContext(new OneKeyServerApiError({ code: 40_049 }), {
          networkId: eth.networkId,
          txId,
          replayTwapWrap: true,
        }),
      )
      .mockResolvedValue(createTxId);
    await submit();
    await submit('Retry');
    expect(sentTransactions()).toMatchObject([wrap]);
    await finishPendingWrap();
  });

  it('checks a refused deposit before replaying it', async () => {
    mockSend
      .mockReset()
      .mockRejectedValueOnce(
        withBroadcastTxContext(new OneKeyServerApiError({ code: 40_016 }), {
          networkId: eth.networkId,
          txId,
          replayTwapWrap: true,
        }),
      )
      .mockResolvedValue(createTxId);
    await submit();
    await finishPendingWrap();
  });
});

// OK-69994: short desktop/web windows must cap the review body inside a
// Dialog.ScrollView while keeping the primary button pinned outside it
it('caps the review body in a Dialog.ScrollView and keeps the confirm button pinned outside it in short windows (OK-69994)', async () => {
  mockWindowHeight = 450;
  mockPrepare.mockResolvedValueOnce({
    wrappedToken: weth,
    effectiveSellToken: weth,
    allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    requiredApproveAmount: '1',
    needsApprove: true,
    shouldResetApprove: false,
    preBuiltCreate: built,
  });
  openReview({ native: true });
  await waitFor(() => expect(mockPrepare).toHaveBeenCalledTimes(1));

  const scrollRegion = screen.getByTestId('swap-twap-review-scroll');
  const confirmBtn = screen.getByTestId('swap-twap-confirm-btn');
  // 450 * 0.9 - 120 (up to 2-line header/padding) - 60 (button+gap) = 225 <= 405 card cap
  expect(scrollRegion.getAttribute('data-max-height')).toBe('225');
  expect(scrollRegion.contains(confirmBtn)).toBe(false);
  mockDismissReview();
});

it('caps the quote warning tip in a Dialog.ScrollView in short windows (OK-69994)', () => {
  mockWindowHeight = 500;
  mockPrepare.mockResolvedValueOnce({
    effectiveSellToken: fromToken,
    allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    requiredApproveAmount: '10',
    needsApprove: false,
    shouldResetApprove: false,
    preBuiltCreate: built,
  });
  openReview({ quoteShowTip: { title: 'Check price' } });

  const tipScroll = screen.getByTestId('swap-twap-tip-scroll');
  // 500 * 0.9 - 120 (header/padding) = 330 <= 450 card cap
  expect(tipScroll.getAttribute('data-max-height')).toBe('330');
  mockDismissReview();
});
