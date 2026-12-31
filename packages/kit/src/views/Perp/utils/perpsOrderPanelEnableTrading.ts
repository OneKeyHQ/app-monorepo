import { isEqual } from 'lodash';

import type { ITradingFormData } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import type {
  IPerpsAbstractionModeSource,
  IPerpsActiveAccountStatusAtom,
  IPerpsSigningMode,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  formatTwapPriceForOrder,
  getTwapTriggerAbove,
} from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import { formatPriceToSignificantDigits } from '@onekeyhq/shared/src/utils/perpsUtils';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid/types';

import { convertPerpsSizeDisplayValueToToken } from '../components/TradingPanel/inputs/sizeInputConversion';

import type BigNumber from 'bignumber.js';

export type IPerpsOrderPanelEnableTradingStepKey =
  | 'deposit'
  | 'password'
  | 'builderFee'
  | 'agentRemoval'
  | 'agent'
  | 'abstraction';

export type IPerpsOrderPanelEnableTradingStep = {
  key: IPerpsOrderPanelEnableTradingStepKey;
  labelId: ETranslations;
  requiresSignature: boolean;
};

export type IPerpsOrderPanelEnableTradingMode = {
  canAutoEnableInOrderPanel: boolean;
  requiresEnableTradingDialogInOrderPanel: boolean;
  requiresExplicitEnableTrading: boolean;
};

type IPerpsEnableTradingAbstractionMode = {
  accountAddress?: string;
  mode?: EHyperLiquidAbstractionMode;
  source?: IPerpsAbstractionModeSource;
};

function resolveAbstractionOk({
  status,
  abstractionMode,
}: {
  status: IPerpsActiveAccountStatusAtom;
  abstractionMode?: IPerpsEnableTradingAbstractionMode;
}) {
  const liveModeMatchesAccount =
    abstractionMode &&
    abstractionMode.source !== 'cache' &&
    abstractionMode.accountAddress?.toLowerCase() ===
      status.accountAddress?.toLowerCase();

  if (liveModeMatchesAccount) {
    return (
      abstractionMode.mode === EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT ||
      abstractionMode.mode === EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN
    );
  }

  return status.details?.abstractionOk === true;
}

export function getPerpsOrderPanelEnableTradingModeByAccount({
  accountId,
  indexedAccountId,
  requiresPasswordSetupOrVerify = false,
}: {
  accountId?: string | null;
  indexedAccountId?: string | null;
  requiresPasswordSetupOrVerify?: boolean;
}): IPerpsOrderPanelEnableTradingMode {
  const resolvedAccountId = accountId ?? indexedAccountId;
  if (!resolvedAccountId) {
    return {
      canAutoEnableInOrderPanel: false,
      requiresEnableTradingDialogInOrderPanel: false,
      requiresExplicitEnableTrading: true,
    };
  }

  const isSoftwareAccount =
    accountUtils.isHdAccount({ accountId: resolvedAccountId }) ||
    accountUtils.isImportedAccount({ accountId: resolvedAccountId });
  const isHardwareAccount = accountUtils.isHwAccount({
    accountId: resolvedAccountId,
  });
  const shouldUseOrderPanelEnableTradingDialog =
    isHardwareAccount || !isSoftwareAccount || requiresPasswordSetupOrVerify;

  return {
    canAutoEnableInOrderPanel:
      isSoftwareAccount && !requiresPasswordSetupOrVerify,
    requiresEnableTradingDialogInOrderPanel:
      shouldUseOrderPanelEnableTradingDialog,
    requiresExplicitEnableTrading:
      !isSoftwareAccount || requiresPasswordSetupOrVerify,
  };
}

export function shouldShowPerpsOrderPanelTradingButtons({
  canShowCachedTradingButtons,
  statusReady,
  selectAccountLoading,
  accountStatus,
  enableTradingMode,
}: {
  canShowCachedTradingButtons: boolean;
  statusReady: boolean;
  selectAccountLoading: boolean;
  accountStatus: IPerpsActiveAccountStatusAtom;
  enableTradingMode: IPerpsOrderPanelEnableTradingMode;
}) {
  if (canShowCachedTradingButtons) {
    return true;
  }

  return (
    !selectAccountLoading &&
    statusReady &&
    Boolean(accountStatus.accountAddress) &&
    !accountStatus.accountNotSupport &&
    !accountStatus.canCreateAddress &&
    (Boolean(accountStatus.canTrade) ||
      enableTradingMode.canAutoEnableInOrderPanel ||
      enableTradingMode.requiresExplicitEnableTrading)
  );
}

export function shouldReservePerpsMobileEnableTradingLayout({
  isMobile,
  canShowTradingButtons,
}: {
  isMobile: boolean;
  canShowTradingButtons: boolean;
}) {
  return isMobile && !canShowTradingButtons;
}

export function getPerpsOrderPanelEnableTradingSteps(
  status: IPerpsActiveAccountStatusAtom,
  {
    signingMode = status.details?.signingMode,
    abstractionMode,
    passwordStatus,
  }: {
    signingMode?: IPerpsSigningMode;
    abstractionMode?: IPerpsEnableTradingAbstractionMode;
    passwordStatus?: {
      isPasswordSet: boolean;
      requiresPasswordSetupOrVerify: boolean;
    };
  } = {},
): IPerpsOrderPanelEnableTradingStep[] {
  const { details } = status;

  if (details?.activatedOk === false) {
    return [
      {
        key: 'deposit',
        labelId: ETranslations.perp_account_action_vault_transfer_deposit,
        requiresSignature: false,
      },
    ];
  }

  const steps: IPerpsOrderPanelEnableTradingStep[] = [];
  const useAgent = signingMode !== 'main';
  if (useAgent && passwordStatus?.requiresPasswordSetupOrVerify) {
    steps.push({
      key: 'password',
      labelId: passwordStatus.isPasswordSet
        ? ETranslations.confirm_unlock_passcode__title
        : ETranslations.set_unlock_passcode__title,
      requiresSignature: false,
    });
  }
  if (!details || details.builderFeeOk !== true) {
    steps.push({
      key: 'builderFee',
      labelId: ETranslations.global_approve,
      requiresSignature: true,
    });
  }
  if (useAgent && !details?.agentOk) {
    if (details?.requiresAgentRemovalSignature) {
      steps.push({
        key: 'agentRemoval',
        labelId: ETranslations.global_sign,
        requiresSignature: true,
      });
    }
    steps.push({
      key: 'agent',
      labelId: ETranslations.global_sign,
      requiresSignature: true,
    });
  }
  if (
    !details ||
    !resolveAbstractionOk({
      status,
      abstractionMode,
    })
  ) {
    steps.push({
      key: 'abstraction',
      labelId: ETranslations.perp_trade_button_enable_trading,
      requiresSignature: true,
    });
  }
  return steps;
}

export function getPerpsOrderPanelEnableTradingSignatureCount(
  steps: IPerpsOrderPanelEnableTradingStep[],
) {
  return steps.filter((step) => step.requiresSignature).length;
}

export type IPerpsOrderPanelPostEnableTradingResult =
  | 'continue'
  | 'noEnoughMargin'
  | 'stop';

export function shouldDisablePerpsOrderPanelTradingButton({
  isTradingStatusDisabled,
  shouldEnableTradingBeforeOrder,
  isNoEnoughMargin: _isNoEnoughMargin,
  isAccountLoading,
  isSubmitting,
  hasBboPriceError,
  isServerActionDisabled,
}: {
  isTradingStatusDisabled: boolean;
  shouldEnableTradingBeforeOrder: boolean;
  isNoEnoughMargin: boolean;
  isAccountLoading: boolean;
  isSubmitting: boolean;
  hasBboPriceError: boolean;
  isServerActionDisabled: boolean;
}) {
  return (
    isTradingStatusDisabled ||
    isAccountLoading ||
    isSubmitting ||
    (!shouldEnableTradingBeforeOrder && hasBboPriceError) ||
    isServerActionDisabled
  );
}

export function shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
  selectAccountLoading,
  enableTradingLoading,
  enableTradingTriggered,
  enableTradingStatusPending,
  isLiveStatusPending,
}: {
  selectAccountLoading: boolean;
  enableTradingLoading: boolean;
  enableTradingTriggered: boolean;
  enableTradingStatusPending: boolean;
  isLiveStatusPending: boolean;
}) {
  if (enableTradingLoading && enableTradingTriggered) {
    return true;
  }
  if (isLiveStatusPending) {
    return false;
  }
  if (enableTradingLoading && enableTradingStatusPending) {
    return true;
  }
  return selectAccountLoading;
}

export function shouldBlockPerpsOrderPanelPreEnableTradingForMargin({
  shouldEnableTradingBeforeOrder: _shouldEnableTradingBeforeOrder,
  isNoEnoughMargin: _isNoEnoughMargin,
  isDepositRequired: _isDepositRequired,
}: {
  shouldEnableTradingBeforeOrder: boolean;
  isNoEnoughMargin: boolean;
  isDepositRequired: boolean;
}) {
  // Pre-enable margin snapshots are not authoritative. Always resolve the
  // trading-enabled state first, then recheck margin with the latest account data.
  return false;
}

export function shouldSkipPerpsOrderPanelComputedSizeValidation({
  shouldValidateBboPriceError,
  hasBboPriceError,
}: {
  shouldValidateBboPriceError: boolean;
  hasBboPriceError: boolean;
}) {
  return !shouldValidateBboPriceError && hasBboPriceError;
}

export type IManualOrderInput = { unit: 'usd' | 'margin'; value: string };

type IActivationOrder = {
  isSpot?: boolean;
  manualInput?: IManualOrderInput | null;
  formData: Partial<ITradingFormData>;
  szDecimals: number;
  twapTriggerReferencePriceBN: BigNumber;
  computedSizeForSide: BigNumber;
  orderValue: BigNumber;
  maxPositionSize?: number;
  midPriceBN: BigNumber;
};

// Without a second confirmation the button press is the last review.
export function getPerpsOrderPanelActivationReview(
  before: IActivationOrder,
  after: IActivationOrder,
  reduceOnly: boolean,
): { blocked?: boolean; reviewedSize?: string; manualSize?: string } {
  const {
    formData: pressed,
    computedSizeForSide: size,
    midPriceBN: mid,
  } = before;
  // A quote tick can change the token size without changing the amount entered.
  const manualInput =
    !before.isSpot &&
    pressed.orderMode === 'standard' &&
    pressed.type === 'market' &&
    pressed.sizeInputMode === EPerpsSizeInputMode.MANUAL &&
    (!mid.eq(after.midPriceBN) || pressed.size !== after.formData.size) &&
    before.manualInput?.value &&
    isEqual(before.manualInput, after.manualInput)
      ? before.manualInput
      : undefined;
  const formData = manualInput
    ? { ...pressed, size: after.formData.size }
    : pressed;
  if (!isEqual(formData, after.formData)) return { blocked: true };

  // SizeInput writes in an effect. A new quote can render before that write.
  if (manualInput) {
    const manualSize = convertPerpsSizeDisplayValueToToken({
      displayValue: manualInput.value,
      inputMode: manualInput.unit,
      referencePrice: formatPriceToSignificantDigits(
        after.midPriceBN,
        after.szDecimals,
      ),
      leverage: pressed.leverage ?? 1,
      szDecimals: after.szDecimals,
    });
    return manualSize && !after.computedSizeForSide.eq(manualSize)
      ? { manualSize }
      : {};
  }

  const twap =
    formData.orderMode === 'twap' && formData.twapTriggerPrice?.trim();
  if (twap || (!before.isSpot && formData.orderMode === 'trigger')) {
    const triggerPrice = twap
      ? formatTwapPriceForOrder({
          price: twap,
          szDecimals: before.szDecimals,
          assetType: before.isSpot ? 'spot' : 'perp',
        })
      : formData.triggerPrice;
    const direction = getTwapTriggerAbove({
      triggerPrice: triggerPrice ?? '',
      markPrice: twap ? before.twapTriggerReferencePriceBN : mid,
    });
    const latestDirection = getTwapTriggerAbove({
      triggerPrice: triggerPrice ?? '',
      markPrice: twap ? after.twapTriggerReferencePriceBN : after.midPriceBN,
    });
    // Spot leaves missing or equal marks to the existing order form validation.
    if (
      before.isSpot &&
      (direction === undefined || latestDirection === undefined)
    )
      return {};
    if (direction === undefined || direction !== latestDirection)
      return { blocked: true };
  }
  if (
    before.isSpot &&
    (formData.orderMode !== 'standard' || formData.type !== 'limit')
  )
    return {};
  if (!size.isFinite() || !size.gt(0)) return {};
  if (formData.sizeInputMode !== EPerpsSizeInputMode.SLIDER) return {};
  if (formData.orderMode === 'twap') {
    if (reduceOnly) return {};
    if (
      after.maxPositionSize !== undefined &&
      !size.lte(after.maxPositionSize)
    ) {
      return { blocked: true };
    }
  } else if (!before.orderValue.isFinite() || !before.orderValue.gt(0)) {
    // A missing quote leaves only a percentage on screen. Use the first
    // priced form after activation to validate and submit that percentage.
    return {};
  }
  return { reviewedSize: size.toFixed() };
}

export function getPerpsOrderPanelPostEnableTradingResult({
  enableTradingShouldContinue,
  shouldIgnoreEnableTradingResult,
  isOrderContextChanged,
  isNoEnoughMargin,
}: {
  enableTradingShouldContinue: boolean | undefined;
  shouldIgnoreEnableTradingResult: boolean;
  isOrderContextChanged: boolean;
  isNoEnoughMargin: boolean;
}): IPerpsOrderPanelPostEnableTradingResult {
  if (
    !enableTradingShouldContinue ||
    shouldIgnoreEnableTradingResult ||
    isOrderContextChanged
  ) {
    return 'stop';
  }

  if (isNoEnoughMargin) {
    return 'noEnoughMargin';
  }

  return 'continue';
}
