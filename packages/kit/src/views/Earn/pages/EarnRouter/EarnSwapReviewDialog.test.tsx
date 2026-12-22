/** @jest-environment jsdom */

import type { ReactElement } from 'react';

import { render } from '@testing-library/react';

import { ESwapReviewApproveTransactionSource } from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import type {
  ISwapReviewAdapter,
  ISwapReviewState,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  OneKeyHardwareError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { withBroadcastTxContext } from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EScanQrCodeModalPages } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  EProtocolOfExchange,
  ESwapNetworkFeeLevel,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { reserveEarnFunding } from './earnFundingRegistry';
import { buildEarnSwapToken } from './earnRouter.utils';
import {
  EarnSwapError,
  confirmEarnSwap,
  prepareEarnSwap,
} from './earnRouterSwap';
import { EarnSwapReviewDialog } from './EarnSwapReviewDialog';

import type { IEarnSwapPrepared } from './earnRouterSwap';
import type { IntlShape } from 'react-intl';

type IDialogShowArg = {
  onClose?: () => void;
  renderContent?: ReactElement;
};

let lastDialogShowArg: IDialogShowArg | undefined;
const mockDialogClose = jest.fn(async () => {
  lastDialogShowArg?.onClose?.();
});
const mockDialogShow = jest.fn((arg: IDialogShowArg) => {
  lastDialogShowArg = arg;
  if (arg.renderContent) {
    render(arg.renderContent);
  }
  return { close: mockDialogClose };
});
const mockRootNavGoBack = jest.fn<void, []>();
const mockRootNavCanGoBack = jest.fn(() => false);
const mockRootNavGetCurrentRoute = jest.fn(() => ({ name: '' }));

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (arg: IDialogShowArg) => mockDialogShow(arg),
  },
  Toast: {
    error: jest.fn(),
  },
  rootNavigationRef: {
    current: {
      canGoBack: () => mockRootNavCanGoBack(),
      getCurrentRoute: () => mockRootNavGetCurrentRoute(),
      goBack: () => mockRootNavGoBack(),
    },
  },
}));

type ISwapReviewDialogCapturedProps = {
  adapter: ISwapReviewAdapter;
  reviewState: ISwapReviewState;
  onDone: () => void;
  storeName: EJotaiContextStoreNames;
  disableGlobalApproveSync?: boolean;
  disableSaveSlippageForFutureOrders?: boolean;
  approveTransactionSource?: ESwapReviewApproveTransactionSource;
  accountSelectorConfig?: unknown;
};

let latestCapturedDialogProps: ISwapReviewDialogCapturedProps | undefined;
const swapReviewDialogMock = jest.fn<void, [ISwapReviewDialogCapturedProps]>(
  (props) => {
    latestCapturedDialogProps = props;
  },
);

jest.mock(
  '@onekeyhq/kit/src/views/Swap/pages/components/SwapReviewDialog',
  () => ({
    SwapReviewDialog: (props: ISwapReviewDialogCapturedProps) => {
      swapReviewDialogMock(props);
      return null;
    },
  }),
);

const mockSendMarketDirectUnsignedTxs = jest.fn();
const mockEstimateMarketDirectGasInfos = jest.fn();
const mockPrepareMarketDirectUnsignedTx = jest.fn();

jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx',
  () => ({
    buildMarketGasInfoFeeInfo: jest.fn(() => ({})),
    estimateMarketApproveGasInfos: jest.fn(async () => ({
      gasInfos: [],
      gasFeeFiatValue: '0.1',
    })),
    estimateMarketDirectGasInfos: (...args: unknown[]) =>
      mockEstimateMarketDirectGasInfos(...args) as unknown,
    prepareMarketDirectUnsignedTx: (...args: unknown[]) =>
      mockPrepareMarketDirectUnsignedTx(...args) as unknown,
    sendMarketDirectUnsignedTxs: (...args: unknown[]) =>
      mockSendMarketDirectUnsignedTxs(...args) as unknown,
  }),
);

const mockCheckBalanceSufficient = jest.fn(async () => ({
  isSufficient: true as const,
}));

jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils', () => ({
  checkSwapLatestBalanceSufficient: () => mockCheckBalanceSufficient(),
}));

const mockSetSpeedSwapApprovingTransaction = jest.fn(async () => undefined);
const mockCloseSpeedSwapApproving = jest.fn(async () => undefined);
const mockBlockNotificationForTxId = jest.fn(async () => undefined);
const mockFetchBuildTx = jest.fn();
const mockFetchApproveAllowanceForDisplay = jest.fn(async () => ({
  isApproved: true,
  shouldResetApprove: false,
}));
const mockPrepareSendConfirmUnsignedTx = jest.fn(async () => ({
  encodedTx: { to: '0xrouter', data: '0x01' },
  nonce: 1,
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      setSpeedSwapApprovingTransaction: (...args: unknown[]) =>
        mockSetSpeedSwapApprovingTransaction(...(args as [])),
      closeSpeedSwapApproving: () => mockCloseSpeedSwapApproving(),
      fetchBuildTx: (...args: unknown[]) =>
        mockFetchBuildTx(...(args as [])) as unknown,
      fetchApproveAllowanceForDisplay: (...args: unknown[]) =>
        mockFetchApproveAllowanceForDisplay(...(args as [])),
    },
    serviceNotification: {
      blockNotificationForTxId: (...args: unknown[]) =>
        mockBlockNotificationForTxId(...(args as [])),
    },
    serviceSend: {
      prepareSendConfirmUnsignedTx: (...args: unknown[]) =>
        mockPrepareSendConfirmUnsignedTx(...(args as [])),
    },
    serviceStaking: {
      changeEarnFunding: jest.fn(
        async (
          _scope: string,
          change: {
            type: string;
            txId?: string;
            swapRecovery?: unknown;
          },
        ) => {
          if (change.type === 'submitted') {
            return {
              applied: true,
              funding: {
                status: 'submitted',
                txId: change.txId,
                swapRecovery: change.swapRecovery,
              },
            };
          }
          if (change.type === 'claim') {
            return {
              applied: true,
              funding: {
                status: 'unknown',
                swapRecovery: change.swapRecovery,
              },
            };
          }
          return { applied: true, funding: null };
        },
      ),
    },
  },
}));

jest.mock('../../tasks/taskAccount', () => ({
  isTaskAccountAddress: () => true,
  isTaskAccountCurrent: async () => true,
  normalizeTaskAccountAddress: (_networkId: string, address: string) =>
    address.toLowerCase(),
}));

const payerAddress = '0x1111111111111111111111111111111111111111';
const spenderAddress = '0x2222222222222222222222222222222222222222';

const fromToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  decimals: 6,
  isNative: false,
};

const toToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7',
  symbol: 'USDT',
  decimals: 6,
  isNative: false,
};

const mockIntl = {
  formatMessage: ({ id }: { id: string }) => id,
} as unknown as IntlShape;

function createQuoteResult(
  overrides: Partial<IFetchQuoteResult> = {},
): IFetchQuoteResult {
  return {
    protocol: EProtocolOfExchange.SWAP,
    info: {
      provider: 'onekey',
      providerName: 'OneKey',
    },
    fromTokenInfo: fromToken,
    toTokenInfo: toToken,
    fromAmount: '100',
    toAmount: '99.9',
    minToAmount: '99.4',
    slippage: 0.5,
    ...overrides,
  };
}

function createPrepared(
  overrides: Partial<IEarnSwapPrepared> = {},
): IEarnSwapPrepared {
  const quote = createQuoteResult();
  const swapInfo = {
    protocol: EProtocolOfExchange.SWAP,
    sender: {
      amount: '100',
      token: fromToken,
      accountInfo: { accountId: 'hd-1--0', networkId: 'evm--1' },
    },
    receiver: {
      amount: '99.9',
      token: toToken,
      accountInfo: { accountId: 'hd-1--0', networkId: 'evm--1' },
    },
    accountAddress: payerAddress,
    receivingAddress: payerAddress,
    swapBuildResData: {
      result: quote,
    },
  };
  return {
    buildRes: {
      result: quote,
    },
    execution: {
      encodedTx: {
        from: payerAddress,
        to: spenderAddress,
        data: '0x1234',
        value: '0x0',
      },
      transferInfo: undefined,
      swapInfo,
      skipSendTransAction: false,
    },
    approvesInfo: [],
    payer: {
      accountId: 'hd-1--0',
      networkId: 'evm--1',
      address: payerAddress,
    },
    receiver: {
      accountId: 'hd-1--0',
      networkId: 'evm--1',
      address: payerAddress,
    },
    validUntil: Date.now() + 60_000,
    ...overrides,
  };
}

describe('EarnSwapReviewDialog & confirmEarnSwap review reuse', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendMarketDirectUnsignedTxs.mockReset();
    mockEstimateMarketDirectGasInfos.mockReset();
    mockPrepareMarketDirectUnsignedTx.mockReset();
    mockFetchBuildTx.mockReset();
    mockRootNavCanGoBack.mockReturnValue(false);
    mockRootNavGetCurrentRoute.mockReturnValue({ name: '' });
    lastDialogShowArg = undefined;
    latestCapturedDialogProps = undefined;
    mockPrepareMarketDirectUnsignedTx.mockResolvedValue({
      encodedTx: { to: spenderAddress, data: '0x1234' },
    });
    mockEstimateMarketDirectGasInfos.mockResolvedValue({
      gasInfos: [],
      gasFeeFiatValue: '0.25',
      preparedUnsignedTx: { encodedTx: { to: spenderAddress, data: '0x1234' } },
    });
  });

  const isReviewDialogOpen = () => Boolean(latestCapturedDialogProps);
  const waitForReviewDialogOpen = async () => {
    for (let i = 0; i < 20 && !isReviewDialogOpen(); i += 1) {
      await Promise.resolve();
    }
  };

  it('mounts SwapReviewDialog with earnSwapReview store and home account scene', () => {
    const onDone = jest.fn();
    const adapter: ISwapReviewAdapter = {
      prepareReview: jest.fn(),
      sendApproveTx: jest.fn(),
      sendSwapTx: jest.fn(),
      sendWrappedTx: jest.fn(),
      sendSignMessage: jest.fn(),
      buildApproveInfos: jest.fn(() => []),
    };
    const reviewState: ISwapReviewState = {
      steps: [],
      preSwapData: {
        fromToken,
        toToken,
        fromTokenAmount: '100',
        toTokenAmount: '99.9',
      },
      quoteResult: createQuoteResult(),
    };

    render(
      <EarnSwapReviewDialog
        onDone={onDone}
        adapter={adapter}
        reviewState={reviewState}
      />,
    );

    expect(swapReviewDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        onDone,
        adapter,
        reviewState,
        storeName: EJotaiContextStoreNames.earnSwapReview,
        disableGlobalApproveSync: true,
        disableSaveSlippageForFutureOrders: true,
        approveTransactionSource: ESwapReviewApproveTransactionSource.SpeedSwap,
        accountSelectorConfig: {
          config: {
            sceneName: EAccountSelectorSceneName.home,
            sceneUrl: '',
          },
          enabledNum: [0],
        },
      }),
    );
  });

  it('pre-estimates network fee before opening SwapReviewDialog, broadcasts directly, and resolves on Done', async () => {
    const fundingKey = `earn-swap-review-direct-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const prepared = createPrepared();
    const navigateToConfirm = jest.fn();
    const onAccepted = jest.fn(async () => undefined);

    const sentData = {
      signedTx: {
        txid: '0xabc123',
        rawTx: '0xraw',
        swapInfo: prepared.execution.swapInfo,
      },
      decodedTx: {
        txid: '0xabc123',
        totalFeeFiatValue: '0.25',
        totalFeeInNative: '0.0001',
      },
    } as unknown as ISendTxOnSuccessData;

    mockSendMarketDirectUnsignedTxs.mockImplementation(
      async (params: {
        validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
        onBeforeSignAndSend?: () => Promise<void>;
      }) => {
        await params.validateFinalUnsignedTx?.({ uuid: 'swap-uuid-1' });
        await params.onBeforeSignAndSend?.();
        return [sentData];
      },
    );

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm,
      onAccepted,
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'usd', symbol: '$' },
      },
    });

    await waitForReviewDialogOpen();
    expect(mockEstimateMarketDirectGasInfos).toHaveBeenCalledTimes(1);
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(navigateToConfirm).not.toHaveBeenCalled();
    expect(latestCapturedDialogProps).toBeDefined();
    expect(
      latestCapturedDialogProps!.reviewState.preSwapData
        .estimateNetworkFeeLoading,
    ).toBe(false);
    expect(
      latestCapturedDialogProps!.reviewState.preSwapData.netWorkFee
        ?.gasFeeFiatValue,
    ).toBe('0.25');

    const onBroadcast = jest.fn();
    await latestCapturedDialogProps!.adapter.sendSwapTx({ onBroadcast });

    expect(onAccepted).toHaveBeenCalledWith('0xabc123', sentData);
    expect(onBroadcast).toHaveBeenCalledWith({
      txHash: '0xabc123',
      gasFeeFiatValue: '0.25',
      gasFeeInNative: '0.0001',
    });

    latestCapturedDialogProps!.onDone();
    const resolved = await promise;
    expect(resolved).toBe(sentData);
    await reservation.release();
  });

  it('releases reservation and resolves undefined when SwapReviewDialog is dismissed without sending', async () => {
    const fundingKey = `earn-swap-review-cancel-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const releaseSpy = jest.spyOn(reservation, 'release');
    const prepared = createPrepared();

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm: jest.fn(),
      onAccepted: jest.fn(async () => undefined),
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'usd', symbol: '$' },
      },
    });

    await waitForReviewDialogOpen();
    lastDialogShowArg?.onClose?.();
    await expect(promise).resolves.toBeUndefined();
    expect(releaseSpy).toHaveBeenCalled();
  });

  it('allows retrying with a new unsignedTx uuid after a pre-send password cancel', async () => {
    const fundingKey = `earn-swap-review-retry-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const prepared = createPrepared();
    const onAccepted = jest.fn(async () => undefined);

    const sentData = {
      signedTx: {
        txid: '0xretry456',
        rawTx: '0xraw',
        swapInfo: prepared.execution.swapInfo,
      },
      decodedTx: { txid: '0xretry456' },
    } as unknown as ISendTxOnSuccessData;

    mockSendMarketDirectUnsignedTxs
      .mockImplementationOnce(
        async (params: {
          validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
          onBeforeSignAndSend?: () => Promise<void>;
        }) => {
          await params.validateFinalUnsignedTx?.({ uuid: 'uuid-attempt-1' });
          await params.onBeforeSignAndSend?.();
          const cancelError = Object.assign(new Error('User rejected'), {
            code: 803,
            key: 'global.cancel',
          });
          throw cancelError;
        },
      )
      .mockImplementationOnce(
        async (params: {
          validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
          onBeforeSignAndSend?: () => Promise<void>;
        }) => {
          const nextTx = { uuid: 'uuid-attempt-2' };
          await params.validateFinalUnsignedTx?.(nextTx);
          expect(nextTx.uuid).toBe('uuid-attempt-1');
          await params.onBeforeSignAndSend?.();
          return [sentData];
        },
      );

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm: jest.fn(),
      onAccepted,
      swapRecovery: {
        sender: {
          accountId: 'hd-1--0',
          networkId: 'evm--1',
          address: payerAddress,
        },
        receiver: {
          accountId: 'hd-1--0',
          networkId: 'evm--1',
          address: payerAddress,
        },
      } as never,
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'usd', symbol: '$' },
      },
    });

    await waitForReviewDialogOpen();
    const onCancel = jest.fn();
    await latestCapturedDialogProps!.adapter.sendSwapTx({ onCancel });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onAccepted).not.toHaveBeenCalled();

    await latestCapturedDialogProps!.adapter.sendSwapTx({});
    expect(onAccepted).toHaveBeenCalledWith('0xretry456', sentData);

    latestCapturedDialogProps!.onDone();
    await expect(promise).resolves.toBe(sentData);
    await reservation.release();
  });

  it('releases reservation instead of abandoning when precheck or hardware device fails before broadcast', async () => {
    const fundingKey = `earn-swap-review-precheck-fail-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const releaseSpy = jest.spyOn(reservation, 'release');
    const abandonSpy = jest.spyOn(reservation, 'abandon');
    const prepared = createPrepared();

    mockSendMarketDirectUnsignedTxs
      .mockImplementationOnce(
        async (params: {
          validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
        }) => {
          await params.validateFinalUnsignedTx?.({ uuid: 'uuid-precheck' });
          throw new OneKeyLocalError(
            'Insufficient native gas in verifyTransaction',
          );
        },
      )
      .mockImplementationOnce(
        async (params: {
          validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
          onBeforeSignAndSend?: () => Promise<void>;
        }) => {
          await params.validateFinalUnsignedTx?.({ uuid: 'uuid-precheck' });
          await params.onBeforeSignAndSend?.();
          throw new OneKeyHardwareError({ message: 'Device disconnected' });
        },
      );

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm: jest.fn(),
      onAccepted: jest.fn(async () => undefined),
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'usd', symbol: '$' },
      },
    });

    await waitForReviewDialogOpen();
    await expect(
      latestCapturedDialogProps!.adapter.sendSwapTx({}),
    ).rejects.toThrow('Insufficient native gas');
    await expect(
      latestCapturedDialogProps!.adapter.sendSwapTx({}),
    ).rejects.toThrow(OneKeyHardwareError);

    lastDialogShowArg?.onClose?.();
    await expect(promise).resolves.toBeUndefined();
    expect(releaseSpy).toHaveBeenCalled();
    expect(abandonSpy).not.toHaveBeenCalled();
  });

  it('recovers broadcast txId from withBroadcastTxContext on EVM RPC timeout', async () => {
    const fundingKey = `earn-swap-review-broadcast-ctx-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const prepared = createPrepared();
    const onAccepted = jest.fn(async () => undefined);
    const timeoutTxId =
      '0x7777777777777777777777777777777777777777777777777777777777777777';

    mockSendMarketDirectUnsignedTxs.mockImplementationOnce(
      async (params: {
        validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
        onBeforeSignAndSend?: () => Promise<void>;
      }) => {
        await params.validateFinalUnsignedTx?.({ uuid: 'uuid-timeout' });
        await params.onBeforeSignAndSend?.();
        throw withBroadcastTxContext(new Error('RPC broadcast timeout'), {
          networkId: 'evm--1',
          txId: timeoutTxId,
        });
      },
    );

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm: jest.fn(),
      onAccepted,
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'usd', symbol: '$' },
      },
    });

    await waitForReviewDialogOpen();
    const onBroadcast = jest.fn();
    await latestCapturedDialogProps!.adapter.sendSwapTx({ onBroadcast });

    expect(onAccepted).toHaveBeenCalledWith(
      timeoutTxId,
      expect.objectContaining({
        signedTx: expect.objectContaining({ txid: timeoutTxId }),
        decodedTx: expect.objectContaining({ txid: timeoutTxId }),
      }),
    );
    expect(onBroadcast).toHaveBeenCalledWith({ txHash: timeoutTxId });

    latestCapturedDialogProps!.onDone();
    await expect(promise).resolves.toEqual(
      expect.objectContaining({
        signedTx: expect.objectContaining({ txid: timeoutTxId }),
      }),
    );
    await reservation.release();
  });

  it('preserves resetApproveValue for 2-step reset approvals and clears approvesInfo when sendSwapTx starts', async () => {
    const fundingKey = `earn-swap-review-approve-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const resetApprove = {
      owner: payerAddress,
      spender: spenderAddress,
      amount: '0',
      isMax: false,
      tokenInfo: {
        address: fromToken.contractAddress,
        decimals: 6,
        symbol: 'USDC',
        name: 'USDC',
        isNative: false,
      },
    };
    const exactApprove = {
      ...resetApprove,
      amount: '100',
    };
    const prepared = createPrepared({
      approvesInfo: [resetApprove, exactApprove],
      payer: {
        accountId: 'qr-1--0',
        networkId: 'evm--1',
        address: payerAddress,
      },
    });
    mockRootNavCanGoBack.mockReturnValue(true);
    mockRootNavGetCurrentRoute.mockReturnValue({
      name: EScanQrCodeModalPages.ScanQrCodeStack,
    });

    mockSendMarketDirectUnsignedTxs
      .mockResolvedValueOnce([
        {
          signedTx: { txid: '0xreset000', rawTx: '0xraw' },
          approveInfo: resetApprove,
        },
      ])
      .mockResolvedValueOnce([
        {
          signedTx: { txid: '0xapprove789', rawTx: '0xraw' },
          approveInfo: exactApprove,
        },
      ])
      .mockImplementationOnce(
        async (params: { quoteResult?: IFetchQuoteResult }) => {
          expect(params.quoteResult?.allowanceResult).toBeUndefined();
          return [
            {
              signedTx: {
                txid: '0xswap999',
                rawTx: '0xraw',
                swapInfo: prepared.execution.swapInfo,
              },
              decodedTx: { txid: '0xswap999' },
            },
          ];
        },
      );

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm: jest.fn(),
      onAccepted: jest.fn(async () => undefined),
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'usd', symbol: '$' },
      },
    });

    await waitForReviewDialogOpen();
    expect(latestCapturedDialogProps!.adapter.buildApproveInfos()).toEqual([
      resetApprove,
      exactApprove,
    ]);

    await latestCapturedDialogProps!.adapter.sendApproveTx({
      amount: '100',
      isResetApprove: true,
      quoteResult: latestCapturedDialogProps!.reviewState.quoteResult!,
      onBroadcast: jest.fn(),
    });

    expect(mockSetSpeedSwapApprovingTransaction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        txId: '0xreset000',
        amount: '0',
        resetApproveValue: '100',
        disableMarketResetAutoContinue: true,
      }),
    );
    expect(mockRootNavGoBack).toHaveBeenCalledTimes(1);

    await latestCapturedDialogProps!.adapter.sendApproveTx({
      amount: '100',
      isResetApprove: false,
      quoteResult: latestCapturedDialogProps!.reviewState.quoteResult!,
      onBroadcast: jest.fn(),
    });

    await latestCapturedDialogProps!.adapter.sendSwapTx({});
    expect(latestCapturedDialogProps!.adapter.buildApproveInfos()).toEqual([]);

    latestCapturedDialogProps!.onDone();
    await expect(promise).resolves.toEqual(
      expect.objectContaining({
        signedTx: expect.objectContaining({ txid: '0xswap999' }),
      }),
    );
    await reservation.release();
  });

  it('hands off TRON fallback without pre-estimating or locking dynamic energy rental fee fields', async () => {
    const fundingKey = `earn-swap-review-tron-fallback-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const prepared = createPrepared({
      payer: {
        accountId: 'hd-1--195',
        networkId: 'tron--0x2b6653dc',
        address: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
      },
    });
    const navigateToConfirm = jest.fn(
      async (params: {
        useFeeInTx?: boolean;
        feeInfoEditable?: boolean;
        onCancel?: () => void;
      }) => {
        expect(params.useFeeInTx).toBeUndefined();
        expect(params.feeInfoEditable).toBeUndefined();
        params.onCancel?.();
      },
    );

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm,
      onAccepted: jest.fn(async () => undefined),
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'usd', symbol: '$' },
      },
    });

    await waitForReviewDialogOpen();
    expect(mockEstimateMarketDirectGasInfos).not.toHaveBeenCalled();
    await latestCapturedDialogProps!.adapter.sendSwapTx({
      networkFeeLevel: ESwapNetworkFeeLevel.MEDIUM,
    });

    expect(mockEstimateMarketDirectGasInfos).not.toHaveBeenCalled();
    expect(mockDialogClose).toHaveBeenCalledTimes(1);
    expect(navigateToConfirm).toHaveBeenCalledTimes(1);
    await expect(promise).resolves.toBeUndefined();
  });

  it('rebuilds prepared swap with Custom slippage context and backfilled slippage', async () => {
    mockFetchBuildTx.mockResolvedValueOnce({
      result: {
        ...createQuoteResult({
          minToAmount: '98.5',
          allowanceResult: {
            amount: '100',
            allowanceTarget: spenderAddress,
          },
        }),
        slippage: undefined,
      },
      tx: {
        to: spenderAddress,
        data: '0x9999',
        value: '0',
      },
    });
    const quoteWithAutoCtx = createQuoteResult({
      allowanceResult: {
        amount: '100',
        allowanceTarget: spenderAddress,
      },
      quoteResultCtx: {
        okxQuoteResultCtx: { slippageType: 'Auto', routeId: 'r1' },
      },
    });
    const rebuiltViaPrepare = await prepareEarnSwap({
      quote: quoteWithAutoCtx,
      fromToken,
      toToken,
      amount: '100',
      account: {
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        address: payerAddress,
      },
      slippageOverride: 1.5,
    });
    expect(mockFetchBuildTx).toHaveBeenCalledWith(
      expect.objectContaining({
        slippagePercentage: 1.5,
        quoteResultCtx: {
          okxQuoteResultCtx: {
            slippageType: 'Custom',
            routeId: 'r1',
          },
        },
      }),
    );

    const fundingKey = `earn-swap-review-rebuild-${Date.now()}`;
    const reservation = reserveEarnFunding(fundingKey, { amount: '100' })!;
    const prepared = createPrepared();
    const onPreparedChange = jest.fn();
    const rebuildPrepared = jest.fn(async () => ({
      prepared: rebuiltViaPrepare,
    }));

    const promise = confirmEarnSwap({
      prepared,
      reservation,
      fundingKey,
      isCurrent: () => true,
      signal: new AbortController().signal,
      navigateToConfirm: jest.fn(),
      onAccepted: jest.fn(async () => undefined),
      onPreparedChange,
      reviewDialog: {
        intl: mockIntl,
        currencyInfo: { id: 'cny', symbol: '¥' },
        rebuildPrepared,
      },
    });

    await waitForReviewDialogOpen();
    const nextState = await latestCapturedDialogProps!.adapter.rebuildReview!({
      slippagePercentage: 1.5,
      isCurrent: () => true,
      onPhaseChange: jest.fn(),
      onExecutionReady: jest.fn(),
    });

    expect(rebuildPrepared).toHaveBeenCalledWith(1.5);
    expect(onPreparedChange).toHaveBeenCalledWith(rebuiltViaPrepare);
    expect(nextState.preSwapData.slippage).toBe(1.5);

    const suppressedError = new EarnSwapError('unsupported');
    suppressedError.autoToast = false;
    rebuildPrepared.mockRejectedValueOnce(suppressedError);
    await expect(
      latestCapturedDialogProps!.adapter.rebuildReview!({
        slippagePercentage: 5,
        isCurrent: () => true,
        onPhaseChange: jest.fn(),
        onExecutionReady: jest.fn(),
      }),
    ).rejects.toMatchObject({
      message: ETranslations.swap_page_alert_no_provider_supports_trade,
      autoToast: false,
    });

    rebuildPrepared.mockRejectedValueOnce(new EarnSwapError('noRoute'));
    await expect(
      latestCapturedDialogProps!.adapter.rebuildReview!({
        slippagePercentage: 0.01,
        isCurrent: () => true,
        onPhaseChange: jest.fn(),
        onExecutionReady: jest.fn(),
      }),
    ).rejects.toMatchObject({
      message: ETranslations.swap_page_alert_no_provider_supports_trade,
    });

    lastDialogShowArg?.onClose?.();
    await expect(promise).resolves.toBeUndefined();
  });

  it('marks buildEarnSwapToken prices as USD so non-USD fiat settings convert accurately', () => {
    const withPrice = buildEarnSwapToken({
      networkId: 'evm--1',
      token: {
        address: fromToken.contractAddress,
        decimals: 6,
        symbol: 'USDC',
      },
      priceUsd: '1',
    });
    const withoutPrice = buildEarnSwapToken({
      networkId: 'evm--1',
      token: {
        address: fromToken.contractAddress,
        decimals: 6,
        symbol: 'USDC',
      },
    });
    expect(withPrice.currency).toBe('usd');
    expect(withoutPrice.currency).toBeUndefined();
  });
});
