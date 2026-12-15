import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { HardwareErrorCode as ThirdPartyHardwareErrorCode } from '@onekeyfe/hwk-adapter-core/errors';

import type backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type {
  IMarketGasInfoEntry,
  estimateMarketApproveGasInfos,
  estimateMarketDirectGasInfos,
  prepareMarketDirectUnsignedTx,
  sendMarketDirectUnsignedTxs,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx';
import { buildSwapReviewState } from '@onekeyhq/kit/src/views/Swap/utils/buildSwapReviewState';
import type { getSwapRequiredNativeBalanceAmount } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { withBroadcastTxContext } from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IDustSweepSnapshot,
  IDustSweepToken,
} from '@onekeyhq/shared/types/swap/dustSweep';
import {
  EProtocolOfExchange,
  EQuoteShowTipType,
  ESwapQuoteKind,
  ESwapStepType,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
  EWrappedType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchQuoteResult,
  ISwapApproveAllowanceResponse,
} from '@onekeyhq/shared/types/swap/types';

const mockFetchQuote = jest.fn();
const mockAllowance: jest.MockedFunction<
  typeof backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay
> = jest.fn();
const mockBuild = jest.fn();
const mockWalletTokenDetails: jest.MockedFunction<
  typeof backgroundApiProxy.serviceToken.fetchTokensDetails
> = jest.fn();
const mockValidateAddress: jest.MockedFunction<
  typeof backgroundApiProxy.serviceValidator.validateAddress
> = jest.fn();
const mockTxState: jest.MockedFunction<
  typeof backgroundApiProxy.serviceSwap.fetchTxState
> = jest.fn();
const mockPayload = jest.fn();
const mockSend: jest.MockedFunction<typeof sendMarketDirectUnsignedTxs> =
  jest.fn();
const mockPrepare: jest.MockedFunction<typeof prepareMarketDirectUnsignedTx> =
  jest.fn();
const mockEstimate: jest.MockedFunction<typeof estimateMarketDirectGasInfos> =
  jest.fn();
const mockEstimateApprovals: jest.MockedFunction<
  typeof estimateMarketApproveGasInfos
> = jest.fn();
const mockHistory = jest.fn();
const mockBlockNotification = jest.fn();
const mockBalance = jest.fn();
const mockGasRequirement: jest.MockedFunction<
  typeof getSwapRequiredNativeBalanceAmount
> = jest.fn();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNotification: { blockNotificationForTxId: mockBlockNotification },
    serviceValidator: { validateAddress: mockValidateAddress },
    serviceToken: { fetchTokensDetails: mockWalletTokenDetails },
    serviceSwap: {
      fetchApproveAllowanceForDisplay: mockAllowance,
      fetchBuildTx: mockBuild,
      fetchTxState: mockTxState,
    },
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
  () => ({ buildMarketExecutionPayload: mockPayload }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx',
  () => ({
    sendMarketDirectUnsignedTxs: mockSend,
    MarketDirectFeeOverflowError: class extends Error {},
    prepareMarketDirectUnsignedTx: mockPrepare,
    estimateMarketDirectGasInfos: mockEstimate,
    estimateMarketApproveGasInfos: mockEstimateApprovals,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Swap/hooks/swapBroadcastSuccess', () => ({
  completeBroadcastedSwapSuccess: mockHistory,
}));
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
  >('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils'),
  checkSwapLatestBalanceSufficient: mockBalance,
  getSwapRequiredNativeBalanceAmount: mockGasRequirement,
}));
jest.mock('./quote', () => ({
  ...jest.requireActual<typeof import('./quote')>('./quote'),
  fetchDustSweepQuote: mockFetchQuote,
}));

const {
  executeDustSweepItem,
  DustSweepUnknownSubmission,
  DustSweepPaused,
  DustSweepRetryableError,
  DustSweepUserCanceled,
} = require('./execution') as typeof import('./execution');

const { DustSweepSkip } = require('./quote') as typeof import('./quote');

const { MarketDirectFeeOverflowError } =
  require('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx') as typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx');

type ISendParams = Parameters<typeof sendMarketDirectUnsignedTxs>[0];
const token: IDustSweepToken = {
  key: 'dust',
  networkId: 'evm--1',
  contractAddress: '0xtoken',
  symbol: 'DUST',
  decimals: 18,
  amount: '10',
  valueUsd: '10',
  price: '1',
  suspicious: false,
};
const snapshot: IDustSweepSnapshot = {
  id: 'session',
  accountId: 'account',
  address: '0xuser',
  networkId: token.networkId,
  tokens: [token],
  slippage: 5,
  nativeToken: {
    networkId: token.networkId,
    contractAddress: '',
    symbol: 'ETH',
    decimals: 18,
    isNative: true,
    price: '1000',
  },
};
function createQuote(spender = '0xspender'): IFetchQuoteResult {
  return {
    info: { provider: 'SwapOKX', providerName: 'OKX' },
    fromTokenInfo: token,
    toTokenInfo: snapshot.nativeToken,
    fromAmount: token.amount,
    toAmount: '0.01',
    allowanceResult: { allowanceTarget: spender, amount: token.amount },
  };
}
function createAllowance(
  overrides: Partial<ISwapApproveAllowanceResponse> = {},
): ISwapApproveAllowanceResponse {
  return {
    isApproved: true,
    allowanceTarget: '0xspender',
    shouldApproveAmount: token.amount,
    approveAmounted: token.amount,
    ...overrides,
  };
}
function createOptions() {
  return {
    snapshot,
    token,
    signal: new AbortController().signal,
    onBuilding: jest.fn(),
    onSigning: jest.fn(),
    onPrepared: jest.fn(),
    onApprovalBroadcast: jest.fn(),
    onBroadcast: jest.fn(),
    onSubmissionError: jest.fn(),
    generateSwapHistoryItem: jest.fn(),
  };
}

function createScaledOptions(
  balanceParsed = '1.234567890000000001',
  balanceMultiplier: string | null = '2',
) {
  const scaledToken: IDustSweepToken = {
    ...token,
    networkId: 'evm--56',
    symbol: 'AAPLB',
    amount: '1.234567890000000001',
    balanceMultiplier: '2',
    valueUsd: '2.469135780000000002',
  };
  const scaledSnapshot: IDustSweepSnapshot = {
    ...snapshot,
    networkId: scaledToken.networkId,
    nativeToken: { ...snapshot.nativeToken, networkId: scaledToken.networkId },
    tokens: [scaledToken],
  };
  const result: IFetchQuoteResult = {
    ...createQuote(),
    fromTokenInfo: scaledToken,
    toTokenInfo: scaledSnapshot.nativeToken,
    fromAmount: scaledToken.amount,
    toAmount: '0.00246',
  };
  mockFetchQuote.mockResolvedValue(result);
  mockBuild.mockResolvedValue({
    result,
    tx: { to: '0xrouter', value: '0x0', data: '0x' },
  });
  mockWalletTokenDetails.mockResolvedValue([
    {
      info: {
        address: scaledToken.contractAddress,
        networkId: scaledToken.networkId,
        symbol: scaledToken.symbol,
        name: scaledToken.symbol,
        decimals: scaledToken.decimals,
        isNative: false,
      },
      balance: '1234567890000000001',
      balanceParsed,
      balanceMultiplier: balanceMultiplier ?? undefined,
      fiatValue: scaledToken.valueUsd,
      price: 1,
    },
  ]);
  return { ...createOptions(), token: scaledToken, snapshot: scaledSnapshot };
}

function createWrappedOptions(
  networkId = 'evm--56',
  contractAddress = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
) {
  const wrappedToken: IDustSweepToken = {
    ...token,
    networkId,
    contractAddress,
    amount: '0.001',
    symbol: 'WRAPPED',
    isNative: false,
  };
  const wrappedSnapshot: IDustSweepSnapshot = {
    ...snapshot,
    networkId,
    nativeToken: { ...snapshot.nativeToken, networkId },
    tokens: [wrappedToken],
  };
  const wrappedQuote: IFetchQuoteResult = {
    info: { provider: 'wrapped', providerName: 'Wrap Contract' },
    quoteId: 'unwrap-quote',
    protocol: EProtocolOfExchange.SWAP,
    kind: ESwapQuoteKind.SELL,
    isWrapped: true,
    fromTokenInfo: wrappedToken,
    toTokenInfo: wrappedSnapshot.nativeToken,
    fromAmount: wrappedToken.amount,
    toAmount: wrappedToken.amount,
    fee: { percentageFee: 0 },
  };
  mockFetchQuote.mockResolvedValue(wrappedQuote);
  return {
    ...createOptions(),
    token: wrappedToken,
    snapshot: wrappedSnapshot,
    wrappedQuote,
  };
}
function createGasEntry(gasLimit = '100000'): IMarketGasInfoEntry {
  return {
    encodeTx: {},
    gasInfo: {
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
      },
      gas: { gasLimit, gasPrice: '10' },
    },
  };
}
function createTronGasEntry(
  originalFee: number,
  feeDecimals = 6,
): IMarketGasInfoEntry {
  return {
    encodeTx: {},
    gasInfo: {
      common: {
        feeDecimals,
        feeSymbol: 'TRX',
        nativeDecimals: 6,
        nativeSymbol: 'TRX',
        baseFee: '0',
      },
      feeTron: {
        originalFee,
        requiredEnergy: 65_000,
        requiredBandwidth: 300,
        accountInfo: {
          energyTotal: 70_000,
          energyUsed: 0,
          freeEnergyTotal: 0,
          freeEnergyUsed: 0,
        },
        balances: {},
        tokenPrices: {},
        info: {
          orderPrice: 0,
          prices: {},
          ratio: '0',
          pledgeMinute: 0,
          payCoinAmt: 0,
          payCoinCode: '',
          extraTrxNum: 0,
          purchaseTRXFee: 0,
          exchangeFee: 0,
        },
      },
    },
  };
}
async function sendTransaction(params: ISendParams) {
  const unsignedTxs =
    params.buildUnsignedParams.wrappedInfo ||
    params.buildUnsignedParams.transfersInfo?.length
      ? [
          {
            encodedTx: {
              from: '0xuser',
              to: '0xwrapper',
              data: '0x',
              value: '0x0',
            },
          },
        ]
      : [];
  await params.validateFinalGasInfos?.([], unsignedTxs);
  if (unsignedTxs[0]) await params.validateFinalUnsignedTx?.(unsignedTxs[0]);
  await params.onBeforeSignAndSend?.();
  const approval = params.buildUnsignedParams.approveInfo;
  params.onBroadcast?.({
    txid: approval ? `approval-${mockSend.mock.calls.length - 1}` : 'swap',
    rawTx: '',
    encodedTx: null,
  });
  return [];
}

describe('Dust Sweep serial execution boundaries', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchQuote.mockReset().mockResolvedValue(createQuote());
    mockAllowance.mockReset().mockResolvedValue(createAllowance());
    mockBuild.mockReset().mockResolvedValue({ result: createQuote(), ctx: {} });
    mockValidateAddress.mockReset().mockResolvedValue('valid');
    mockWalletTokenDetails.mockReset();
    mockPayload.mockReset().mockResolvedValue({
      encodedTx: {},
      swapInfo: {},
      skipSendTransAction: false,
    });
    mockSend.mockReset().mockImplementation(sendTransaction);
    mockPrepare.mockReset().mockResolvedValue({ encodedTx: {}, nonce: 100 });
    mockEstimate.mockReset().mockImplementation(async (params) => ({
      gasInfos: [
        ...(params.approveUnsignedTxArr ?? []).map(() => createGasEntry()),
        createGasEntry('500000'),
      ],
      preparedUnsignedTx: { encodedTx: {}, nonce: 101 },
    }));
    mockEstimateApprovals.mockReset().mockImplementation(async (params) => ({
      gasInfos: params.approveUnsignedTxArr.map(() => createGasEntry()),
    }));
    mockHistory.mockReset().mockResolvedValue(undefined);
    mockBlockNotification.mockReset().mockResolvedValue(undefined);
    mockBalance
      .mockReset()
      .mockResolvedValue({ isSufficient: true, balance: '100' });
    mockGasRequirement.mockReset().mockReturnValue({
      token: snapshot.nativeToken,
      amount: '0.1',
      reserveAmount: '0.1',
      includesFromAmount: false,
    });
    mockTxState.mockReset().mockResolvedValue({
      state: ESwapTxHistoryStatus.SUCCESS,
      dealReceiveAmount: '0.009',
    });
  });

  it.each([
    ['evm--56', '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c'],
    ['evm--1', '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'],
  ])(
    'unwraps through the local wrapper builder without DEX build or approval (%s)',
    async (networkId, address) => {
      const options = createWrappedOptions(networkId, address);
      mockTxState.mockResolvedValue({
        state: ESwapTxHistoryStatus.SUCCESS,
        dealReceiveAmount: '0.001',
      });
      await expect(executeDustSweepItem(options)).resolves.toEqual({
        status: 'success',
        receivedAmount: '0.001',
        receiptUnavailable: false,
      });
      expect(mockBuild).not.toHaveBeenCalled();
      expect(mockPayload).not.toHaveBeenCalled();
      expect(mockAllowance).not.toHaveBeenCalled();
      expect(mockPrepare).not.toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledTimes(1);
      const params = mockSend.mock.calls[0][0];
      expect(params.buildUnsignedParams.encodedTx).toBeUndefined();
      expect(params.buildUnsignedParams.wrappedInfo).toEqual({
        from: options.snapshot.address,
        type: EWrappedType.WITHDRAW,
        contract: address,
        amount: '0.001',
      });
      expect(params.buildUnsignedParams.swapInfo).toMatchObject({
        sender: { amount: '0.001', token: options.token },
        receiver: { amount: '0.001', token: options.snapshot.nativeToken },
        accountAddress: options.snapshot.address,
        receivingAddress: options.snapshot.address,
        swapBuildResData: {
          orderId: 'unwrap-quote',
          result: { isWrapped: true, info: { provider: 'wrapped' } },
        },
      });
      expect(mockHistory).toHaveBeenCalledWith(
        expect.objectContaining({
          txId: 'swap',
          swapInfo: params.buildUnsignedParams.swapInfo,
        }),
      );
      expect(mockTxState).toHaveBeenCalledWith(
        expect.objectContaining({
          txId: 'swap',
          provider: 'wrapped',
          orderId: 'unwrap-quote',
          networkId,
          receivedAddress: options.snapshot.address,
        }),
      );
    },
  );

  it('rejects an OKX build that changes into wrapped instead of using the local builder', async () => {
    const options = createWrappedOptions();
    mockFetchQuote.mockResolvedValue({
      ...options.wrappedQuote,
      info: { provider: 'SwapOKX', providerName: 'OKX' },
      isWrapped: false,
    });
    mockBuild.mockResolvedValue({ result: options.wrappedQuote });
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockPayload).not.toHaveBeenCalled();
    expect(mockAllowance).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('requires existing native gas before signing an unwrap', async () => {
    const options = createWrappedOptions();
    mockBalance.mockResolvedValueOnce({ isSufficient: true, balance: '0.001' });
    mockBalance.mockResolvedValueOnce({ isSufficient: false, balance: '0' });
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'insufficientGas',
    });
    expect(options.onSigning).not.toHaveBeenCalled();
    expect(options.onBroadcast).not.toHaveBeenCalled();
    expect(mockHistory).not.toHaveBeenCalled();
  });

  it('rechecks the wrapped input balance before signing', async () => {
    const options = createWrappedOptions();
    mockBalance.mockResolvedValueOnce({ isSufficient: true, balance: '0.001' });
    mockBalance.mockResolvedValueOnce({ isSufficient: true, balance: '1' });
    mockBalance.mockResolvedValueOnce({ isSufficient: false, balance: '0' });
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'insufficientBalance',
    });
    expect(options.onSigning).not.toHaveBeenCalled();
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });

  it('rejects native spend in the actual unsigned unwrap before signing', async () => {
    const options = createWrappedOptions();
    mockSend.mockImplementation(async (params) => {
      await params.validateFinalGasInfos?.(
        [],
        [
          {
            encodedTx: {
              from: '0xuser',
              to: '0xwrapper',
              data: '0x',
              value: '0x1',
            },
          },
        ],
      );
      await params.onBeforeSignAndSend?.();
      return [];
    });
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(options.onSigning).not.toHaveBeenCalled();
    expect(mockHistory).not.toHaveBeenCalled();
  });

  it('does not infer an unwrap receipt from the 1:1 quote', async () => {
    const options = createWrappedOptions();
    mockTxState.mockResolvedValue({ state: ESwapTxHistoryStatus.SUCCESS });
    await expect(executeDustSweepItem(options)).resolves.toEqual({
      status: 'success',
      receivedAmount: undefined,
      receiptUnavailable: true,
    });
  });

  it('retains an unwrap broadcast identity when its sender fails afterwards', async () => {
    const options = createWrappedOptions();
    mockSend.mockImplementation(async (params) => {
      await sendTransaction(params);
      throw new OneKeyLocalError('Post-processing failed');
    });
    await expect(executeDustSweepItem(options)).rejects.toThrow(
      'Post-processing failed',
    );
    expect(options.onBroadcast).toHaveBeenCalledWith('swap');
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockHistory).toHaveBeenCalledTimes(1);
  });

  it('does not send an unwrap after its quote resolves into a paused queue', async () => {
    const options = createWrappedOptions();
    let allowed = true;
    mockFetchQuote.mockImplementation(async () => {
      allowed = false;
      return options.wrappedQuote;
    });
    await expect(
      executeDustSweepItem({ ...options, shouldContinue: () => allowed }),
    ).rejects.toBeInstanceOf(DustSweepPaused);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('does not sign an old preparation after the queue has stopped', async () => {
    let allowed = true;
    mockBuild.mockImplementation(async () => {
      allowed = false;
      return { result: createQuote(), ctx: {} };
    });
    const options = { ...createOptions(), shouldContinue: () => allowed };
    await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
      DustSweepPaused,
    );
    expect(mockSend).not.toHaveBeenCalled();
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it('preserves a broadcast approval but stops before signing the swap', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );
    let allowed = true;
    const options = {
      ...createOptions(),
      shouldContinue: () => allowed,
      onApprovalBroadcast: jest.fn(() => {
        allowed = false;
      }),
    };
    await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
      DustSweepPaused,
    );
    expect(options.onApprovalBroadcast).toHaveBeenCalledWith(['approval-0']);
    expect(options.onSigning).toHaveBeenCalledTimes(1);
    expect(options.onPrepared).toHaveBeenCalledTimes(1);
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });

  it('keeps tracking a broadcast swap after stopping the queue', async () => {
    let allowed = true;
    const options = {
      ...createOptions(),
      shouldContinue: () => allowed,
      onBroadcast: jest.fn(() => {
        allowed = false;
      }),
    };
    await expect(executeDustSweepItem(options)).resolves.toMatchObject({
      status: 'success',
    });
    expect(mockTxState).toHaveBeenCalledWith(
      expect.objectContaining({ txId: 'swap' }),
    );
    expect(mockHistory).toHaveBeenCalledTimes(1);
    expect(options.onSigning).toHaveBeenCalledTimes(1);
  });

  it('honors a pause before a sponsored-send fallback starts', async () => {
    let allowed = true;
    mockSend.mockImplementation(async (params) => {
      await params.onBeforeSignAndSend?.();
      allowed = false;
      // A sponsored-send fallback may invoke the submission guard again.
      await params.onBeforeSignAndSend?.();
      return [];
    });
    const options = { ...createOptions(), shouldContinue: () => allowed };
    await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
      DustSweepPaused,
    );
    expect(options.onSigning).toHaveBeenCalledTimes(1);
    expect(options.onPrepared).toHaveBeenCalledTimes(1);
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });

  it('leaves a hung preparation and ignores its late build response', async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    let resolveBuild: (value: unknown) => void = () => undefined;
    mockBuild.mockReturnValue(
      new Promise((resolve) => {
        resolveBuild = resolve;
      }),
    );
    const options = { ...createOptions(), signal: controller.signal };
    const completion = executeDustSweepItem(options).catch(
      (error: unknown) => error,
    );
    try {
      await jest.advanceTimersByTimeAsync(0);
      expect(mockBuild).toHaveBeenCalledTimes(1);
      controller.abort();
      expect(await completion).toBeInstanceOf(Error);
      resolveBuild({ result: createQuote() });
      await jest.advanceTimersByTimeAsync(0);
      expect(mockPayload).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
    } finally {
      controller.abort();
      jest.useRealTimers();
    }
  });

  it('requotes after approval confirmation and sends only the fresh build with a new gas estimate', async () => {
    mockFetchQuote
      .mockResolvedValueOnce({
        ...createQuote('0xfirst'),
        quoteResultCtx: { quote: 'before' },
      })
      .mockResolvedValueOnce({
        ...createQuote('0xfirst'),
        quoteResultCtx: { quote: 'after' },
      });
    mockAllowance.mockResolvedValueOnce(
      createAllowance({
        isApproved: false,
        allowanceTarget: '0xfirst',
        approveAmounted: '0',
      }),
    );
    mockBuild
      .mockResolvedValueOnce({
        result: { ...createQuote('0xfirst'), toAmount: '0.0099' },
        ctx: { order: 'before' },
      })
      .mockResolvedValueOnce({
        result: {
          ...createQuote('0xfirst'),
          toAmount: '0.009800000000000019',
        },
        ctx: { order: 'after' },
      });
    mockPayload
      .mockResolvedValueOnce({
        encodedTx: { data: 'old' },
        swapInfo: {},
        orderId: 'before',
      })
      .mockResolvedValueOnce({
        encodedTx: { data: 'fresh' },
        swapInfo: {},
        orderId: 'after',
      });
    mockTxState.mockImplementation(async ({ txId }) => {
      if (txId === 'approval-0') {
        expect(mockFetchQuote).toHaveBeenCalledTimes(1);
        expect(mockBuild).toHaveBeenCalledTimes(1);
        expect(mockSend).toHaveBeenCalledTimes(1);
        expect(mockBlockNotification).not.toHaveBeenCalled();
      }
      return {
        state: ESwapTxHistoryStatus.SUCCESS,
      };
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).resolves.toEqual({
      status: 'success',
      receivedAmount: '0.009310000000000018',
      receivedAmountEstimated: true,
      receiptUnavailable: false,
    });
    expect(options.onSigning).toHaveBeenCalledTimes(2);
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockFetchQuote).toHaveBeenCalledTimes(2);
    expect(mockBuild).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ quoteResultCtx: { quote: 'before' } }),
    );
    expect(mockBuild).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ quoteResultCtx: { quote: 'after' } }),
    );
    expect(mockSend.mock.calls[0][0].buildUnsignedParams.approveInfo).toEqual(
      expect.objectContaining({ spender: '0xfirst' }),
    );
    expect(mockAllowance).toHaveBeenCalledWith(
      expect.objectContaining({ spenderAddress: '0xfirst' }),
    );
    expect(mockSend.mock.calls[1][0]).toMatchObject({
      buildUnsignedParams: { encodedTx: { data: 'fresh' } },
    });
    expect(mockSend.mock.calls[1][0].gasInfos).toBeUndefined();
    expect(mockSend.mock.calls[1][0].approveUnsignedTxArr).toBeUndefined();
    expect(mockBlockNotification).toHaveBeenCalledTimes(1);
    expect(mockBlockNotification).toHaveBeenCalledWith({
      networkId: snapshot.networkId,
      tx: 'swap',
    });
    expect(mockTxState).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderId: 'after', ctx: { order: 'after' } }),
    );
  });

  it('pauses instead of sending if the rebuilt route requires another approval', async () => {
    mockAllowance.mockResolvedValue(createAllowance({ isApproved: false }));
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
      DustSweepRetryableError,
    );
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });

  it('keeps earlier approval hashes when a resumed item grants its allowance', async () => {
    mockAllowance.mockResolvedValueOnce(createAllowance({ isApproved: false }));
    const options = {
      ...createOptions(),
      pendingApprovalTxIds: ['reset-known'],
    };
    await executeDustSweepItem(options);
    expect(options.onApprovalBroadcast).toHaveBeenLastCalledWith([
      'reset-known',
      'approval-0',
    ]);
  });

  it.each(['approval', 'swap'] as const)(
    'can leave a hung %s status request without a resend',
    async (stage) => {
      jest.useFakeTimers();
      const controller = new AbortController();
      if (stage === 'approval')
        mockAllowance.mockResolvedValueOnce(
          createAllowance({ isApproved: false }),
        );
      mockTxState.mockImplementation(() => new Promise(() => undefined));
      const options = { ...createOptions(), signal: controller.signal };
      const completion = executeDustSweepItem(options).catch(
        (error: unknown) => error,
      );
      try {
        await jest.advanceTimersByTimeAsync(0);
        expect(mockTxState).toHaveBeenCalledTimes(1);
        controller.abort();
        expect(await completion).toBeInstanceOf(Error);
        expect(mockSend).toHaveBeenCalledTimes(1);
        expect(options.onSigning).toHaveBeenCalledTimes(1);
      } finally {
        controller.abort();
        jest.useRealTimers();
      }
    },
  );

  it('waits for a broadcast approval before retrying a canceled swap signature', async () => {
    mockAllowance
      .mockResolvedValueOnce(
        createAllowance({
          isApproved: false,
          allowanceTarget: '0xfirst',
          approveAmounted: '0',
        }),
      )
      .mockResolvedValueOnce(createAllowance());
    mockSend.mockImplementationOnce(async (params) => {
      await params.validateFinalGasInfos?.([]);
      await params.onBeforeSignAndSend?.();
      params.onBroadcast?.({
        txid: 'approval-0',
        rawTx: '',
        encodedTx: null,
      });
      throw Object.assign(new Error('user canceled'), {
        className: EOneKeyErrorClassNames.PasswordPromptDialogCancel,
      });
    });
    const options = createOptions();

    await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
      DustSweepUserCanceled,
    );
    expect(options.onApprovalBroadcast).toHaveBeenCalledWith(['approval-0']);

    mockSend.mockImplementationOnce(sendTransaction);
    await expect(
      executeDustSweepItem({
        ...options,
        pendingApprovalTxIds: ['approval-0'],
      }),
    ).resolves.toMatchObject({ status: 'success' });
    expect(mockTxState).toHaveBeenCalledWith({
      txId: 'approval-0',
      networkId: snapshot.networkId,
    });
    expect(mockSend.mock.calls[1][0].approveUnsignedTxArr).toBeUndefined();
  });

  it('uses the build response spender when the provider changes it', async () => {
    mockBuild.mockResolvedValue({ result: createQuote('0xchanged') });
    mockAllowance.mockResolvedValueOnce(
      createAllowance({
        isApproved: false,
        allowanceTarget: '0xchanged',
        approveAmounted: '0',
      }),
    );
    await expect(executeDustSweepItem(createOptions())).resolves.toMatchObject({
      status: 'success',
    });
    expect(
      mockSend.mock.calls[0][0].buildUnsignedParams.approveInfo,
    ).toBeDefined();
    expect(mockSend.mock.calls[1][0].approveUnsignedTxArr).toBeUndefined();
    expect(mockSend.mock.calls[0][0].buildUnsignedParams.approveInfo).toEqual(
      expect.objectContaining({ spender: '0xchanged' }),
    );
  });

  it('polls with the provider and context of the actual OKX build', async () => {
    mockBuild.mockResolvedValue({
      result: {
        ...createQuote(),
        info: { provider: 'SwapOKX', providerName: 'OKX Dex' },
      },
      ctx: { build: 'actual' },
    });
    await expect(executeDustSweepItem(createOptions())).resolves.toMatchObject({
      status: 'success',
    });
    expect(mockTxState).toHaveBeenCalledWith(
      expect.objectContaining({
        txId: 'swap',
        provider: 'SwapOKX',
        ctx: { build: 'actual' },
      }),
    );
  });

  it('retains Sweep attribution when building each quoted token', async () => {
    mockFetchQuote.mockResolvedValue({
      ...createQuote(),
      quoteResultCtx: { routeId: 'dust-route' },
    });
    await executeDustSweepItem(createOptions());
    expect(mockBuild).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'Sweep',
        tradeSource: 'swapBridge',
        provider: 'SwapOKX',
        quoteResultCtx: { routeId: 'dust-route' },
        fromToken: token,
        toToken: snapshot.nativeToken,
        fromTokenAmount: token.amount,
        userAddress: snapshot.address,
        receivingAddress: snapshot.address,
      }),
    );
  });

  it('sweeps a scaled balance using the exact Wallet quantity for approval, build, and send', async () => {
    const options = createScaledOptions();
    const { buildMarketExecutionPayload } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
    >(
      '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
    );
    mockPayload.mockImplementation(buildMarketExecutionPayload);
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );

    await expect(executeDustSweepItem(options)).resolves.toMatchObject({
      status: 'success',
    });
    expect(mockWalletTokenDetails).toHaveBeenCalledWith({
      accountId: options.snapshot.accountId,
      networkId: options.snapshot.networkId,
      contractList: [options.token.contractAddress],
      expectedAccountAddress: options.snapshot.address,
      withFrozenBalance: true,
    });
    const buildAmount = expect.objectContaining({
      fromTokenAmount: options.token.amount,
    });
    expect(mockBuild).toHaveBeenCalledTimes(2);
    expect(mockBuild).toHaveBeenNthCalledWith(1, buildAmount);
    expect(mockBuild).toHaveBeenNthCalledWith(2, buildAmount);
    expect(mockAllowance).toHaveBeenCalledWith(
      expect.objectContaining({ amount: options.token.amount }),
    );
    expect(
      mockSend.mock.calls[0][0].buildUnsignedParams.approveInfo,
    ).toMatchObject({
      amount: options.token.amount,
      tokenInfo: { balanceMultiplier: '2' },
    });
    expect(
      mockSend.mock.calls[1][0].buildUnsignedParams.swapInfo,
    ).toMatchObject({
      quoteSource: 'Sweep',
      sender: {
        amount: options.token.amount,
        token: { balanceMultiplier: '2' },
      },
    });
    expect(mockHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        swapInfo: expect.objectContaining({
          quoteSource: 'Sweep',
          sender: expect.objectContaining({ amount: options.token.amount }),
        }),
      }),
    );
  });

  it.each([
    ['1.234567890000000000', '2', 'insufficientBalance'],
    ['1.234567890000000001', '3', 'unknown'],
    ['1.234567890000000001', '0', 'unknown'],
    ['1.234567890000000001', null, 'unknown'],
    ['', '2', 'unknown'],
  ])(
    'stops a scaled swap before build when the refreshed Wallet data is unusable (%s, %s)',
    async (balance, multiplier, reason) => {
      const options = createScaledOptions(balance, multiplier);

      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason,
      });
      expect(mockBalance).not.toHaveBeenCalled();
      expect(mockBuild).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
    },
  );

  it('rejects a scaled transfer-only build with a different deposit amount', async () => {
    const options = createScaledOptions();
    mockPayload.mockResolvedValue({
      skipSendTransAction: false,
      transferInfo: {
        from: options.snapshot.address,
        to: '0xdeposit',
        amount: '1.2',
        tokenInfo: {
          networkId: options.token.networkId,
          address: options.token.contractAddress,
          decimals: options.token.decimals,
          isNative: false,
        },
      },
    });

    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('builds a routed provider quote using the same provider', async () => {
    const routedQuote = {
      ...createQuote(),
      info: { provider: 'SwapLiquidMesh', providerName: 'LiquidMesh' },
    };
    mockFetchQuote.mockResolvedValue(routedQuote);
    mockBuild.mockResolvedValue({ result: routedQuote, ctx: {} });
    await executeDustSweepItem(createOptions());
    expect(mockBuild).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'SwapLiquidMesh', source: 'Sweep' }),
    );
  });

  it('never prepares or signs a build that changes the provider from OKX', async () => {
    mockBuild.mockResolvedValue({
      result: {
        ...createQuote(),
        info: { provider: 'SwapLiquidMesh', providerName: 'LiquidMesh' },
      },
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockPayload).not.toHaveBeenCalled();
    expect(mockAllowance).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('waits for the initial approval before entering swap signing', async () => {
    jest.useFakeTimers();
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );
    mockTxState
      .mockResolvedValueOnce({ state: ESwapTxHistoryStatus.PENDING })
      .mockResolvedValue({
        state: ESwapTxHistoryStatus.SUCCESS,
        dealReceiveAmount: '0.009',
      });
    const options = createOptions();
    const operation = executeDustSweepItem(options);
    try {
      await jest.advanceTimersByTimeAsync(0);
      expect(options.onApprovalBroadcast).toHaveBeenCalledWith(['approval-0']);
      expect(options.onSigning).toHaveBeenCalledTimes(1);
      expect(options.onBroadcast).not.toHaveBeenCalled();
      expect(mockTxState).toHaveBeenCalledWith({
        txId: 'approval-0',
        networkId: snapshot.networkId,
      });
      await jest.advanceTimersByTimeAsync(3000);
      await expect(operation).resolves.toMatchObject({ status: 'success' });
      expect(options.onSigning).toHaveBeenCalledTimes(2);
      expect(options.onBroadcast).toHaveBeenCalledWith('swap');
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ESwapTxHistoryStatus.FAILED,
    ESwapTxHistoryStatus.CANCELED,
    ESwapTxHistoryStatus.EXPIRED,
    ESwapTxHistoryStatus.REFUNDED,
  ])(
    'never signs the swap after an initial approval becomes %s',
    async (state) => {
      mockAllowance.mockResolvedValueOnce(
        createAllowance({ isApproved: false, approveAmounted: '0' }),
      );
      mockTxState.mockResolvedValueOnce({ state });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'txFailed',
      });
      expect(options.onApprovalBroadcast).toHaveBeenCalledWith(['approval-0']);
      expect(options.onSigning).toHaveBeenCalledTimes(1);
      expect(options.onBroadcast).not.toHaveBeenCalled();
      expect(mockHistory).not.toHaveBeenCalled();
    },
  );

  it('stops an aborted initial approval wait without starting a swap or resending', async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );
    mockTxState.mockResolvedValue({ state: ESwapTxHistoryStatus.PENDING });
    const options = { ...createOptions(), signal: controller.signal };
    const operation = executeDustSweepItem(options);
    const completion = operation.catch((error: unknown) => error);
    try {
      await jest.advanceTimersByTimeAsync(0);
      expect(options.onApprovalBroadcast).toHaveBeenCalledWith(['approval-0']);
      controller.abort();
      expect(await completion).not.toBeInstanceOf(DustSweepUnknownSubmission);
      expect(mockSend).toHaveBeenCalledTimes(1);
      expect(options.onSigning).toHaveBeenCalledTimes(1);
      expect(options.onBroadcast).not.toHaveBeenCalled();
    } finally {
      controller.abort();
      await completion;
      jest.useRealTimers();
    }
  });

  it.each([false, true])(
    'skips excessive fees without signing, including after approval: %s',
    async (afterApproval) => {
      if (afterApproval) {
        mockAllowance.mockResolvedValueOnce(
          createAllowance({ isApproved: false, approveAmounted: '0' }),
        );
        mockSend.mockImplementationOnce(async (params) => {
          expect(params.rejectFeeInfoOverflow).toBe(true);
          await params.onBeforeSignAndSend?.();
          params.onBroadcast?.({
            txid: 'approval-known',
            rawTx: '',
            encodedTx: null,
          });
          return [];
        });
      }
      mockSend.mockImplementationOnce(async (params) => {
        expect(params.rejectFeeInfoOverflow).toBe(true);
        throw new MarketDirectFeeOverflowError();
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
        MarketDirectFeeOverflowError,
      );
      expect(options.onSigning).toHaveBeenCalledTimes(afterApproval ? 1 : 0);
      expect(options.onBroadcast).not.toHaveBeenCalled();
      expect(mockHistory).not.toHaveBeenCalled();
    },
  );

  it('preserves a known approval when its sender fails before swap signing', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );
    mockSend.mockImplementationOnce(async (params) => {
      await params.onBeforeSignAndSend?.();
      params.onBroadcast?.({
        txid: 'approval-known',
        rawTx: '',
        encodedTx: null,
      });
      throw new OneKeyLocalError('Approval history unavailable');
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toThrow(
      'Approval history unavailable',
    );
    expect(options.onApprovalBroadcast).toHaveBeenCalledWith([
      'approval-known',
    ]);
    expect(options.onPrepared).toHaveBeenCalledTimes(1);
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });

  it('preserves an API rebuild error after approval for the common collector', async () => {
    mockAllowance.mockResolvedValueOnce(createAllowance({ isApproved: false }));
    mockBuild
      .mockResolvedValueOnce({ result: createQuote() })
      .mockRejectedValueOnce({
        className: EOneKeyErrorClassNames.OneKeyServerApiError,
        message: 'API rebuild rejected',
      });
    const options = createOptions();
    const error: unknown = await executeDustSweepItem(options).catch(
      (failure: unknown) => failure,
    );
    expect(error).toMatchObject({
      message: 'API rebuild rejected',
      className: EOneKeyErrorClassNames.OneKeyServerApiError,
    });
    expect(options.onApprovalBroadcast).toHaveBeenCalledWith(['approval-0']);
    expect(options.onBroadcast).not.toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('propagates a swap request failure after a known approval', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );
    mockSend.mockImplementationOnce(async (params) => {
      await params.onBeforeSignAndSend?.();
      params.onBroadcast?.({
        txid: 'approval-known',
        rawTx: '',
        encodedTx: null,
      });
      return [];
    });
    mockSend.mockImplementationOnce(async (params) => {
      await params.onBeforeSignAndSend?.();
      throw new OneKeyLocalError('Swap transport unavailable');
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toThrow(
      'Swap transport unavailable',
    );
  });

  it('obtains fresh quotes only after a pending approval settles', async () => {
    jest.useFakeTimers();
    mockTxState
      .mockResolvedValueOnce({ state: ESwapTxHistoryStatus.PENDING })
      .mockResolvedValue({
        state: ESwapTxHistoryStatus.SUCCESS,
        dealReceiveAmount: '0.009',
      });
    const operation = executeDustSweepItem({
      ...createOptions(),
      pendingApprovalTxIds: ['approval-pending'],
    });
    try {
      await jest.advanceTimersByTimeAsync(0);
      expect(mockFetchQuote).not.toHaveBeenCalled();
      expect(mockBuild).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(3000);
      await expect(operation).resolves.toMatchObject({ status: 'success' });
      expect(mockFetchQuote).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not build or sign if a previously broadcast approval failed', async () => {
    mockTxState.mockResolvedValueOnce({
      state: ESwapTxHistoryStatus.FAILED,
      stateDetail: 'Approval execution reverted',
    });
    await expect(
      executeDustSweepItem({
        ...createOptions(),
        pendingApprovalTxIds: ['approval-failed'],
      }),
    ).rejects.toMatchObject({
      reason: 'txFailed',
      providerErrorMessage: 'Approval execution reverted',
    });
    expect(mockFetchQuote).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('accepts the latest explicit approved quote when no approval target is returned', async () => {
    const approvedQuote = {
      ...createQuote(),
      allowanceResult: undefined,
      approvedInfo: { isApproved: true },
    };
    mockFetchQuote.mockResolvedValue(approvedQuote);
    mockBuild.mockResolvedValue({ result: approvedQuote });
    await expect(executeDustSweepItem(createOptions())).resolves.toMatchObject({
      status: 'success',
    });
    expect(mockAllowance).not.toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('reports an on-chain swap failure after the confirmed approval', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );
    mockTxState
      .mockResolvedValueOnce({ state: ESwapTxHistoryStatus.SUCCESS })
      .mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
    await expect(executeDustSweepItem(createOptions())).resolves.toEqual({
      status: 'failed',
      message: undefined,
    });
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockBuild).toHaveBeenCalledTimes(2);
  });

  it('settles a reset approval before granting the exact new allowance', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({
        isApproved: false,
        approveAmounted: '1',
        shouldResetApprove: true,
      }),
    );
    const options = createOptions();
    await executeDustSweepItem(options);
    expect(options.onSigning).toHaveBeenCalledTimes(3);
    expect(mockTxState.mock.calls.map(([params]) => params.txId)).toEqual([
      'approval-0',
      'approval-1',
      'swap',
    ]);
    expect(mockSend).toHaveBeenCalledTimes(3);
    expect(
      mockSend.mock.calls.every(
        ([params]) => !params.approveUnsignedTxArr?.length,
      ),
    ).toBe(true);
    expect(
      mockSend.mock.calls.flatMap(([params]) =>
        params.buildUnsignedParams.approveInfo
          ? [params.buildUnsignedParams.approveInfo.amount]
          : [],
      ),
    ).toEqual(['0', '10']);
  });

  it('never grants allowance or signs a swap after the reset approval fails', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({
        isApproved: false,
        approveAmounted: '1',
        shouldResetApprove: true,
      }),
    );
    mockTxState.mockResolvedValueOnce({ state: ESwapTxHistoryStatus.FAILED });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'txFailed',
    });
    expect(options.onApprovalBroadcast).toHaveBeenCalledTimes(1);
    expect(options.onApprovalBroadcast).toHaveBeenCalledWith(['approval-0']);
    expect(options.onSigning).toHaveBeenCalledTimes(1);
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });

  it('builds the grant only after reset confirmation without freezing its nonce', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, shouldResetApprove: true }),
    );
    let confirmReset: (value: { state: ESwapTxHistoryStatus }) => void = () =>
      undefined;
    let notifyResetStarted: () => void = () => undefined;
    const resetStarted = new Promise<void>((resolve) => {
      notifyResetStarted = resolve;
    });
    mockTxState.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          confirmReset = resolve;
          notifyResetStarted();
        }),
    );
    const completion = executeDustSweepItem(createOptions());
    await resetStarted;
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0].buildUnsignedParams).toEqual({
      accountId: snapshot.accountId,
      networkId: snapshot.networkId,
      approveInfo: expect.objectContaining({ amount: '0' }),
    });
    confirmReset({ state: ESwapTxHistoryStatus.SUCCESS });
    await completion;
    // The shared sender builds from current account state; neither a cached
    // unsigned transaction nor a pre-reset nonce may reach the grant.
    expect(mockSend.mock.calls[1][0].buildUnsignedParams).toEqual({
      accountId: snapshot.accountId,
      networkId: snapshot.networkId,
      approveInfo: expect.objectContaining({ amount: '10' }),
    });
  });

  it.each([
    ['unavailable', 6],
    ['insufficient', 6],
    ['insufficient', 0],
    ['missing-original', 6],
    ['success', 6],
  ] as const)(
    'estimates Tron swap gas separately (%s, feeDecimals=%s)',
    async (scenario, feeDecimals) => {
      const tronToken = { ...token, networkId: 'tron--0x2b6653dc' };
      const tronSnapshot = {
        ...snapshot,
        networkId: tronToken.networkId,
        tokens: [tronToken],
        nativeToken: {
          ...snapshot.nativeToken,
          networkId: tronToken.networkId,
          symbol: 'TRX',
          decimals: 6,
        },
      };
      mockFetchQuote.mockResolvedValue({
        ...createQuote('TSpender'),
        fromTokenInfo: tronToken,
        toTokenInfo: tronSnapshot.nativeToken,
      });
      mockBuild.mockResolvedValue({
        result: {
          ...createQuote('TSpender'),
          fromTokenInfo: tronToken,
          toTokenInfo: tronSnapshot.nativeToken,
        },
      });
      mockAllowance.mockResolvedValueOnce(
        createAllowance({
          isApproved: false,
          allowanceTarget: 'TSpender',
          approveAmounted: '0',
        }),
      );
      mockTxState
        .mockResolvedValueOnce({ state: ESwapTxHistoryStatus.SUCCESS })
        .mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
      const swapGas = createTronGasEntry(19_800_000, feeDecimals);
      if (scenario === 'missing-original') swapGas.gasInfo.feeTron = undefined;
      mockEstimateApprovals.mockResolvedValueOnce({
        gasInfos: [createTronGasEntry(18_200_000, feeDecimals)],
      });
      mockEstimate.mockResolvedValueOnce({
        gasInfos: [swapGas],
        preparedUnsignedTx: { encodedTx: {} },
      });
      if (scenario === 'insufficient') {
        mockGasRequirement.mockImplementation(
          jest.requireActual<
            typeof import('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
          >('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
            .getSwapRequiredNativeBalanceAmount,
        );
        mockBalance.mockImplementation(async ({ token: checked, amount }) => ({
          isSufficient: !checked.isNative || Number(amount) <= 1,
          balance: checked.isNative ? '1' : '10',
        }));
      }
      const options = {
        ...createOptions(),
        snapshot: tronSnapshot,
        token: tronToken,
      };
      if (scenario === 'unavailable') {
        mockEstimate.mockReset();
        mockEstimate.mockRejectedValueOnce(
          new Error('Swap estimation unavailable'),
        );
        await expect(
          executeDustSweepItem({
            ...createOptions(),
            snapshot: tronSnapshot,
            token: tronToken,
          }),
        ).rejects.toThrow('Swap estimation unavailable');
        expect(mockEstimateApprovals).toHaveBeenCalledTimes(1);
        expect(mockEstimate).toHaveBeenCalledWith(
          expect.objectContaining({ approveUnsignedTxArr: undefined }),
        );
        expect(mockSend).not.toHaveBeenCalled();
        return;
      }
      if (scenario === 'insufficient' || scenario === 'missing-original') {
        await expect(executeDustSweepItem(options)).rejects.toMatchObject({
          reason: scenario === 'insufficient' ? 'insufficientGas' : 'unknown',
        });
        if (scenario === 'insufficient') {
          expect(mockBalance).toHaveBeenCalledWith(
            expect.objectContaining({ amount: '19.8' }),
          );
        }
        expect(swapGas.gasInfo.common?.baseFee).toBe('0');
        expect(mockSend).not.toHaveBeenCalled();
        expect(options.onSigning).not.toHaveBeenCalled();
        return;
      }
      await expect(
        executeDustSweepItem({
          ...createOptions(),
          snapshot: tronSnapshot,
          token: tronToken,
        }),
      ).resolves.toEqual({ status: 'failed', message: undefined });
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: tronToken.networkId,
          buildUnsignedParams: expect.objectContaining({
            approveInfo: expect.any(Object),
          }),
        }),
      );
      expect(mockSend.mock.calls[0][0].buildUnsignedParams.approveInfo).toEqual(
        expect.objectContaining({ spender: 'TSpender', isMax: false }),
      );
      expect(mockEstimateApprovals).toHaveBeenCalledTimes(1);
      expect(mockEstimate).toHaveBeenCalledWith(
        expect.objectContaining({ approveUnsignedTxArr: undefined }),
      );
    },
  );

  it('checks native gas before signing an approval', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, approveAmounted: '0' }),
    );
    mockBalance.mockImplementation(async ({ token: checkedToken }) =>
      checkedToken.isNative
        ? { isSufficient: false, balance: '0' }
        : { isSufficient: true, balance: '10' },
    );
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'insufficientGas',
    });
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'does not spend approval gas when the full budget is insufficient (reset=%s)',
    async (shouldResetApprove) => {
      mockAllowance.mockResolvedValueOnce(
        createAllowance({ isApproved: false, shouldResetApprove }),
      );
      mockGasRequirement.mockImplementation(
        jest.requireActual<
          typeof import('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
        >('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
          .getSwapRequiredNativeBalanceAmount,
      );
      mockBalance.mockImplementation(async ({ token: checked, amount }) => ({
        isSufficient: !checked.isNative || Number(amount) <= 0.003,
        balance: checked.isNative ? '0.003' : '10',
      }));
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'insufficientGas',
      });
      expect(mockBalance).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: shouldResetApprove ? '0.007' : '0.006',
        }),
      );
      expect(mockSend).not.toHaveBeenCalled();
      expect(options.onSigning).not.toHaveBeenCalled();
      expect(options.onApprovalBroadcast).not.toHaveBeenCalled();
    },
  );

  it('reserves only the remaining steps while refreshing each approval fee', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, shouldResetApprove: true }),
    );
    mockSend.mockImplementation(async (params) => {
      await params.validateFinalGasInfos?.([createGasEntry('200000')]);
      return sendTransaction({ ...params, validateFinalGasInfos: undefined });
    });
    await executeDustSweepItem(createOptions());
    expect(
      mockGasRequirement.mock.calls.map(([params]) =>
        params.gasInfos?.map((entry) => entry.gasInfo?.gas?.gasLimit),
      ),
    ).toEqual([
      ['100000', '100000', '500000'],
      ['200000', '100000', '500000'],
      ['200000', '500000'],
      ['200000'],
    ]);
    for (const [params] of mockSend.mock.calls) {
      expect(params.buildUnsignedParams.prevNonce).toBeUndefined();
      expect(params.approveUnsignedTxArr).toBeUndefined();
      expect(params.gasInfos).toBeUndefined();
    }
  });

  it('blocks an approval when refreshed gas exceeds the preflight budget', async () => {
    mockAllowance.mockResolvedValueOnce(createAllowance({ isApproved: false }));
    mockGasRequirement.mockImplementation(
      jest.requireActual<
        typeof import('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
      >('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
        .getSwapRequiredNativeBalanceAmount,
    );
    mockBalance.mockImplementation(async ({ token: checked, amount }) => ({
      isSufficient: !checked.isNative || Number(amount) <= 0.007,
      balance: checked.isNative ? '0.007' : '10',
    }));
    mockSend.mockImplementation(async (params) => {
      await params.validateFinalGasInfos?.([createGasEntry('300000')]);
      return sendTransaction({ ...params, validateFinalGasInfos: undefined });
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'insufficientGas',
    });
    expect(options.onSigning).not.toHaveBeenCalled();
    expect(options.onApprovalBroadcast).not.toHaveBeenCalled();
  });

  it('fails before approval if the combined gas estimate is incomplete', async () => {
    mockAllowance.mockResolvedValueOnce(createAllowance({ isApproved: false }));
    mockEstimate.mockResolvedValueOnce({
      gasInfos: [createGasEntry()],
      preparedUnsignedTx: { encodedTx: {} },
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('reserves a grant envelope when reset-required approval cannot be simulated yet', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, shouldResetApprove: true }),
    );
    mockEstimate.mockRejectedValueOnce(new Error('Non-zero allowance'));
    await executeDustSweepItem(createOptions());
    expect(mockEstimate).toHaveBeenCalledTimes(2);
    expect(mockEstimate.mock.calls[1][0].approveUnsignedTxArr).toHaveLength(1);
    expect(
      mockGasRequirement.mock.calls[0][0].gasInfos?.map(
        (entry) => entry.gasInfo?.gas?.gasLimit,
      ),
    ).toEqual(['100000', '200000', '1000000']);
    expect(mockSend).toHaveBeenCalledTimes(3);
    for (const [params] of mockSend.mock.calls) {
      expect(params.gasInfos).toBeUndefined();
      expect(params.approveUnsignedTxArr).toBeUndefined();
      expect(params.buildUnsignedParams.prevNonce).toBeUndefined();
    }
  });

  it('does not sign a reset when its fallback budget is insufficient', async () => {
    mockAllowance.mockResolvedValueOnce(
      createAllowance({ isApproved: false, shouldResetApprove: true }),
    );
    mockEstimate.mockRejectedValueOnce(new Error('Non-zero allowance'));
    mockGasRequirement.mockImplementation(
      jest.requireActual<
        typeof import('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
      >('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
        .getSwapRequiredNativeBalanceAmount,
    );
    mockBalance.mockImplementation(async ({ token: checked, amount }) => ({
      isSufficient: !checked.isNative || Number(amount) <= 0.007,
      balance: checked.isNative ? '0.007' : '10',
    }));
    await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject({
      reason: 'insufficientGas',
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('includes same-token fees in the source balance check', async () => {
    mockFetchQuote.mockResolvedValue({
      ...createQuote(),
      fee: {
        otherFeeInfos: [
          { token, amount: '0.25' },
          { token, amount: '0.75' },
        ],
      },
    });
    mockBalance.mockImplementation(async ({ amount }) => ({
      isSufficient: amount !== '11',
      balance: '10',
    }));
    await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject({
      reason: 'insufficientBalance',
      localError: {
        key: ETranslations.swap_page_toast_insufficient_balance_title,
        values: { token: 'DUST' },
        detail: expect.objectContaining({
          key: ETranslations.swap_page_toast_insufficient_balance_content,
        }),
      },
    });
    expect(mockBalance).toHaveBeenCalledWith(
      expect.objectContaining({ token, amount: '11' }),
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('uses the Swap balance decision when no balance is available', async () => {
    mockBalance.mockResolvedValue({ isSufficient: true });
    await expect(executeDustSweepItem(createOptions())).resolves.toMatchObject({
      status: 'success',
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('shows the Swap source balance error without a reserve hint when the source amount itself is insufficient', async () => {
    mockBalance.mockResolvedValue({
      isSufficient: false,
      balance: '9',
      tokenSymbol: 'DUST',
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject({
      reason: 'insufficientBalance',
      localError: {
        key: ETranslations.swap_page_toast_insufficient_balance_title,
        values: { token: 'DUST' },
        detail: undefined,
      },
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('rejects an undisclosed non-native fee token in the build', async () => {
    const otherToken = {
      ...token,
      key: 'other',
      contractAddress: '0xother',
      symbol: 'OTHER',
    };
    mockBuild.mockResolvedValue({
      result: {
        ...createQuote(),
        fee: { otherFeeInfos: [{ token: otherToken, amount: '1' }] },
      },
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('preserves a quote rejection without building or signing', async () => {
    const rejection = new DustSweepSkip('priceImpact');
    mockFetchQuote.mockRejectedValueOnce(rejection);
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toBe(rejection);
    expect(mockBuild).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it('preserves a build API error before approval or signing', async () => {
    mockBuild.mockResolvedValue({
      result: { ...createQuote(), errorMessage: 'Build amount is too small' },
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'noQuote',
      providerErrorMessage: 'Build amount is too small',
    });
    expect(mockSend).not.toHaveBeenCalled();
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it('requires the balance helper to preserve request errors before signing', async () => {
    const error = {
      className: EOneKeyErrorClassNames.OneKeyServerApiError,
      message: 'Balance API unavailable',
    };
    mockBalance.mockRejectedValueOnce(error);
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toBe(error);
    expect(mockBalance).toHaveBeenCalledWith(
      expect.objectContaining({ throwOnError: true }),
    );
    expect(options.onSigning).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('preserves active build risk copy before approval or signing', async () => {
    mockBuild.mockResolvedValue({
      result: {
        ...createQuote(),
        toAmount: '0.002',
        quoteShowTip: {
          type: EQuoteShowTipType.PRICE_IMPACT,
          title: 'Build risk title',
          detail: 'Build risk detail',
        },
      },
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'valueDrop',
      providerErrorMessage: 'Build risk title\nBuild risk detail',
    });
    expect(mockSend).not.toHaveBeenCalled();
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it.each([
    { fromTokenInfo: { ...token, contractAddress: '0xother' } },
    { info: { provider: 'SwapLiquidMesh', providerName: 'LiquidMesh' } },
  ])(
    'does not display build errors from another quote identity (%j)',
    async (identity) => {
      mockBuild.mockResolvedValue({
        result: {
          ...createQuote(),
          ...identity,
          errorMessage: 'Unrelated quote error',
        },
      });
      await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject(
        { providerErrorMessage: undefined },
      );
      expect(mockSend).not.toHaveBeenCalled();
    },
  );

  it('rejects undisclosed native fees in the build before approval', async () => {
    mockBuild.mockResolvedValue({
      result: {
        ...createQuote(),
        fee: {
          otherFeeInfos: [{ token: snapshot.nativeToken, amount: '0.01' }],
        },
      },
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockSend).not.toHaveBeenCalled();
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it.each([
    '1000000000000000000',
    '0xde0b6b3a7640000',
    '1',
    '0.1',
    '-0.1',
    '0x0.1',
    '1e-1000000001',
    '-1',
    'NaN',
    'Infinity',
    '',
    '0x',
    null,
    false,
  ])(
    'rejects raw EVM value %p before preparing any approval',
    async (value) => {
      mockBuild.mockResolvedValue({
        result: { ...createQuote(), fee: { otherFeeInfos: [] } },
        tx: { to: '0xother', data: '0x', value },
      });
      mockAllowance.mockResolvedValue(createAllowance({ isApproved: false }));
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'unknown',
      });
      expect(mockPayload).not.toHaveBeenCalled();
      expect(mockAllowance).not.toHaveBeenCalled();
      expect(mockPrepare).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
      expect(options.onSigning).not.toHaveBeenCalled();
      expect(mockHistory).not.toHaveBeenCalled();
    },
  );

  it.each([
    { value: '1000000000000000000' },
    { value: '0xde0b6b3a7640000' },
    { value: '0.1' },
    { value: 'NaN' },
    { value: null },
    '0xserialized',
    [],
  ])(
    'rejects invalid final EVM payload %p from an adapter',
    async (encodedTx) => {
      mockBuild.mockResolvedValue({
        result: createQuote(),
        tx: { to: '0xrouter', data: '0x', value: '0' },
      });
      mockPayload.mockResolvedValue({
        encodedTx,
        swapInfo: {},
        skipSendTransAction: false,
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'unknown',
      });
      expect(mockAllowance).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
      expect(options.onSigning).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      order: {
        swftOrder: {
          platformAddr: '0xdeposit',
          depositCoinAmt: '9.9',
          memo: 'swft-memo',
        },
        changellyOrder: {
          payinAddress: '0xother',
          amountExpectedFrom: '10',
        },
      },
      expected: { amount: '9.9', memo: 'swft-memo' },
    },
    {
      order: {
        changellyOrder: {
          payinAddress: '0xdeposit',
          amountExpectedFrom: '10',
          payinExtraId: 'changelly-memo',
        },
      },
      expected: { amount: '10', memo: 'changelly-memo' },
    },
    {
      order: {
        thorSwapCallData: {
          vault: '0xdeposit',
          amount: '10000000000000000000',
          memo: 'thor-memo',
          hasStreamingSwap: false,
        },
      },
      expected: { amount: '10', opReturn: 'thor-memo' },
    },
  ])(
    'sends a transfer-only routed order from the real builder: %j',
    async ({ order, expected }) => {
      mockPayload.mockImplementation(
        jest.requireActual<
          typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
        >(
          '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
        ).buildMarketExecutionPayload,
      );
      mockBuild.mockResolvedValue({ result: createQuote(), ...order });
      mockAllowance.mockResolvedValue(createAllowance({ isApproved: false }));
      const options = createOptions();
      await expect(executeDustSweepItem(options)).resolves.toMatchObject({
        status: 'success',
      });
      expect(mockValidateAddress).toHaveBeenCalledWith({
        networkId: snapshot.networkId,
        address: '0xdeposit',
      });
      expect(mockAllowance).not.toHaveBeenCalled();
      expect(mockPrepare).not.toHaveBeenCalled();
      expect(options.onApprovalBroadcast).not.toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledTimes(1);
      expect(mockSend.mock.calls[0][0].buildUnsignedParams).toMatchObject({
        encodedTx: undefined,
        transfersInfo: [
          expect.objectContaining({
            from: snapshot.address,
            to: '0xdeposit',
            ...expected,
          }),
        ],
      });
      expect(options.onBroadcast).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['invalid', 'unknown'] as const)(
    'rejects an invalid or unverified deposit address (%s)',
    async (status) => {
      mockValidateAddress.mockResolvedValue(status);
      mockPayload.mockImplementation(
        jest.requireActual<
          typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
        >(
          '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
        ).buildMarketExecutionPayload,
      );
      mockBuild.mockResolvedValue({
        result: createQuote(),
        changellyOrder: { payinAddress: '0xdeposit', amountExpectedFrom: '10' },
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'unknown',
      });
      expect(mockSend).not.toHaveBeenCalled();
      expect(options.onSigning).not.toHaveBeenCalled();
    },
  );

  it('does not sign when the session is canceled during deposit address validation', async () => {
    let finishValidation: (value: 'valid') => void = () => undefined;
    let notifyValidationStarted: () => void = () => undefined;
    const validationStarted = new Promise<void>((resolve) => {
      notifyValidationStarted = resolve;
    });
    mockValidateAddress.mockImplementation(() => {
      notifyValidationStarted();
      return new Promise((resolve) => {
        finishValidation = resolve;
      });
    });
    mockPayload.mockImplementation(
      jest.requireActual<
        typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
      >(
        '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
      ).buildMarketExecutionPayload,
    );
    mockBuild.mockResolvedValue({
      result: createQuote(),
      changellyOrder: { payinAddress: '0xdeposit', amountExpectedFrom: '10' },
    });
    const controller = new AbortController();
    const options = { ...createOptions(), signal: controller.signal };
    const operation = executeDustSweepItem(options);
    const outcome = operation.then(
      () => 'resolved',
      () => 'rejected',
    );
    await validationStarted;
    controller.abort();
    finishValidation('valid');
    expect(await outcome).toBe('rejected');
    expect(mockSend).not.toHaveBeenCalled();
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it.each([
    { skipSendTransAction: true, encodedTx: { value: '0x0' } },
    { skipSendTransAction: false },
  ])('does not send an unsupported execution payload: %j', async (payload) => {
    mockPayload.mockResolvedValue({ ...payload, swapInfo: {} });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockSend).not.toHaveBeenCalled();
    expect(options.onSigning).not.toHaveBeenCalled();
  });

  it.each(['0', '-1', '10.1', '0.0000000000000000001', 'NaN', 'Infinity'])(
    'rejects an invalid or excessive transfer amount %s before signing',
    async (amount) => {
      mockPayload.mockImplementation(
        jest.requireActual<
          typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
        >(
          '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
        ).buildMarketExecutionPayload,
      );
      mockBuild.mockResolvedValue({
        result: createQuote(),
        changellyOrder: {
          payinAddress: '0xdeposit',
          amountExpectedFrom: amount,
        },
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'unknown',
      });
      expect(mockSend).not.toHaveBeenCalled();
      expect(options.onSigning).not.toHaveBeenCalled();
    },
  );

  it.each([
    { from: '0xother' },
    { to: '' },
    {
      tokenInfo: {
        networkId: 'evm--56',
        address: '0xtoken',
        decimals: 18,
        isNative: false,
      },
    },
    {
      tokenInfo: {
        networkId: 'evm--1',
        address: '0xother',
        decimals: 18,
        isNative: false,
      },
    },
    {
      tokenInfo: {
        networkId: 'evm--1',
        address: '0xtoken',
        decimals: 6,
        isNative: false,
      },
    },
    {
      tokenInfo: {
        networkId: 'evm--1',
        address: '0xtoken',
        decimals: 18,
        isNative: true,
      },
    },
  ])(
    'rejects a transfer that does not match the selected account and asset: %j',
    async (change) => {
      mockPayload.mockResolvedValue({
        transferInfo: {
          from: snapshot.address,
          to: '0xdeposit',
          amount: '10',
          tokenInfo: {
            networkId: token.networkId,
            address: token.contractAddress,
            decimals: token.decimals,
            isNative: false,
          },
          ...change,
        },
        swapInfo: {},
        skipSendTransAction: false,
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'unknown',
      });
      expect(mockSend).not.toHaveBeenCalled();
      expect(options.onSigning).not.toHaveBeenCalled();
    },
  );

  it('checks the final updated EVM transfer before signing', async () => {
    mockPayload.mockImplementation(
      jest.requireActual<
        typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
      >(
        '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
      ).buildMarketExecutionPayload,
    );
    mockBuild.mockResolvedValue({
      result: createQuote(),
      changellyOrder: { payinAddress: '0xdeposit', amountExpectedFrom: '10' },
    });
    mockSend.mockImplementationOnce(async (params) => {
      await params.validateFinalGasInfos?.(
        [],
        [{ encodedTx: { from: '0xuser', to: '0xtoken', value: '0x0' } }],
      );
      await params.validateFinalUnsignedTx?.({
        encodedTx: { from: '0xuser', to: '0xtoken', value: '0x1' },
      });
      await params.onBeforeSignAndSend?.();
      throw new OneKeyLocalError('Signing should not be reached');
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(options.onSigning).not.toHaveBeenCalled();
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });

  it.each([undefined, 0, '0', '00', '0x0', '0x00', '0X0'])(
    'accepts zero EVM value %p through the real payload builder',
    async (value) => {
      mockPayload.mockImplementation(
        jest.requireActual<
          typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
        >(
          '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
        ).buildMarketExecutionPayload,
      );
      mockBuild.mockResolvedValue({
        result: createQuote(),
        tx: { to: '0xrouter', data: '0x', value },
      });
      await expect(
        executeDustSweepItem(createOptions()),
      ).resolves.toMatchObject({
        status: 'success',
      });
      expect(mockSend).toHaveBeenCalledTimes(1);
      expect(
        mockSend.mock.calls[0][0].buildUnsignedParams.encodedTx,
      ).toMatchObject({
        to: '0xrouter',
        value: '0x0',
      });
    },
  );

  it('rejects undisclosed native spend in the rebuild after a confirmed approval', async () => {
    mockAllowance.mockResolvedValueOnce(createAllowance({ isApproved: false }));
    mockPayload
      .mockResolvedValueOnce({ encodedTx: { value: '0x0' }, swapInfo: {} })
      .mockResolvedValueOnce({ encodedTx: { value: '0x1' }, swapInfo: {} });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toMatchObject({
      reason: 'unknown',
    });
    expect(mockPayload).toHaveBeenCalledTimes(2);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(
      mockSend.mock.calls[0][0].buildUnsignedParams.approveInfo,
    ).toBeDefined();
    expect(options.onSigning).toHaveBeenCalledTimes(1);
    expect(mockHistory).not.toHaveBeenCalled();
  });

  it.each([
    { protocol: EProtocolOfExchange.LIMIT },
    { protocol: EProtocolOfExchange.STOCK },
    { protocol: EProtocolOfExchange.PRIVATE_SEND },
    { kind: ESwapQuoteKind.BUY },
  ])(
    'rejects a build with a mismatched trade contract: %j',
    async (contract) => {
      mockBuild.mockResolvedValue({
        result: { ...createQuote(), ...contract },
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'unknown',
      });
      expect(mockPayload).not.toHaveBeenCalled();
      expect(mockAllowance).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
      expect(options.onSigning).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'suppresses notifications before deferred sender post-processing completes (post-processing failure=%s)',
    async (fails) => {
      let releaseSender = () => {};
      const postProcessing = new Promise<void>((resolve) => {
        releaseSender = resolve;
      });
      let observeBroadcast = () => {};
      const broadcast = new Promise<void>((resolve) => {
        observeBroadcast = resolve;
      });
      mockBlockNotification.mockReturnValue(new Promise(() => {}));
      mockSend.mockImplementationOnce(async (params) => {
        await sendTransaction(params);
        observeBroadcast();
        await postProcessing;
        if (fails)
          throw new OneKeyLocalError('History unavailable after broadcast');
        return [];
      });
      const options = createOptions();
      const completion = executeDustSweepItem(options);
      const settled = completion.catch((error: unknown) => error);
      try {
        await broadcast;
        expect(mockBlockNotification).toHaveBeenCalledTimes(1);
        expect(mockBlockNotification).toHaveBeenCalledWith({
          networkId: snapshot.networkId,
          tx: 'swap',
        });
        expect(options.onBroadcast).toHaveBeenCalledWith('swap');
        expect(mockHistory).not.toHaveBeenCalled();
      } finally {
        releaseSender();
        await settled;
      }
      if (fails)
        await expect(completion).rejects.toThrow(
          'History unavailable after broadcast',
        );
      else
        await expect(completion).resolves.toMatchObject({ status: 'success' });
      expect(mockSend).toHaveBeenCalledTimes(1);
      expect(mockBlockNotification).toHaveBeenCalledTimes(1);
      expect(mockHistory).toHaveBeenCalledTimes(1);
    },
  );

  it.each([false, true])(
    'suppresses same-chain transfer notifications after broadcast (notification failure=%s)',
    async (fails) => {
      if (fails)
        mockBlockNotification.mockRejectedValue(
          new Error('Notification unavailable'),
        );
      mockSend.mockImplementation(async (params) => {
        expect(mockBlockNotification).not.toHaveBeenCalled();
        return sendTransaction(params);
      });
      await expect(
        executeDustSweepItem(createOptions()),
      ).resolves.toMatchObject({ status: 'success' });
      expect(mockBlockNotification).toHaveBeenCalledWith({
        networkId: snapshot.networkId,
        tx: 'swap',
      });
      expect(mockHistory).toHaveBeenCalledTimes(1);
    },
  );

  describe.each([
    ['evm--1', 'ETH', 18],
    ['tron--0x2b6653dc', 'TRX', 6],
  ] as const)(
    '%s approval response contract',
    (networkId, symbol, decimals) => {
      it.each([
        'absent',
        'explicit-approved',
        'missing-target',
        'unapproved',
        'conflicting-approved',
        'final-gas-reject',
      ] as const)('handles approval metadata: %s', async (approvalState) => {
        const networkToken = { ...token, networkId };
        const networkSnapshot = {
          ...snapshot,
          networkId,
          tokens: [networkToken],
          nativeToken: { ...snapshot.nativeToken, networkId, symbol, decimals },
        };
        let approvedInfo: IFetchQuoteResult['approvedInfo'];
        if (approvalState === 'unapproved')
          approvedInfo = { isApproved: false };
        else if (
          approvalState === 'explicit-approved' ||
          approvalState === 'conflicting-approved'
        )
          approvedInfo = { isApproved: true };
        const quote: IFetchQuoteResult = {
          ...createQuote(),
          fromTokenInfo: networkToken,
          toTokenInfo: networkSnapshot.nativeToken,
          allowanceResult:
            approvalState === 'missing-target' ||
            approvalState === 'conflicting-approved'
              ? { allowanceTarget: '', amount: token.amount }
              : undefined,
          approvedInfo,
        };
        mockFetchQuote.mockResolvedValue(quote);
        mockBuild.mockResolvedValue({ result: quote });
        mockGasRequirement.mockReturnValue({
          token: networkSnapshot.nativeToken,
          amount: '0.1',
          reserveAmount: '0.1',
          includesFromAmount: false,
        });
        const options = {
          ...createOptions(),
          token: networkToken,
          snapshot: networkSnapshot,
        };
        if (approvalState === 'final-gas-reject') {
          mockBalance.mockImplementation(async ({ token: checked }) => ({
            isSufficient: !checked.isNative,
            balance: '0',
          }));
          await expect(executeDustSweepItem(options)).rejects.toMatchObject({
            reason: 'insufficientGas',
          });
          expect(options.onSigning).not.toHaveBeenCalled();
        } else if (
          approvalState !== 'absent' &&
          approvalState !== 'explicit-approved'
        ) {
          await expect(executeDustSweepItem(options)).rejects.toMatchObject({
            reason: 'unknown',
          });
          expect(mockSend).not.toHaveBeenCalled();
          expect(options.onSigning).not.toHaveBeenCalled();
        } else {
          const ordinarySwap = buildSwapReviewState({
            accountId: snapshot.accountId,
            networkId,
            quoteResult: quote,
            swapType: ESwapTabSwitchType.SWAP,
            supportPreBuild: false,
            texts: {
              wrap: 'Wrap',
              approveAndSwap: 'Approve and swap',
              approveAndSign: 'Approve and sign',
              revokeApprove: 'Revoke',
              approveToken: 'Approve',
              approveTokenWithTarget: 'Approve',
              signAndSubmit: 'Sign and submit',
              sign: 'Sign',
              confirmSwap: 'Confirm',
              swap: 'Swap',
            },
          });
          expect(ordinarySwap.steps.map((step) => step.type)).toEqual([
            ESwapStepType.SEND_TX,
          ]);
          await expect(executeDustSweepItem(options)).resolves.toMatchObject({
            status: 'success',
          });
          expect(mockSend).toHaveBeenCalledTimes(1);
          const params = mockSend.mock.calls[0][0];
          expect(params.buildUnsignedParams.approveInfo).toBeUndefined();
          expect(mockGasRequirement).toHaveBeenCalledWith(
            expect.objectContaining({
              networkId,
              fromToken: networkToken,
              fromAmount: networkToken.amount,
            }),
          );
          expect(mockBalance).toHaveBeenCalledWith(
            expect.objectContaining({
              token: networkSnapshot.nativeToken,
              amount: '0.1',
            }),
          );
        }
        expect(mockAllowance).not.toHaveBeenCalled();
        expect(mockPrepare).not.toHaveBeenCalled();
      });
    },
  );

  it.each([false, true])(
    'reserves actual Solana ATA rent before signing (sponsored=%s)',
    async (sponsored) => {
      const solToken = { ...token, networkId: 'sol--101' };
      const solSnapshot = {
        ...snapshot,
        networkId: solToken.networkId,
        tokens: [solToken],
        nativeToken: {
          ...snapshot.nativeToken,
          networkId: solToken.networkId,
          symbol: 'SOL',
          decimals: 9,
        },
      };
      const quote = {
        ...createQuote(),
        fromTokenInfo: solToken,
        toTokenInfo: solSnapshot.nativeToken,
        allowanceResult: undefined,
      };
      mockFetchQuote.mockResolvedValue(quote);
      mockBuild.mockResolvedValue({ result: quote });
      mockGasRequirement.mockImplementation(
        jest.requireActual<
          typeof import('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
        >('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils')
          .getSwapRequiredNativeBalanceAmount,
      );
      mockBalance.mockImplementation(async ({ token: checked, amount }) => ({
        isSufficient: !checked.isNative || Number(amount) <= 0.001,
        balance: checked.isNative ? '0.001' : solToken.amount,
      }));
      const gas: IMarketGasInfoEntry = {
        encodeTx: {},
        gasInfo: {
          common: {
            baseFee: '0.00002',
            feeDecimals: 9,
            feeSymbol: 'SOL',
            nativeDecimals: 9,
            nativeSymbol: 'SOL',
          },
          feeSol: { computeUnitPrice: '0' },
          ...(sponsored
            ? {
                payer: 'gasAccount',
                gasAccountEligible: true,
                gasAccountQuote: {
                  quoteId: 'quote-id',
                  maxFee: '1',
                  expiresAt: '1',
                },
              }
            : { payer: 'user' }),
        },
      };
      mockSend.mockImplementation(async (params) => {
        await params.validateFinalGasInfos?.(
          [gas],
          [{ encodedTx: {}, solanaRent: '0.002' }],
        );
        return sendTransaction({ ...params, validateFinalGasInfos: undefined });
      });
      const options = {
        ...createOptions(),
        token: solToken,
        snapshot: solSnapshot,
      };
      await expect(executeDustSweepItem(options)).rejects.toMatchObject({
        reason: 'insufficientGas',
      });
      expect(mockBalance).toHaveBeenCalledWith(
        expect.objectContaining({ amount: sponsored ? '0.002' : '0.00202' }),
      );
      expect(options.onSigning).not.toHaveBeenCalled();
      expect(options.onBroadcast).not.toHaveBeenCalled();
      expect(mockPrepare).not.toHaveBeenCalled();
    },
  );

  it('does not apply EVM value semantics to a Tron payload', async () => {
    const tronToken = { ...token, networkId: 'tron--0x2b6653dc' };
    const tronSnapshot = {
      ...snapshot,
      networkId: tronToken.networkId,
      tokens: [tronToken],
      nativeToken: { ...snapshot.nativeToken, networkId: tronToken.networkId },
    };
    const tronQuote = {
      ...createQuote(),
      fromTokenInfo: tronToken,
      toTokenInfo: tronSnapshot.nativeToken,
    };
    mockFetchQuote.mockResolvedValue(tronQuote);
    mockBuild.mockResolvedValue({ result: tronQuote });
    mockPayload.mockResolvedValue({ encodedTx: { value: '1' }, swapInfo: {} });
    await expect(
      executeDustSweepItem({
        ...createOptions(),
        token: tronToken,
        snapshot: tronSnapshot,
      }),
    ).resolves.toMatchObject({ status: 'success' });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('distinguishes user cancellation from request failures after signing', async () => {
    mockSend.mockImplementation(async (params: ISendParams) => {
      await params.onBeforeSignAndSend?.();
      throw Object.assign(new Error('cancelled'), {
        className: EOneKeyErrorClassNames.PasswordPromptDialogCancel,
      });
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
      DustSweepUserCanceled,
    );
    expect(options.onPrepared).toHaveBeenCalledTimes(1);
    mockSend.mockImplementation(async (params: ISendParams) => {
      await params.onBeforeSignAndSend?.();
      throw Object.assign(new Error('timeout'), { code: 'ERR_CANCELED' });
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toMatchObject({
      message: 'timeout',
      code: 'ERR_CANCELED',
    });
  });

  it('treats hardware and QR cancellation as user cancellation', async () => {
    mockSend.mockImplementation(async (params: ISendParams) => {
      await params.onBeforeSignAndSend?.();
      throw Object.assign(new Error('device rejected'), {
        code: HardwareErrorCode.ActionCancelled,
      });
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toBeInstanceOf(
      DustSweepUserCanceled,
    );

    mockSend.mockImplementation(async (params: ISendParams) => {
      await params.onBeforeSignAndSend?.();
      throw Object.assign(new Error('qr closed'), {
        className: EOneKeyErrorClassNames.SecureQRCodeDialogCancel,
      });
    });
    await expect(executeDustSweepItem(createOptions())).rejects.toBeInstanceOf(
      DustSweepUserCanceled,
    );
  });

  it.each([
    { code: HardwareErrorCode.DeviceNotFound },
    {
      code: HardwareErrorCode.PollingTimeout,
      payload: { code: HardwareErrorCode.BleConnectedError },
    },
    { code: ThirdPartyHardwareErrorCode.BleConnectFailed },
    { code: HardwareErrorCode.BlindSignDisabled },
  ])('pauses for a hardware error: $code', async (details) => {
    mockSend.mockImplementation(async (params: ISendParams) => {
      await params.onBeforeSignAndSend?.();
      throw Object.assign(new Error('hardware error'), {
        className: EOneKeyErrorClassNames.OneKeyHardwareError,
        ...details,
      });
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toBeInstanceOf(
      DustSweepRetryableError,
    );
    expect(options.onPrepared).toHaveBeenCalledTimes(1);
  });

  it('does not pause for a non-hardware error with a matching code', async () => {
    const error = Object.assign(new Error('non-hardware error'), {
      code: HardwareErrorCode.DeviceNotFound,
    });
    mockSend.mockImplementation(async (params: ISendParams) => {
      await params.onBeforeSignAndSend?.();
      throw error;
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toBe(error);
    expect(options.onPrepared).not.toHaveBeenCalled();
  });

  it.each([
    HardwareErrorCode.DeviceNotFound,
    HardwareErrorCode.ActionCancelled,
  ])(
    'does not retry hardware error %s carrying a broadcast identity',
    async (code) => {
      const txId = `0x${'34'.repeat(32)}`;
      const error = withBroadcastTxContext(
        Object.assign(new OneKeyLocalError('hardware error'), {
          className: EOneKeyErrorClassNames.OneKeyHardwareError,
          code,
        }),
        { networkId: snapshot.networkId, txId },
      );
      mockSend.mockImplementation(async (params: ISendParams) => {
        await params.onBeforeSignAndSend?.();
        throw error;
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toBe(error);
      expect(options.onPrepared).not.toHaveBeenCalled();
      expect(options.onSubmissionError).toHaveBeenCalledWith(
        undefined,
        undefined,
        { txId },
      );
    },
  );

  it.each(['swap', 'approval'] as const)(
    'preserves the %s send error and signed identity without polling or resending',
    async (kind) => {
      const txId = `0x${'34'.repeat(32)}`;
      const message = 'Nonce (20) has already been used; next nonce is 21';
      const error = withBroadcastTxContext(
        Object.assign(new OneKeyLocalError(message), {
          className: EOneKeyErrorClassNames.OneKeyServerApiError,
          code: 40_024,
        }),
        { networkId: snapshot.networkId, txId },
      );
      if (kind === 'approval')
        mockAllowance.mockResolvedValueOnce(
          createAllowance({ isApproved: false, approveAmounted: '0' }),
        );
      mockSend.mockImplementationOnce(async (params) => {
        await params.onBeforeSignAndSend?.();
        throw error;
      });
      const options = createOptions();
      await expect(executeDustSweepItem(options)).rejects.toBe(error);
      expect(options.onSubmissionError).toHaveBeenCalledWith(
        message,
        undefined,
        kind === 'approval' ? { approvalTxIds: [txId] } : { txId },
      );
      expect(options.onBroadcast).not.toHaveBeenCalled();
      expect(options.onApprovalBroadcast).not.toHaveBeenCalled();
      expect(mockHistory).toHaveBeenCalledTimes(kind === 'swap' ? 1 : 0);
      if (kind === 'swap')
        expect(mockHistory).toHaveBeenCalledWith(
          expect.objectContaining({ txId }),
        );
      expect(mockTxState).not.toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledTimes(1);
    },
  );

  it('propagates a post-broadcast sender error while retaining its hash', async () => {
    const error = new OneKeyLocalError('history unavailable');
    mockSend.mockImplementation(async (params: ISendParams) => {
      await sendTransaction(params);
      throw error;
    });
    const options = createOptions();
    await expect(executeDustSweepItem(options)).rejects.toBe(error);
    expect(options.onBroadcast).toHaveBeenCalledWith('swap');
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockHistory).toHaveBeenCalledTimes(1);
    expect(mockHistory).toHaveBeenCalledWith(
      expect.objectContaining({ txId: 'swap' }),
    );
    expect(mockTxState).not.toHaveBeenCalled();
  });

  it.each(['0', '0.009123456789012345678'])(
    'prefers the actual receipt amount over the build estimate: %s',
    async (dealReceiveAmount) => {
      mockTxState.mockResolvedValue({
        state: ESwapTxHistoryStatus.SUCCESS,
        dealReceiveAmount,
      });
      await expect(executeDustSweepItem(createOptions())).resolves.toEqual({
        status: 'success',
        receiptUnavailable: false,
        receivedAmount: dealReceiveAmount,
      });
    },
  );

  it('keeps long pending broadcasts pending without a resend', async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    mockTxState.mockResolvedValue({ state: ESwapTxHistoryStatus.PENDING });
    const operation = executeDustSweepItem({
      ...createOptions(),
      signal: controller.signal,
    });
    const completion = operation.catch((error: unknown) => error);
    try {
      await jest.advanceTimersByTimeAsync(90_000);
      expect(mockSend).toHaveBeenCalledTimes(1);
      expect(mockTxState.mock.calls.length).toBeGreaterThan(20);
    } finally {
      controller.abort();
      const result = await completion;
      jest.useRealTimers();
      expect(result).toBeInstanceOf(OneKeyLocalError);
      expect(result).toMatchObject({ message: 'Dust Sweep cancelled' });
    }
  });

  it('aborts after preparation before any signature', async () => {
    const controller = new AbortController();
    mockSend.mockImplementation(async (params: ISendParams) => {
      controller.abort();
      await params.onBeforeSignAndSend?.();
      return [];
    });
    const options = { ...createOptions(), signal: controller.signal };
    await expect(executeDustSweepItem(options)).rejects.not.toBeInstanceOf(
      DustSweepUnknownSubmission,
    );
    expect(options.onSigning).not.toHaveBeenCalled();
    expect(options.onBroadcast).not.toHaveBeenCalled();
  });
});
