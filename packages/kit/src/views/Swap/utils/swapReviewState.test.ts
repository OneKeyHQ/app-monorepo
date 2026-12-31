import { markGasAccountSubmitResultUnknown } from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import {
  ESwapStepStatus,
  ESwapStepType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchBuildTxResult,
  IFetchQuoteResult,
  ISwapStep,
} from '@onekeyhq/shared/types/swap/types';

import {
  type ISwapReviewState,
  NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE,
  buildCustomSlippageQuoteResultCtx,
  buildRebuiltSwapReviewQuoteResult,
  buildSwapStepFailurePatch,
  calculateMinToAmountBySlippage,
  createSwapReviewApprovalGuard,
  hasInFlightSwapReviewWork,
  hasSwapStepSubmitResultUnknown,
  invalidateSwapReviewForSlippageChange,
  markSubmittedSwapApprovalsCompleted,
  resolveSwapReviewNeedFetchGasAfterRebuild,
  resolveSwapReviewResultStep,
  shouldCloseSwapReviewOnFocusLoss,
  shouldFallbackSwapStep,
  shouldShowNativeBtcLowSlippageWarning,
  shouldShowSwapReviewToAmountSkeleton,
  updateSwapReviewStep,
} from './swapReviewState';

describe('createSwapReviewApprovalGuard', () => {
  const approval = {
    type: ESwapStepType.APPROVE_TX,
    status: ESwapStepStatus.SUCCESS,
    txHash: 'approval-tx',
  };
  const swap = { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY };
  const allowance = { allowanceTarget: 'spender', amount: '1' };

  it('allows the remaining swap but refuses a quote requiring another approval', () => {
    const accepts = createSwapReviewApprovalGuard();
    expect(accepts([approval, swap], allowance)).toBe(false);
    expect(accepts([approval, swap], undefined)).toBe(true);
    expect(accepts([swap], allowance)).toBe(false);
    expect(createSwapReviewApprovalGuard()([swap], allowance)).toBe(true);
  });

  it('allows approval after a reset without repeating the reset', () => {
    const reset = { ...approval, isResetApprove: true };
    const accepts = createSwapReviewApprovalGuard();
    expect(accepts([reset, swap], allowance)).toBe(true);
    expect(
      accepts([reset, swap], {
        ...allowance,
        shouldResetApprove: true,
      }),
    ).toBe(false);
  });
});

describe('shouldFallbackSwapStep', () => {
  const noSignAndSendProgress = {
    hasUncertainSend: false,
    succeededCount: 0,
    succeededApproveCount: 0,
  };

  it('keeps fallback available before signing starts', () => {
    expect(
      shouldFallbackSwapStep({
        error: new Error('batch estimate failed'),
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
        signAndSendProgress: noSignAndSendProgress,
      }),
    ).toBe(true);
  });

  it.each([
    ESwapStepType.APPROVE_TX,
    ESwapStepType.BATCH_APPROVE_SWAP,
    ESwapStepType.SEND_TX,
    ESwapStepType.WRAP_TX,
  ])(
    'does not replay %s after signing or broadcast may have started',
    (stepType) => {
      expect(
        shouldFallbackSwapStep({
          error: new Error('timeout of 10000ms exceeded'),
          stepType,
          signAndSendProgress: {
            hasUncertainSend: true,
            succeededCount: 0,
            succeededApproveCount: 0,
          },
        }),
      ).toBe(false);
    },
  );

  it('falls back to the remaining transaction after an approval succeeded', () => {
    expect(
      shouldFallbackSwapStep({
        error: new Error('swap preparation failed'),
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
        signAndSendProgress: {
          hasUncertainSend: false,
          succeededCount: 1,
          succeededApproveCount: 1,
        },
      }),
    ).toBe(true);
  });

  it('does not fallback when the swap broadcast result is uncertain', () => {
    expect(
      shouldFallbackSwapStep({
        error: new Error('swap send timed out'),
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
        signAndSendProgress: {
          hasUncertainSend: true,
          succeededCount: 1,
          succeededApproveCount: 1,
        },
      }),
    ).toBe(false);
  });

  it('does not fallback after the swap transaction was submitted', () => {
    expect(
      shouldFallbackSwapStep({
        error: new Error('saving local history failed'),
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
        signAndSendProgress: {
          hasUncertainSend: false,
          succeededCount: 2,
          succeededApproveCount: 1,
        },
      }),
    ).toBe(false);
  });

  it.each([
    { name: 'OneKeyAppError' },
    { className: 'OneKeyHardwareError' },
    { $isHardwareError: true },
    { key: 'global.cancel' },
    { code: 803 },
    { code: -99_999 },
    { message: 'User rejected the request' },
    { name: 'buildSwapApi' },
  ])('preserves a non-fallback error before signing: %o', (error) => {
    expect(
      shouldFallbackSwapStep({
        error,
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
        signAndSendProgress: noSignAndSendProgress,
      }),
    ).toBe(false);
  });

  it('does not fallback a signature-message step', () => {
    expect(
      shouldFallbackSwapStep({
        error: new Error('unknown error'),
        stepType: ESwapStepType.SIGN_MESSAGE,
        signAndSendProgress: noSignAndSendProgress,
      }),
    ).toBe(false);
  });
});

describe('markSubmittedSwapApprovalsCompleted', () => {
  it.each<[number, ESwapStepStatus[]]>([
    [
      1,
      [ESwapStepStatus.SUCCESS, ESwapStepStatus.READY, ESwapStepStatus.READY],
    ],
    [
      2,
      [ESwapStepStatus.SUCCESS, ESwapStepStatus.SUCCESS, ESwapStepStatus.READY],
    ],
  ])(
    'marks %i submitted approvals successful and leaves later transactions ready',
    (succeededApproveCount, expectedStatuses) => {
      const steps: ISwapStep[] = [
        {
          type: ESwapStepType.APPROVE_TX,
          status: ESwapStepStatus.READY,
          isResetApprove: true,
        },
        {
          type: ESwapStepType.APPROVE_TX,
          status: ESwapStepStatus.READY,
        },
        {
          type: ESwapStepType.SEND_TX,
          status: ESwapStepStatus.READY,
        },
      ];

      expect(
        markSubmittedSwapApprovalsCompleted({
          steps,
          succeededApproveCount,
        }).map((step) => step.status),
      ).toEqual(expectedStatuses);
    },
  );
});

describe('shouldShowNativeBtcLowSlippageWarning', () => {
  const nativeBtc = {
    networkId: 'btc--0',
    isNative: true,
  };
  const wrappedBtc = {
    networkId: 'evm--1',
    isNative: false,
  };

  it.each([
    ['pay token', nativeBtc, wrappedBtc],
    ['receive token', wrappedBtc, nativeBtc],
  ])('shows for a native Bitcoin %s below 1%%', (_, fromToken, toToken) => {
    expect(
      shouldShowNativeBtcLowSlippageWarning({
        fromToken,
        toToken,
        slippage: 0.99,
        swapType: ESwapTabSwitchType.BRIDGE,
      }),
    ).toBe(true);
  });

  it.each([NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE, 1.5])(
    'hides at or above the 1%% boundary (%s)',
    (slippage) => {
      expect(
        shouldShowNativeBtcLowSlippageWarning({
          fromToken: nativeBtc,
          toToken: wrappedBtc,
          slippage,
          swapType: ESwapTabSwitchType.SWAP,
        }),
      ).toBe(false);
    },
  );

  it('does not treat wrapped BTC as native Bitcoin', () => {
    expect(
      shouldShowNativeBtcLowSlippageWarning({
        fromToken: wrappedBtc,
        toToken: wrappedBtc,
        slippage: 0.5,
        swapType: ESwapTabSwitchType.SWAP,
      }),
    ).toBe(false);
  });

  it('excludes Swap Pro market reviews', () => {
    expect(
      shouldShowNativeBtcLowSlippageWarning({
        fromToken: nativeBtc,
        toToken: wrappedBtc,
        slippage: 0.5,
        swapType: ESwapTabSwitchType.SWAP,
        isSwapPro: true,
      }),
    ).toBe(false);
  });

  it.each([ESwapTabSwitchType.LIMIT, ESwapTabSwitchType.STOCK])(
    'excludes %s orders',
    (swapType) => {
      expect(
        shouldShowNativeBtcLowSlippageWarning({
          fromToken: nativeBtc,
          toToken: wrappedBtc,
          slippage: 0.5,
          swapType,
        }),
      ).toBe(false);
    },
  );
});

describe('calculateMinToAmountBySlippage', () => {
  it('recomputes minimum received and rounds down to token decimals', () => {
    expect(
      calculateMinToAmountBySlippage({
        toTokenAmount: '1.23456789',
        toTokenDecimals: 6,
        slippage: NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE,
      }),
    ).toBe('1.222222');
  });

  it('rejects invalid amounts and slippage', () => {
    expect(
      calculateMinToAmountBySlippage({
        toTokenAmount: 'invalid',
        toTokenDecimals: 8,
        slippage: NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE,
      }),
    ).toBeUndefined();
    expect(
      calculateMinToAmountBySlippage({
        toTokenAmount: '1',
        toTokenDecimals: 8,
        slippage: 100,
      }),
    ).toBeUndefined();
  });
});

describe('invalidateSwapReviewForSlippageChange', () => {
  it('invalidates every build-derived field and marks provider context custom', () => {
    const quoteResultCtx = {
      hifiSwapQuoteResultCtx: {
        slippageType: 'Hardcoded',
      },
    };
    const reviewState = {
      steps: [],
      preSwapData: {
        toToken: {
          networkId: 'btc--0',
          contractAddress: '',
          symbol: 'BTC',
          decimals: 6,
          isNative: true,
        },
        toTokenAmount: '1.23456789',
        minToAmount: '1.23',
        slippage: 0.5,
        supportNetworkFeeLevel: true,
        swapBuildResultData: {
          orderId: 'stale-order',
        },
        netWorkFee: {
          gasFeeFiatValue: '12.34',
          gasInfos: [],
        },
      },
      quoteResult: {
        info: {
          provider: 'hifi',
          providerName: 'Hifi',
        },
        fromTokenInfo: {
          networkId: 'evm--1',
          contractAddress: '0xfrom',
        },
        toTokenInfo: {
          networkId: 'btc--0',
          contractAddress: '',
        },
        fromAmount: '10',
        toAmount: '1.23456789',
        minToAmount: '1.23',
        slippage: 0.5,
        quoteResultCtx,
      } as IFetchQuoteResult,
    };

    const result = invalidateSwapReviewForSlippageChange({
      reviewState,
      slippagePercentage: NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE,
    });

    expect(result.preSwapData).toEqual(
      expect.objectContaining({
        slippage: 1,
        minToAmount: '1.222222',
        swapBuildResultData: undefined,
        netWorkFee: undefined,
        supportNetworkFeeLevel: false,
        estimateNetworkFeeLoading: false,
        requiresSlippageRebuildOnConfirm: true,
      }),
    );
    expect(result.quoteResult).toEqual(
      expect.objectContaining({
        slippage: 1,
        minToAmount: '1.222222',
        quoteResultCtx: {
          hifiSwapQuoteResultCtx: {
            slippageType: 'Custom',
          },
        },
      }),
    );
    expect(reviewState.preSwapData.netWorkFee?.gasFeeFiatValue).toBe('12.34');
    expect(quoteResultCtx.hifiSwapQuoteResultCtx.slippageType).toBe(
      'Hardcoded',
    );
  });
});

describe('buildCustomSlippageQuoteResultCtx', () => {
  it('marks the active provider context as user-defined without mutating it', () => {
    const providerContext = {
      slippageType: 'Hardcoded',
      quoteFromAmount: '10',
      quoteToAmount: '20',
    };
    const quoteResultCtx = { hifiSwapQuoteResultCtx: providerContext };

    expect(buildCustomSlippageQuoteResultCtx(quoteResultCtx)).toEqual({
      hifiSwapQuoteResultCtx: {
        ...providerContext,
        slippageType: 'Custom',
      },
    });
    expect(quoteResultCtx.hifiSwapQuoteResultCtx).toBe(providerContext);
    expect(providerContext.slippageType).toBe('Hardcoded');
  });
});

describe('buildRebuiltSwapReviewQuoteResult', () => {
  it('keeps frozen execution context while accepting rebuilt quote fields', () => {
    const allowanceResult = {
      allowanceTarget: '0xspender',
      amount: '10',
    };
    const fromTokenInfo = {
      networkId: 'evm--1',
      contractAddress: '0xfrom-app',
    };
    const toTokenInfo = {
      networkId: 'evm--1',
      contractAddress: '0xto-app',
    };
    const quoteResultCtx = { okxQuoteResultCtx: { quoteFromAmount: '10' } };
    const quoteResult = {
      fromAmount: '10',
      toAmount: '20',
      minToAmount: '19',
      fromTokenInfo,
      toTokenInfo,
      allowanceResult,
      quoteResultCtx,
    } as IFetchQuoteResult;
    const buildResult = {
      ...quoteResult,
      toAmount: '21',
      minToAmount: '20.5',
      fromTokenInfo: {
        ...fromTokenInfo,
        contractAddress: '',
      },
      toTokenInfo: {
        ...toTokenInfo,
        contractAddress: '0xto-from-build-api',
      },
      allowanceResult: undefined,
      quoteResultCtx: undefined,
    } as IFetchBuildTxResult;

    const result = buildRebuiltSwapReviewQuoteResult({
      quoteResult,
      buildResult,
      slippagePercentage: 1,
    });

    expect(result).toEqual(
      expect.objectContaining({
        toAmount: '21',
        minToAmount: '20.5',
        slippage: 1,
        fromTokenInfo,
        toTokenInfo,
        allowanceResult,
        quoteResultCtx,
      }),
    );
  });
});

describe('resolveSwapReviewNeedFetchGasAfterRebuild', () => {
  it('preserves approval-dependent gas refresh after a successful rebuild', () => {
    expect(
      resolveSwapReviewNeedFetchGasAfterRebuild({
        fallbackToSeparateTxConfirm: false,
        previousNeedFetchGas: true,
      }),
    ).toBe(true);
  });

  it('keeps atomic batch transactions on their cached gas path', () => {
    expect(
      resolveSwapReviewNeedFetchGasAfterRebuild({
        fallbackToSeparateTxConfirm: false,
        previousNeedFetchGas: false,
      }),
    ).toBe(false);
  });

  it('forces a gas refresh when the rebuilt review falls back', () => {
    expect(
      resolveSwapReviewNeedFetchGasAfterRebuild({
        fallbackToSeparateTxConfirm: true,
        previousNeedFetchGas: false,
      }),
    ).toBe(true);
  });
});

describe('shouldCloseSwapReviewOnFocusLoss', () => {
  const baseParams = {
    isFocused: false,
    isAppLocked: false,
    hasInFlightReviewWork: false,
    initialRootRouterCount: 1,
    currentRootRouterCount: 1,
  };

  it('closes an open or pending review after the route actually loses focus', () => {
    expect(shouldCloseSwapReviewOnFocusLoss(baseParams)).toBe(true);
  });

  it('keeps an open or pending review while app lock covers the route', () => {
    expect(
      shouldCloseSwapReviewOnFocusLoss({
        ...baseParams,
        isAppLocked: true,
      }),
    ).toBe(false);
  });

  it('keeps an open or pending review while a root modal covers the route', () => {
    expect(
      shouldCloseSwapReviewOnFocusLoss({
        ...baseParams,
        currentRootRouterCount: 2,
      }),
    ).toBe(false);
  });

  it('keeps the review after a tab switch while a swap step is in flight', () => {
    expect(
      shouldCloseSwapReviewOnFocusLoss({
        ...baseParams,
        hasInFlightReviewWork: true,
      }),
    ).toBe(false);
  });
});

describe('updateSwapReviewStep', () => {
  const buildReviewState = (steps: ISwapStep[]) => ({
    steps,
    preSwapData: {},
  });

  it('updates only the addressed step', () => {
    const reviewState = buildReviewState([
      { type: ESwapStepType.APPROVE_TX, status: ESwapStepStatus.SUCCESS },
      { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
    ]);

    const nextState = updateSwapReviewStep({
      reviewState,
      stepIndex: 1,
      partialStep: { status: ESwapStepStatus.LOADING },
    });

    expect(nextState).not.toBe(reviewState);
    expect(nextState.steps[1].status).toBe(ESwapStepStatus.LOADING);
    expect(nextState.steps[0]).toBe(reviewState.steps[0]);
    expect(nextState.preSwapData).toBe(reviewState.preSwapData);
  });

  it('drops a write to a step that was already cleared away', () => {
    const clearedReviewState = buildReviewState([]);

    const nextState = updateSwapReviewStep({
      reviewState: clearedReviewState,
      stepIndex: 1,
      partialStep: { status: ESwapStepStatus.PENDING },
    });

    expect(nextState).toBe(clearedReviewState);
    expect(nextState.steps).toHaveLength(0);
  });

  it('never grows the steps array with a hole', () => {
    // A sparse step array materializes its holes as `undefined` entries on the
    // next spread or deep clone, which crashes every `step.status` reader.
    const reviewState = buildReviewState([
      { type: ESwapStepType.APPROVE_TX, status: ESwapStepStatus.SUCCESS },
    ]);

    const nextState = updateSwapReviewStep({
      reviewState,
      stepIndex: 1,
      partialStep: { status: ESwapStepStatus.PENDING },
    });

    expect(nextState).toBe(reviewState);
    expect(nextState.steps).toHaveLength(1);
    expect(Object.keys(nextState.steps)).toEqual(['0']);
    expect([...nextState.steps].some((step) => !step)).toBe(false);
  });

  it('survives the close-during-swap sequence that used to white-screen the page', () => {
    // Closing the review while the swap step was still building cleared the
    // steps, and the late step writes used to rebuild a sparse array that the
    // broadcast success write turned into an `undefined` step.
    const clearedReviewState: ISwapReviewState = {
      steps: [],
      preSwapData: {},
    };

    const afterLateStepWrite = updateSwapReviewStep({
      reviewState: clearedReviewState,
      stepIndex: 1,
      partialStep: { stepSubTitle: 'building' },
    });
    const afterBroadcastWrite = updateSwapReviewStep({
      reviewState: afterLateStepWrite,
      stepIndex: afterLateStepWrite.steps.length - 1,
      partialStep: { status: ESwapStepStatus.PENDING },
    });

    expect(afterBroadcastWrite).toBe(clearedReviewState);
    expect([...afterBroadcastWrite.steps]).toEqual([]);
    expect(
      hasInFlightSwapReviewWork({
        steps: [...afterBroadcastWrite.steps],
        preSwapData: afterBroadcastWrite.preSwapData,
      }),
    ).toBe(false);
  });
});

describe('hasInFlightSwapReviewWork', () => {
  const step = (status: ESwapStepStatus) => ({ status }) as ISwapStep;

  it('does not treat prepared steps as in flight', () => {
    expect(
      hasInFlightSwapReviewWork({
        steps: [step(ESwapStepStatus.READY)],
        preSwapData: {},
      }),
    ).toBe(false);
  });

  it('tolerates a missing step entry instead of crashing the render', () => {
    const stepsWithMissingEntry = [
      undefined,
      step(ESwapStepStatus.PENDING),
    ] as unknown as ISwapStep[];

    expect(
      hasInFlightSwapReviewWork({
        steps: stepsWithMissingEntry,
        preSwapData: {},
      }),
    ).toBe(true);
    expect(
      hasInFlightSwapReviewWork({
        steps: [
          undefined,
          step(ESwapStepStatus.READY),
        ] as unknown as ISwapStep[],
        preSwapData: {},
      }),
    ).toBe(false);
  });

  it.each([ESwapStepStatus.LOADING, ESwapStepStatus.PENDING])(
    'treats a %s step as in flight',
    (status) => {
      expect(
        hasInFlightSwapReviewWork({
          steps: [step(status)],
          preSwapData: {},
        }),
      ).toBe(true);
    },
  );

  it.each([
    'swapBuildLoading',
    'estimateNetworkFeeLoading',
    'stepBeforeActionsLoading',
  ] as const)('keeps the review open while %s is active', (loadingKey) => {
    expect(
      hasInFlightSwapReviewWork({
        steps: [step(ESwapStepStatus.READY)],
        preSwapData: { [loadingKey]: true },
      }),
    ).toBe(true);
  });
});

describe('shouldShowSwapReviewToAmountSkeleton', () => {
  it('keeps the frozen quote amount visible while the build is loading', () => {
    expect(
      shouldShowSwapReviewToAmountSkeleton({
        swapBuildLoading: true,
        toTokenAmount: '21.4568',
      }),
    ).toBe(false);
  });

  it('shows a skeleton when the build is loading without an amount', () => {
    expect(
      shouldShowSwapReviewToAmountSkeleton({
        swapBuildLoading: true,
        toTokenAmount: '',
      }),
    ).toBe(true);
  });

  it('does not show a skeleton after the build settles', () => {
    expect(
      shouldShowSwapReviewToAmountSkeleton({
        swapBuildLoading: false,
        toTokenAmount: '',
      }),
    ).toBe(false);
  });
});

describe('buildSwapStepFailurePatch', () => {
  it('keeps an ordinary failure retryable with its own message', () => {
    expect(
      buildSwapStepFailurePatch({
        error: new Error('rpc timeout'),
        errorMessage: 'rpc timeout',
        resultUnknownMessage: 'check activity',
      }),
    ).toEqual({
      status: ESwapStepStatus.FAILED,
      errorMessage: 'rpc timeout',
    });
  });

  it('pins a result-unknown sponsored send as a terminal, non-retryable step', () => {
    // OK-64746: the tx may already be on chain, so the step must never be
    // restarted — not even for an approve step that is otherwise retryable.
    const error = markGasAccountSubmitResultUnknown(new Error('server copy'));
    expect(
      buildSwapStepFailurePatch({
        error,
        errorMessage: 'server copy',
        resultUnknownMessage: 'check activity',
      }),
    ).toEqual({
      status: ESwapStepStatus.FAILED,
      errorMessage: 'check activity',
      canRetry: false,
      submitResultUnknown: true,
    });
  });
});

describe('resolveSwapReviewResultStep', () => {
  const approveStep: ISwapStep = {
    type: ESwapStepType.APPROVE_TX,
    status: ESwapStepStatus.SUCCESS,
    canRetry: true,
  };
  const sendStep: ISwapStep = {
    type: ESwapStepType.SEND_TX,
    status: ESwapStepStatus.READY,
  };

  it('keeps the review form while the final step has not run', () => {
    expect(resolveSwapReviewResultStep([approveStep, sendStep])).toEqual({
      resultStep: sendStep,
      showResultContent: false,
    });
    expect(resolveSwapReviewResultStep([])).toEqual({
      resultStep: undefined,
      showResultContent: false,
    });
  });

  it('reports the final step once it settles', () => {
    const failedSend = { ...sendStep, status: ESwapStepStatus.FAILED };
    expect(resolveSwapReviewResultStep([approveStep, failedSend])).toEqual({
      resultStep: failedSend,
      showResultContent: true,
    });
  });

  it('reports a retryable approval error before the final step', () => {
    const failedApproval = {
      ...approveStep,
      status: ESwapStepStatus.FAILED,
      errorMessage: 'Enable Passphrase on your device',
    };
    expect(resolveSwapReviewResultStep([failedApproval, sendStep])).toEqual({
      resultStep: failedApproval,
      showResultContent: true,
    });
    expect(
      resolveSwapReviewResultStep([approveStep, failedApproval, sendStep]),
    ).toEqual({ resultStep: failedApproval, showResultContent: true });
  });

  it('keeps the review for an approval failure without an error or retry', () => {
    for (const failedApproval of [
      { ...approveStep, status: ESwapStepStatus.FAILED },
      {
        ...approveStep,
        status: ESwapStepStatus.FAILED,
        errorMessage: 'error',
        canRetry: false,
      },
    ]) {
      expect(resolveSwapReviewResultStep([failedApproval, sendStep])).toEqual({
        resultStep: sendStep,
        showResultContent: false,
      });
    }
  });

  it('keeps the final result authoritative after the swap has progressed', () => {
    const failedApproval = {
      ...approveStep,
      status: ESwapStepStatus.FAILED,
      errorMessage: 'error',
    };
    for (const status of [
      ESwapStepStatus.PENDING,
      ESwapStepStatus.SUCCESS,
      ESwapStepStatus.FAILED,
    ]) {
      const finalStep = { ...sendStep, status };
      expect(resolveSwapReviewResultStep([failedApproval, finalStep])).toEqual({
        resultStep: finalStep,
        showResultContent: true,
      });
    }
    for (const status of [
      ESwapStepStatus.LOADING,
      ESwapStepStatus.PENDING,
      ESwapStepStatus.SUCCESS,
    ]) {
      expect(
        resolveSwapReviewResultStep([
          failedApproval,
          { ...approveStep, status },
          sendStep,
        ]),
      ).toEqual({ resultStep: sendStep, showResultContent: false });
    }
  });

  it('reports a nonfinal result-unknown step even though later steps are READY', () => {
    // OK-64746: the sponsored approve may already be on chain; the review is
    // over, so the user must see the check-activity result and Done rather
    // than a confirm button that no longer does anything.
    const unknownApprove: ISwapStep = {
      ...approveStep,
      status: ESwapStepStatus.FAILED,
      canRetry: false,
      submitResultUnknown: true,
    };
    expect(resolveSwapReviewResultStep([unknownApprove, sendStep])).toEqual({
      resultStep: unknownApprove,
      showResultContent: true,
    });
    const failedApproval = {
      ...approveStep,
      status: ESwapStepStatus.FAILED,
      errorMessage: 'error',
    };
    expect(
      resolveSwapReviewResultStep([failedApproval, unknownApprove, sendStep]),
    ).toEqual({ resultStep: unknownApprove, showResultContent: true });
  });
});

describe('hasSwapStepSubmitResultUnknown', () => {
  const sendStep: ISwapStep = {
    type: ESwapStepType.SEND_TX,
    status: ESwapStepStatus.FAILED,
  };

  it('is false for failed steps that may be retried', () => {
    expect(hasSwapStepSubmitResultUnknown([sendStep])).toBe(false);
    expect(hasSwapStepSubmitResultUnknown([])).toBe(false);
  });

  it('latches once any step ended result-unknown', () => {
    expect(
      hasSwapStepSubmitResultUnknown([
        { type: ESwapStepType.APPROVE_TX, status: ESwapStepStatus.SUCCESS },
        { ...sendStep, submitResultUnknown: true },
      ]),
    ).toBe(true);
  });
});
