import BigNumber from 'bignumber.js';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { resolveTradingSizeBN } from '@onekeyhq/shared/src/utils/perpsUtils';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid/types';

import {
  getPerpsOrderPanelActivationReview,
  getPerpsOrderPanelEnableTradingModeByAccount,
  getPerpsOrderPanelEnableTradingSignatureCount,
  getPerpsOrderPanelEnableTradingSteps,
  getPerpsOrderPanelPostEnableTradingResult,
  shouldBlockPerpsOrderPanelPreEnableTradingForMargin,
  shouldDisablePerpsOrderPanelTradingButton,
  shouldDisablePerpsOrderPanelTradingButtonForAccountLoading,
  shouldReservePerpsMobileEnableTradingLayout,
  shouldShowPerpsOrderPanelTradingButtons,
  shouldSkipPerpsOrderPanelComputedSizeValidation,
} from './perpsOrderPanelEnableTrading';

describe('getPerpsOrderPanelActivationReview', () => {
  const before = {
    formData: {
      orderMode: 'trigger' as const,
      triggerPrice: '49000',
      sizeInputMode: EPerpsSizeInputMode.SLIDER,
      sizePercent: 50,
    },
    szDecimals: 5,
    twapTriggerReferencePriceBN: new BigNumber(50_000),
    computedSizeForSide: new BigNumber('0.002'),
    orderValue: new BigNumber(100),
    midPriceBN: new BigNumber(50_000),
  };

  it.each([0, Number.NaN, Number.POSITIVE_INFINITY])(
    'uses the first valid quote when the press had no order value (%s)',
    (value) => {
      const unavailable = {
        ...before,
        formData: {
          ...before.formData,
          orderMode: 'standard' as const,
          type: 'limit' as const,
        },
        orderValue: new BigNumber(value),
      };
      const ready = {
        ...unavailable,
        computedSizeForSide: new BigNumber('0.001'),
        orderValue: new BigNumber(100),
      };
      expect(
        getPerpsOrderPanelActivationReview(unavailable, ready, false),
      ).toEqual({});
    },
  );

  it.each(['0.004', '0.00099'])(
    'keeps the pressed quantity when the slider recalculates to %s',
    (size) => {
      const after = {
        ...before,
        computedSizeForSide: new BigNumber(size),
        midPriceBN: new BigNumber(50_100),
      };
      expect(getPerpsOrderPanelActivationReview(before, after, false)).toEqual({
        reviewedSize: '0.002',
      });
      expect(getPerpsOrderPanelActivationReview(before, after, true)).toEqual({
        reviewedSize: '0.002',
      });
    },
  );

  it('keeps a reduce-only sell at the amount shown before a mid-price tick', () => {
    const formData = {
      orderMode: 'standard' as const,
      type: 'market' as const,
      side: 'short' as const,
      reduceOnly: true,
      sizeInputMode: EPerpsSizeInputMode.SLIDER,
      sizePercent: 50,
    };
    const atPrice = (price: string) => {
      const size = resolveTradingSizeBN({
        ...formData,
        price,
        markPrice: '50000',
        maxTradeSzs: ['0', '2'],
        szDecimals: before.szDecimals,
      });
      return {
        ...before,
        formData,
        midPriceBN: new BigNumber(price),
        computedSizeForSide: size,
        orderValue: size.times(price),
      };
    };
    const press = atPrice('50000');
    const activated = atPrice('50010');
    expect(press.computedSizeForSide.toFixed()).toBe('1');
    expect(activated.computedSizeForSide.toFixed()).toBe('0.9998');
    expect(getPerpsOrderPanelActivationReview(press, activated, true)).toEqual({
      reviewedSize: '1',
    });
  });

  it('keeps the pressed scale reduction while the position changes', () => {
    const press = {
      ...before,
      formData: {
        ...before.formData,
        orderMode: 'scale' as const,
        scaleReduceOnly: true,
      },
    };
    const activated = { ...press, computedSizeForSide: new BigNumber('0.001') };
    expect(getPerpsOrderPanelActivationReview(press, activated, true)).toEqual({
      reviewedSize: '0.002',
    });
  });

  it.each([48_900, 49_000, 0, Number.NaN])(
    'stops when the original trigger direction cannot be confirmed at %s',
    (price) => {
      const after = { ...before, midPriceBN: new BigNumber(price) };
      expect(getPerpsOrderPanelActivationReview(before, after, false)).toEqual({
        blocked: true,
      });
    },
  );

  it('checks TWAP triggers against the mark even when the mid is unchanged', () => {
    const order = {
      ...before,
      formData: {
        ...before.formData,
        orderMode: 'twap' as const,
        twapTriggerPrice: '50500',
      },
    };
    const after = {
      ...order,
      twapTriggerReferencePriceBN: new BigNumber(51_000),
    };
    expect(getPerpsOrderPanelActivationReview(order, after, false)).toEqual({
      blocked: true,
    });
  });

  describe.each([EPerpsSizeInputMode.MANUAL, EPerpsSizeInputMode.SLIDER])(
    'spot TWAP during activation (%s)',
    (sizeInputMode) => {
      it.each([
        ['50000', 49_999, 50_001, { blocked: true }],
        ['50000', 50_001, 49_999, { blocked: true }],
        // With five size decimals, perp precision would truncate 1.236 to 1.2.
        ['1.236', 1.235, 1.237, { blocked: true }],
        ['50000', 49_999, 49_998, {}],
        ['50000', 49_999, 50_000, {}],
        ['50000', 50_000, 50_001, {}],
        ['50000', Number.NaN, 50_001, {}],
        ['50000', 49_999, Number.NaN, {}],
        ['', 49_999, 50_001, {}],
      ] as const)(
        'only stops a reversal of trigger "%s" when the mark moves from %s to %s',
        (twapTriggerPrice, start, end, expected) => {
          const press = {
            ...before,
            isSpot: true,
            formData: {
              orderMode: 'twap' as const,
              sizeInputMode,
              twapTriggerPrice,
            },
            twapTriggerReferencePriceBN: new BigNumber(start),
          };
          const activated = {
            ...press,
            twapTriggerReferencePriceBN: new BigNumber(end),
            computedSizeForSide: new BigNumber('0.004'),
          };
          expect(
            getPerpsOrderPanelActivationReview(press, activated, false),
          ).toEqual(expected);
        },
      );
    },
  );

  it('stops a spot limit switched to market during activation, preserving an unchanged market order', () => {
    const limit = {
      ...before,
      isSpot: true,
      formData: {
        ...before.formData,
        orderMode: 'standard' as const,
        type: 'limit' as const,
      },
    };
    const market = {
      ...limit,
      formData: { ...limit.formData, type: 'market' as const },
    };
    expect(getPerpsOrderPanelActivationReview(limit, market, false)).toEqual({
      blocked: true,
    });
    expect(getPerpsOrderPanelActivationReview(market, market, false)).toEqual(
      {},
    );
  });

  it.each(['usd', 'margin'] as const)(
    'uses the current conversion of unchanged manual %s after activation',
    (unit) => {
      const press = {
        ...before,
        formData: {
          orderMode: 'standard' as const,
          type: 'market' as const,
          sizeInputMode: EPerpsSizeInputMode.MANUAL,
          size: '0.002',
          leverage: 10,
        },
        manualInput: { unit, value: unit === 'usd' ? '100' : '10' },
      };
      const activated = {
        ...press,
        manualInput: { ...press.manualInput },
        formData: { ...press.formData, size: '0.00199' },
        midPriceBN: new BigNumber(50_002),
        computedSizeForSide: new BigNumber('0.00199'),
      };
      expect(
        getPerpsOrderPanelActivationReview(press, activated, false),
      ).toEqual({});
      // The quote can render before SizeInput writes its conversion back.
      for (const [mid, pendingSize, expected] of [
        [50_500, '0.00202', '0.00198'],
        [49_500, '0.00198', '0.00202'],
        [50_002, '0.002', '0.00199'],
        [50_000.5, '0.00199', '0.002'],
        // The price can return to the press price before the size catches up.
        [50_000, '0.00199', '0.002'],
      ] as const) {
        const pending = {
          ...activated,
          midPriceBN: new BigNumber(mid),
          formData: { ...press.formData, size: pendingSize },
          computedSizeForSide: new BigNumber(pendingSize),
        };
        expect(
          getPerpsOrderPanelActivationReview(press, pending, false),
        ).toEqual({
          manualSize: expected,
        });
      }
      for (const change of [
        { midPriceBN: press.midPriceBN, manualInput: { unit, value: '9' } },
        { manualInput: { unit, value: '9' } },
        {
          manualInput: {
            unit: unit === 'usd' ? ('margin' as const) : ('usd' as const),
            value: press.manualInput.value,
          },
        },
        { manualInput: undefined },
        { formData: { ...activated.formData, leverage: 5 } },
        { formData: { ...activated.formData, hasTpsl: true } },
      ]) {
        expect(
          getPerpsOrderPanelActivationReview(
            press,
            { ...activated, ...change },
            false,
          ),
        ).toEqual({ blocked: true });
      }
      expect(
        getPerpsOrderPanelActivationReview(
          { ...press, manualInput: null },
          { ...activated, manualInput: null },
          false,
        ),
      ).toEqual({ blocked: true });
    },
  );

  it('keeps the activation capacity check for TWAP', () => {
    const order = {
      ...before,
      formData: { ...before.formData, orderMode: 'twap' as const },
    };
    const after = { ...order, maxPositionSize: 0.001_99 };
    expect(getPerpsOrderPanelActivationReview(order, after, false)).toEqual({
      blocked: true,
    });
    expect(getPerpsOrderPanelActivationReview(order, after, true)).toEqual({});
  });

  it('keeps the pressed quantity when the recalculated maximum falls below it', () => {
    const after = {
      ...before,
      maxPositionSize: 0.001_99,
      computedSizeForSide: new BigNumber('0.00099'),
    };
    expect(getPerpsOrderPanelActivationReview(before, after, false)).toEqual({
      reviewedSize: '0.002',
    });
  });

  it('still checks edits and known trigger direction before a size is available', () => {
    const initial = { ...before, computedSizeForSide: new BigNumber(0) };
    const edited = {
      ...before,
      formData: { ...before.formData, sizePercent: 75 },
    };
    const crossed = { ...before, midPriceBN: new BigNumber(48_900) };
    for (const after of [edited, crossed]) {
      expect(getPerpsOrderPanelActivationReview(initial, after, false)).toEqual(
        {
          blocked: true,
        },
      );
    }
  });

  it('does not reuse the old amount for an edited form or invent one at first activation', () => {
    const after = {
      ...before,
      formData: { ...before.formData, sizePercent: 75 },
    };
    expect(getPerpsOrderPanelActivationReview(before, after, false)).toEqual({
      blocked: true,
    });
    expect(getPerpsOrderPanelActivationReview(before, after, true)).toEqual({
      blocked: true,
    });
    expect(
      getPerpsOrderPanelActivationReview(
        { ...before, computedSizeForSide: new BigNumber(0) },
        before,
        false,
      ),
    ).toEqual({});
  });
});

describe('getPerpsOrderPanelEnableTradingModeByAccount', () => {
  it('lets cached software accounts auto-enable from the order panel', () => {
    expect(
      getPerpsOrderPanelEnableTradingModeByAccount({
        accountId: "hd-1--m/44'/60'/0'/0/0",
        indexedAccountId: 'hd-1--0',
      }),
    ).toEqual({
      canAutoEnableInOrderPanel: true,
      requiresEnableTradingDialogInOrderPanel: false,
      requiresExplicitEnableTrading: false,
    });
  });

  it('routes software accounts through the dialog when password verification is required', () => {
    expect(
      getPerpsOrderPanelEnableTradingModeByAccount({
        accountId: "hd-1--m/44'/60'/0'/0/0",
        indexedAccountId: 'hd-1--0',
        requiresPasswordSetupOrVerify: true,
      }),
    ).toEqual({
      canAutoEnableInOrderPanel: false,
      requiresEnableTradingDialogInOrderPanel: true,
      requiresExplicitEnableTrading: true,
    });
  });

  it('routes cached hardware accounts through the order-panel enable dialog', () => {
    expect(
      getPerpsOrderPanelEnableTradingModeByAccount({
        accountId: "hw-1--m/44'/60'/0'/0/0",
        indexedAccountId: 'hw-1--0',
      }),
    ).toEqual({
      canAutoEnableInOrderPanel: false,
      requiresEnableTradingDialogInOrderPanel: true,
      requiresExplicitEnableTrading: true,
    });
  });

  it('routes cached external accounts through the order-panel enable dialog', () => {
    expect(
      getPerpsOrderPanelEnableTradingModeByAccount({
        accountId: 'external--60--injected--wallet',
        indexedAccountId: null,
      }),
    ).toEqual({
      canAutoEnableInOrderPanel: false,
      requiresEnableTradingDialogInOrderPanel: true,
      requiresExplicitEnableTrading: true,
    });
  });
});

describe('shouldShowPerpsOrderPanelTradingButtons', () => {
  it('shows trading buttons for a hardware account that is not enabled yet', () => {
    expect(
      shouldShowPerpsOrderPanelTradingButtons({
        canShowCachedTradingButtons: false,
        statusReady: true,
        selectAccountLoading: false,
        accountStatus: {
          accountAddress: '0xabc',
          accountNotSupport: false,
          canCreateAddress: false,
          canTrade: false,
          details: {
            activatedOk: true,
            agentOk: false,
            builderFeeOk: false,
            referralCodeOk: false,
            internalRebateBoundOk: false,
            abstractionOk: false,
          },
        },
        enableTradingMode: {
          canAutoEnableInOrderPanel: false,
          requiresEnableTradingDialogInOrderPanel: true,
          requiresExplicitEnableTrading: true,
        },
      }),
    ).toBe(true);
  });

  it('shows trading buttons for explicit-enable non-software accounts', () => {
    expect(
      shouldShowPerpsOrderPanelTradingButtons({
        canShowCachedTradingButtons: false,
        statusReady: true,
        selectAccountLoading: false,
        accountStatus: {
          accountAddress: '0xabc',
          accountNotSupport: false,
          canCreateAddress: false,
          canTrade: false,
          details: {
            activatedOk: true,
            agentOk: false,
            builderFeeOk: false,
            referralCodeOk: true,
            internalRebateBoundOk: true,
            abstractionOk: false,
          },
        },
        enableTradingMode: {
          canAutoEnableInOrderPanel: false,
          requiresEnableTradingDialogInOrderPanel: false,
          requiresExplicitEnableTrading: true,
        },
      }),
    ).toBe(true);
  });

  it('keeps the fallback button for unsupported or address-creation states', () => {
    expect(
      shouldShowPerpsOrderPanelTradingButtons({
        canShowCachedTradingButtons: false,
        statusReady: true,
        selectAccountLoading: false,
        accountStatus: {
          accountAddress: '0xabc',
          accountNotSupport: true,
          canCreateAddress: false,
          canTrade: false,
          details: undefined,
        },
        enableTradingMode: {
          canAutoEnableInOrderPanel: true,
          requiresEnableTradingDialogInOrderPanel: false,
          requiresExplicitEnableTrading: false,
        },
      }),
    ).toBe(false);

    expect(
      shouldShowPerpsOrderPanelTradingButtons({
        canShowCachedTradingButtons: false,
        statusReady: true,
        selectAccountLoading: false,
        accountStatus: {
          accountAddress: null,
          accountNotSupport: false,
          canCreateAddress: true,
          canTrade: false,
          details: undefined,
        },
        enableTradingMode: {
          canAutoEnableInOrderPanel: true,
          requiresEnableTradingDialogInOrderPanel: false,
          requiresExplicitEnableTrading: false,
        },
      }),
    ).toBe(false);
  });
});

describe('shouldReservePerpsMobileEnableTradingLayout', () => {
  it('keeps the mobile TP/SL row visible when cached trading buttons render', () => {
    expect(
      shouldReservePerpsMobileEnableTradingLayout({
        isMobile: true,
        canShowTradingButtons: true,
      }),
    ).toBe(false);
  });

  it('reserves the mobile explicit-CTA layout only when trading buttons cannot render', () => {
    expect(
      shouldReservePerpsMobileEnableTradingLayout({
        isMobile: true,
        canShowTradingButtons: false,
      }),
    ).toBe(true);

    expect(
      shouldReservePerpsMobileEnableTradingLayout({
        isMobile: false,
        canShowTradingButtons: false,
      }),
    ).toBe(false);
  });
});

describe('getPerpsOrderPanelEnableTradingSteps', () => {
  it('counts the requested agent steps while the live status still reports main signing', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps(
      {
        accountAddress: '0xabc',
        accountNotSupport: false,
        canCreateAddress: false,
        canTrade: true,
        details: {
          signingMode: 'main',
          activatedOk: true,
          agentOk: false,
          builderFeeOk: true,
          referralCodeOk: false,
          internalRebateBoundOk: true,
          abstractionOk: true,
        },
      },
      {
        signingMode: 'agent',
        passwordStatus: {
          isPasswordSet: true,
          requiresPasswordSetupOrVerify: true,
        },
      },
    );
    expect(steps.map(({ key }) => key)).toEqual(['password', 'agent']);
    expect(getPerpsOrderPanelEnableTradingSignatureCount(steps)).toBe(1);
  });

  it('keeps common confirmations and skips agent-only unlock and approvals in main mode', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps(
      {
        accountAddress: '0xabc',
        accountNotSupport: false,
        canCreateAddress: false,
        canTrade: false,
        details: {
          signingMode: 'main',
          activatedOk: true,
          agentOk: false,
          builderFeeOk: false,
          referralCodeOk: false,
          internalRebateBoundOk: false,
          abstractionOk: false,
          requiresAgentRemovalSignature: true,
        },
      },
      {
        passwordStatus: {
          isPasswordSet: false,
          requiresPasswordSetupOrVerify: true,
        },
      },
    );
    expect(steps.map((step) => step.key)).toEqual([
      'builderFee',
      'abstraction',
    ]);
  });

  it('adds password setup before the existing wallet confirmation steps', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps(
      {
        accountAddress: '0xabc',
        accountNotSupport: false,
        canCreateAddress: false,
        canTrade: false,
        details: {
          activatedOk: true,
          agentOk: false,
          builderFeeOk: true,
          referralCodeOk: true,
          internalRebateBoundOk: true,
          abstractionOk: true,
        },
      },
      {
        passwordStatus: {
          isPasswordSet: false,
          requiresPasswordSetupOrVerify: true,
        },
      },
    );

    expect(steps).toEqual([
      {
        key: 'password',
        labelId: ETranslations.set_unlock_passcode__title,
        requiresSignature: false,
      },
      {
        key: 'agent',
        labelId: ETranslations.global_sign,
        requiresSignature: true,
      },
    ]);
    expect(getPerpsOrderPanelEnableTradingSignatureCount(steps)).toBe(1);
  });

  it('uses password verification copy when an app password already exists', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps(
      {
        accountAddress: '0xabc',
        accountNotSupport: false,
        canCreateAddress: false,
        canTrade: false,
        details: {
          activatedOk: true,
          agentOk: false,
          builderFeeOk: true,
          referralCodeOk: true,
          internalRebateBoundOk: true,
          abstractionOk: true,
        },
      },
      {
        passwordStatus: {
          isPasswordSet: true,
          requiresPasswordSetupOrVerify: true,
        },
      },
    );

    expect(steps[0]).toEqual({
      key: 'password',
      labelId: ETranslations.confirm_unlock_passcode__title,
      requiresSignature: false,
    });
  });

  it('counts hardware wallet signature steps from unmet status details', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps({
      accountAddress: '0xabc',
      accountNotSupport: false,
      canCreateAddress: false,
      canTrade: false,
      details: {
        activatedOk: true,
        agentOk: false,
        builderFeeOk: false,
        referralCodeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: false,
      },
    });

    expect(steps).toEqual([
      {
        key: 'builderFee',
        labelId: ETranslations.global_approve,
        requiresSignature: true,
      },
      {
        key: 'agent',
        labelId: ETranslations.global_sign,
        requiresSignature: true,
      },
      {
        key: 'abstraction',
        labelId: ETranslations.perp_trade_button_enable_trading,
        requiresSignature: true,
      },
    ]);
    expect(getPerpsOrderPanelEnableTradingSignatureCount(steps)).toBe(3);
  });

  it('counts agent slot recovery as an extra hardware signature', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps({
      accountAddress: '0xabc',
      accountNotSupport: false,
      canCreateAddress: false,
      canTrade: false,
      details: {
        activatedOk: true,
        agentOk: false,
        builderFeeOk: true,
        referralCodeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: true,
        requiresAgentRemovalSignature: true,
      },
    });

    expect(steps).toEqual([
      {
        key: 'agentRemoval',
        labelId: ETranslations.global_sign,
        requiresSignature: true,
      },
      {
        key: 'agent',
        labelId: ETranslations.global_sign,
        requiresSignature: true,
      },
    ]);
    expect(getPerpsOrderPanelEnableTradingSignatureCount(steps)).toBe(2);
  });

  it('skips abstraction step when live abstraction mode is already ready', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps(
      {
        accountAddress: '0xabc',
        accountNotSupport: false,
        canCreateAddress: false,
        canTrade: false,
        details: {
          activatedOk: true,
          agentOk: false,
          builderFeeOk: true,
          referralCodeOk: true,
          internalRebateBoundOk: true,
          abstractionOk: false,
        },
      },
      {
        abstractionMode: {
          accountAddress: '0xabc',
          mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
          source: 'live',
        },
      },
    );

    expect(steps).toEqual([
      {
        key: 'agent',
        labelId: ETranslations.global_sign,
        requiresSignature: true,
      },
    ]);
    expect(getPerpsOrderPanelEnableTradingSignatureCount(steps)).toBe(1);
  });

  it('keeps abstraction step when only cached abstraction mode is available', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps(
      {
        accountAddress: '0xabc',
        accountNotSupport: false,
        canCreateAddress: false,
        canTrade: false,
        details: {
          activatedOk: true,
          agentOk: false,
          builderFeeOk: true,
          referralCodeOk: true,
          internalRebateBoundOk: true,
          abstractionOk: false,
        },
      },
      {
        abstractionMode: {
          accountAddress: '0xabc',
          mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
          source: 'cache',
        },
      },
    );

    expect(steps).toEqual([
      {
        key: 'agent',
        labelId: ETranslations.global_sign,
        requiresSignature: true,
      },
      {
        key: 'abstraction',
        labelId: ETranslations.perp_trade_button_enable_trading,
        requiresSignature: true,
      },
    ]);
    expect(getPerpsOrderPanelEnableTradingSignatureCount(steps)).toBe(2);
  });

  it('does not count deposit fallback as a hardware signature', () => {
    const steps = getPerpsOrderPanelEnableTradingSteps({
      accountAddress: '0xabc',
      accountNotSupport: false,
      canCreateAddress: false,
      canTrade: false,
      details: {
        activatedOk: false,
        agentOk: false,
        builderFeeOk: false,
        referralCodeOk: false,
        internalRebateBoundOk: false,
        abstractionOk: false,
      },
    });

    expect(steps).toEqual([
      {
        key: 'deposit',
        labelId: ETranslations.perp_account_action_vault_transfer_deposit,
        requiresSignature: false,
      },
    ]);
    expect(getPerpsOrderPanelEnableTradingSignatureCount(steps)).toBe(0);
  });
});

describe('getPerpsOrderPanelPostEnableTradingResult', () => {
  it('stops order submission when enabling trading does not continue', () => {
    expect(
      getPerpsOrderPanelPostEnableTradingResult({
        enableTradingShouldContinue: false,
        shouldIgnoreEnableTradingResult: false,
        isOrderContextChanged: false,
        isNoEnoughMargin: false,
      }),
    ).toBe('stop');

    expect(
      getPerpsOrderPanelPostEnableTradingResult({
        enableTradingShouldContinue: undefined,
        shouldIgnoreEnableTradingResult: false,
        isOrderContextChanged: false,
        isNoEnoughMargin: false,
      }),
    ).toBe('stop');
  });

  it('stops order submission when the latest state changes after enabling trading', () => {
    expect(
      getPerpsOrderPanelPostEnableTradingResult({
        enableTradingShouldContinue: true,
        shouldIgnoreEnableTradingResult: true,
        isOrderContextChanged: false,
        isNoEnoughMargin: false,
      }),
    ).toBe('stop');

    expect(
      getPerpsOrderPanelPostEnableTradingResult({
        enableTradingShouldContinue: true,
        shouldIgnoreEnableTradingResult: false,
        isOrderContextChanged: true,
        isNoEnoughMargin: false,
      }),
    ).toBe('stop');
  });

  it('reports no-enough-margin only when enable trading can still continue', () => {
    expect(
      getPerpsOrderPanelPostEnableTradingResult({
        enableTradingShouldContinue: true,
        shouldIgnoreEnableTradingResult: false,
        isOrderContextChanged: false,
        isNoEnoughMargin: true,
      }),
    ).toBe('noEnoughMargin');
  });

  it('continues only when enable trading succeeds and the latest state is still valid', () => {
    expect(
      getPerpsOrderPanelPostEnableTradingResult({
        enableTradingShouldContinue: true,
        shouldIgnoreEnableTradingResult: false,
        isOrderContextChanged: false,
        isNoEnoughMargin: false,
      }),
    ).toBe('continue');
  });
});

describe('shouldBlockPerpsOrderPanelPreEnableTradingForMargin', () => {
  it('keeps enable trading first when the current margin snapshot is insufficient', () => {
    expect(
      shouldBlockPerpsOrderPanelPreEnableTradingForMargin({
        shouldEnableTradingBeforeOrder: true,
        isNoEnoughMargin: true,
        isDepositRequired: false,
      }),
    ).toBe(false);
  });

  it('keeps deposit fallback reachable when the account is not activated', () => {
    expect(
      shouldBlockPerpsOrderPanelPreEnableTradingForMargin({
        shouldEnableTradingBeforeOrder: true,
        isNoEnoughMargin: true,
        isDepositRequired: true,
      }),
    ).toBe(false);
  });

  it('does not block normal order submission', () => {
    expect(
      shouldBlockPerpsOrderPanelPreEnableTradingForMargin({
        shouldEnableTradingBeforeOrder: false,
        isNoEnoughMargin: true,
        isDepositRequired: false,
      }),
    ).toBe(false);
  });
});

describe('shouldDisablePerpsOrderPanelTradingButton', () => {
  it('does not disable cached cold-start buttons for the account-loading timer alone', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: true,
        enableTradingLoading: false,
        enableTradingTriggered: false,
        enableTradingStatusPending: false,
        isLiveStatusPending: true,
      }),
    ).toBe(false);
  });

  it('keeps account loading blocking normal order submission after cold start', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: true,
        enableTradingLoading: false,
        enableTradingTriggered: false,
        enableTradingStatusPending: false,
        isLiveStatusPending: false,
      }),
    ).toBe(true);
  });

  it('keeps cached cold-start buttons enabled while background status is still pending', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: false,
        enableTradingLoading: true,
        enableTradingTriggered: false,
        enableTradingStatusPending: true,
        isLiveStatusPending: true,
      }),
    ).toBe(false);
  });

  it('blocks normal order submission during passive status refresh', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: false,
        enableTradingLoading: true,
        enableTradingTriggered: false,
        enableTradingStatusPending: true,
        isLiveStatusPending: false,
      }),
    ).toBe(true);
  });

  it('does not disable after passive status refresh lands before the loading timer clears', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: false,
        enableTradingLoading: true,
        enableTradingTriggered: false,
        enableTradingStatusPending: false,
        isLiveStatusPending: false,
      }),
    ).toBe(false);
  });

  it('keeps user-triggered enable trading loading blocking duplicate presses', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: false,
        enableTradingLoading: true,
        enableTradingTriggered: true,
        enableTradingStatusPending: true,
        isLiveStatusPending: false,
      }),
    ).toBe(true);
  });

  it('keeps user-triggered enable trading loading blocking duplicate presses during live status pending', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: false,
        enableTradingLoading: true,
        enableTradingTriggered: true,
        enableTradingStatusPending: true,
        isLiveStatusPending: true,
      }),
    ).toBe(true);
  });

  it('lets enable-trading accounts press the button when only BBO price is unavailable', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButton({
        isTradingStatusDisabled: false,
        shouldEnableTradingBeforeOrder: true,
        isNoEnoughMargin: false,
        isAccountLoading: false,
        isSubmitting: false,
        hasBboPriceError: true,
        isServerActionDisabled: false,
      }),
    ).toBe(false);
  });

  it('keeps BBO price errors blocking normal order submission', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButton({
        isTradingStatusDisabled: false,
        shouldEnableTradingBeforeOrder: false,
        isNoEnoughMargin: false,
        isAccountLoading: false,
        isSubmitting: false,
        hasBboPriceError: true,
        isServerActionDisabled: false,
      }),
    ).toBe(true);
  });

  it('keeps insufficient-margin buttons pressable so the press can show a toast', () => {
    expect(
      shouldDisablePerpsOrderPanelTradingButton({
        isTradingStatusDisabled: false,
        shouldEnableTradingBeforeOrder: false,
        isNoEnoughMargin: true,
        isAccountLoading: false,
        isSubmitting: false,
        hasBboPriceError: false,
        isServerActionDisabled: false,
      }),
    ).toBe(false);
  });
});

describe('shouldSkipPerpsOrderPanelComputedSizeValidation', () => {
  it('skips computed size validation only for pre-enable BBO unavailable flows', () => {
    expect(
      shouldSkipPerpsOrderPanelComputedSizeValidation({
        shouldValidateBboPriceError: false,
        hasBboPriceError: true,
      }),
    ).toBe(true);

    expect(
      shouldSkipPerpsOrderPanelComputedSizeValidation({
        shouldValidateBboPriceError: true,
        hasBboPriceError: true,
      }),
    ).toBe(false);

    expect(
      shouldSkipPerpsOrderPanelComputedSizeValidation({
        shouldValidateBboPriceError: false,
        hasBboPriceError: false,
      }),
    ).toBe(false);
  });
});
