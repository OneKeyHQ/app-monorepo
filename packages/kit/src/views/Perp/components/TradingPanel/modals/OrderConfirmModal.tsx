import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  OverlayPageHostScope,
  OverlayPageOwnerScope,
} from '@onekeyfe/react-native-native-overlay';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Checkbox,
  DashText,
  Dialog,
  SizableText,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  type ITradingFormData,
  useActiveTradeInstrumentAtom,
  useHyperliquidActions,
  useTradingFormAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  type IPerpsSimplePendingLeverage,
  perpsActivePositionAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { jotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import {
  EJotaiContextStoreNames,
  type IPerpsOrderSigner,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountStatusAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors/errors/localError';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  formatTwapEstimatedSliceSize,
  formatTwapPriceForOrder,
} from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import {
  formatLocalizedNumberString,
  numberFormat,
} from '@onekeyhq/shared/src/utils/numberUtils';
import {
  formatPriceToSignificantDigits,
  formatSpotPriceToValid,
  getSpotTokenDisplayName,
  inferTpsl,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import {
  ETriggerOrderType,
  type IPerpsTradingUiMode,
} from '@onekeyhq/shared/types/hyperliquid/types';

import { useOrderConfirm, useTradingCalculationsForSide } from '../../../hooks';
import { useActiveTradeDisplay } from '../../../hooks/useActiveTradeDisplay';
import {
  getCurrentSimpleOrderCapacity,
  hasTradeCapacity,
  sameLeverage,
} from '../../../hooks/useLiquidationPrice';
import { useIsPerpsAccountSelectionResolved } from '../../../hooks/usePerpsAccountScopedCacheAddress';
import { getCurrentPerpsMarketDataFreshness } from '../../../hooks/usePerpsMarketDataFreshness';
import { useTradingPrice } from '../../../hooks/useTradingPrice';
import { PerpsAccountSelectorProviderMirror } from '../../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../../PerpsProviderMirror';
import { getPerpsAccountScopedListData } from '../../../utils/accountScopedData';
import { isBelowMinimumOrderValue } from '../../../utils/minimumOrderGuard';
import {
  getTradingButtonStyleProps,
  getTradingSideTextColor,
} from '../../../utils/styleUtils';
import { getTifLabel } from '../../../utils/timeInForce';
import { isAddPositionScopeValid } from '../../OrderInfoPanel/utils/addPosition';
import {
  PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
  usePerpDialogButtonSize,
} from '../../PerpDialogLayout';
import { TradingGuardWrapper } from '../../TradingGuardWrapper';
import { LiquidationPriceDisplay } from '../components/LiquidationPriceDisplay';
import { formatBboModeLabel } from '../selectors/bboDisplay';

import { AggressiveLimitPriceWarning } from './AggressiveLimitPriceWarning';

import type { IEnableTradingWithDepositFallbackResult } from '../../../hooks/useEnableTradingWithDepositFallback';
import type { IAggressiveLimitPriceWarning } from '../../../utils/aggressiveLimitPrice';
import type { IOverlayPageScope } from '@onekeyfe/react-native-native-overlay';
import type { IntlShape } from 'react-intl';

const SAVED_FEE_BENCHMARK_RATE = 0.0004;

function formatOrderPriceDisplay({
  price,
  isSpot,
  szDecimals,
}: {
  price: string;
  isSpot: boolean;
  szDecimals: number;
}) {
  const formattedPrice = isSpot
    ? formatSpotPriceToValid(price, szDecimals)
    : formatPriceToSignificantDigits(price, szDecimals);
  return `$${formatLocalizedNumberString(formattedPrice)}`;
}

interface IOrderConfirmContentProps {
  isDialogClosedRef: { current: boolean };
  reviewedLeverage?: IPerpsSimplePendingLeverage['target'];
  onClose?: () => void;
  beforeDeposit?: () => void;
  overrideSide?: 'long' | 'short';
  enableTradingBeforeConfirm?: (
    context: IOrderConfirmEnableTradingBeforeConfirmContext,
  ) => Promise<IEnableTradingWithDepositFallbackResult>;
  enableTradingAccountKey?: string;
  // Independent (chart-popover) order data. When set, display and submit use
  // this instead of the global tradingFormAtom; submit bypasses useOrderConfirm.
  formDataOverride?: ITradingFormData;
  priceOverride?: string;
  // Coin the override ticket was built for; submit aborts if the live active
  // instrument no longer matches (active-asset switch between press and confirm).
  expectedCoin?: string;
  expectedAccountAddress?: string;
  expectedTwapTriggerAbove?: boolean;
  tradingUiMode?: IPerpsTradingUiMode;
  aggressiveLimitPriceWarning?: IAggressiveLimitPriceWarning;
  // Fired only after a successful override submit (chart popover closes itself).
  onConfirmSuccess?: () => void;
  addPositionAccountAddress?: string;
}

type IOrderConfirmAccountForKey = {
  accountId?: string | null;
  indexedAccountId?: string | null;
  accountAddress?: string | null;
};

interface IOrderConfirmEnableTradingBeforeConfirmContext {
  closeDialog: () => void;
  shouldIgnoreResult: () => boolean;
}

function getOrderConfirmAccountKey(account: IOrderConfirmAccountForKey) {
  const accountId = account.accountId ?? account.indexedAccountId;
  if (!accountId && !account.accountAddress) {
    return undefined;
  }
  return `${accountId ?? ''}:${account.accountAddress ?? ''}`;
}

export function useSubmitReviewedPerpsOrder(
  reviewedLeverage: IPerpsSimplePendingLeverage['target'] | undefined,
) {
  const actions = useHyperliquidActions();
  const intl = useIntl();
  return useCallback(
    async ({
      coin,
      addPositionAccountAddress,
      shouldIgnore,
      onDispatch,
      ...order
    }: {
      coin: string;
      addPositionAccountAddress?: string;
      shouldIgnore: () => boolean;
      onDispatch?: () => void;
      assetId: number;
      price: string;
      formData: ITradingFormData;
      expectedAccountAddress?: string;
      expectedSigner?: IPerpsOrderSigner;
      tradingUiMode?: IPerpsTradingUiMode;
    }) => {
      const expectedSigner =
        order.expectedSigner ?? actions.current.getOrderSigner();
      let price = order.price;
      if (
        order.tradingUiMode === 'simple' &&
        order.formData.type === 'market'
      ) {
        const quote = await backgroundApiProxy.serviceHyperliquid
          .getMarketOrderReferencePrice(coin)
          .catch(() => undefined);
        if (shouldIgnore()) return false;
        if (!quote || !getCurrentPerpsMarketDataFreshness().isReady) {
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.perp_offline }),
          });
          return false;
        }
        price = quote;
      }
      if (addPositionAccountAddress) {
        const positions = jotaiContextStore
          .getStore({ storeName: EJotaiContextStoreNames.perps })
          ?.get(perpsActivePositionAtom());
        const currentPosition =
          positions &&
          getPerpsAccountScopedListData({
            activeAccountAddress: order.expectedAccountAddress,
            dataAccountAddress: positions.accountAddress,
            data: positions.activePositions,
          }).find((item) => item.position.coin === coin)?.position;
        if (
          !isAddPositionScopeValid({
            expectedAccountAddress: addPositionAccountAddress,
            currentAccountAddress: order.expectedAccountAddress,
            coin,
            isBuy: order.formData.side === 'long',
            currentPosition,
          })
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.position_or_account_changed__msg,
            }),
          });
          return false;
        }
      }
      if (
        order.tradingUiMode === 'simple' &&
        order.formData.orderMode === 'standard' &&
        !order.formData.reduceOnly
      ) {
        const value = new BigNumber(order.formData.size).times(price);
        if (!value.isFinite() || isBelowMinimumOrderValue(value)) {
          Toast.error({
            title: intl.formatMessage(
              { id: ETranslations.perp_simple_minimum_order_value__msg },
              { amount: '$10' },
            ),
          });
          return false;
        }
      }
      if (order.tradingUiMode === 'simple') {
        const capacity = getCurrentSimpleOrderCapacity(
          coin,
          order.expectedAccountAddress,
        );
        if (
          !reviewedLeverage ||
          reviewedLeverage.value !== order.formData.leverage ||
          !sameLeverage(reviewedLeverage, capacity?.leverage) ||
          !hasTradeCapacity(capacity, order.formData.side)
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.target_market_data_changed__msg,
            }),
          });
          return false;
        }
      }
      onDispatch?.();
      await actions.current.submitOrder({
        ...order,
        expectedSigner,
        price,
        reviewedMarket: reviewedLeverage && {
          coin,
          leverage: {
            type: reviewedLeverage.type,
            value: reviewedLeverage.value,
          },
          addToPosition: Boolean(addPositionAccountAddress),
        },
        expectedAccountAddress:
          addPositionAccountAddress ?? order.expectedAccountAddress,
      });
      return true;
    },
    [actions, intl, reviewedLeverage],
  );
}

function OrderConfirmContent({
  isDialogClosedRef,
  reviewedLeverage,
  onClose,
  beforeDeposit,
  overrideSide,
  enableTradingBeforeConfirm,
  enableTradingAccountKey,
  formDataOverride,
  priceOverride,
  expectedCoin,
  expectedAccountAddress,
  expectedTwapTriggerAbove,
  tradingUiMode,
  aggressiveLimitPriceWarning,
  onConfirmSuccess,
  addPositionAccountAddress,
}: IOrderConfirmContentProps) {
  const dialogButtonSize = usePerpDialogButtonSize();
  const [isPreparingEnableTrading, setIsPreparingEnableTrading] =
    useState(false);
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const [{ details }] = usePerpsActiveAccountStatusAtom();
  const currentAccountKey = useMemo(
    () => getOrderConfirmAccountKey(perpsAccount),
    [perpsAccount],
  );
  // Another extension page can switch signers without changing the address.
  const [openingSigner] = useState(() =>
    perpsAccount.accountId && details?.signingMode
      ? { accountId: perpsAccount.accountId, mode: details.signingMode }
      : undefined,
  );
  const currentAccountKeyRef = useRef(currentAccountKey);
  useLayoutEffect(() => {
    isDialogClosedRef.current = false;
    return () => {
      isDialogClosedRef.current = true;
    };
  }, [isDialogClosedRef]);
  const closeDialog = useCallback(() => {
    isDialogClosedRef.current = true;
    onClose?.();
  }, [isDialogClosedRef, onClose]);
  const selectionResolved = useIsPerpsAccountSelectionResolved();
  const accountMatchesSnapshot =
    !!openingSigner &&
    perpsAccount.accountId === openingSigner.accountId &&
    details?.signingMode === openingSigner.mode &&
    !!expectedAccountAddress &&
    perpsAccount.accountAddress?.toLowerCase() ===
      expectedAccountAddress.toLowerCase();
  useLayoutEffect(() => {
    if (
      !accountMatchesSnapshot ||
      (tradingUiMode === 'simple' && !selectionResolved)
    ) {
      closeDialog();
    }
  }, [accountMatchesSnapshot, closeDialog, selectionResolved, tradingUiMode]);
  const closeBeforeDeposit = useCallback(() => {
    closeDialog();
    beforeDeposit?.();
  }, [beforeDeposit, closeDialog]);
  const shouldIgnoreEnableTradingResult = useCallback(() => {
    return Boolean(
      isDialogClosedRef.current ||
      (enableTradingAccountKey &&
        currentAccountKeyRef.current !== enableTradingAccountKey),
    );
  }, [enableTradingAccountKey, isDialogClosedRef]);

  useEffect(() => {
    currentAccountKeyRef.current = currentAccountKey;
  }, [currentAccountKey]);

  const submitReviewed = useSubmitReviewedPerpsOrder(reviewedLeverage);
  const [isOverrideSubmitting, setIsOverrideSubmitting] = useState(false);
  const overrideSubmitLock = useRef(false);
  const { isSubmitting: atomIsSubmitting, handleConfirm: confirmOrder } =
    useOrderConfirm({
      expectedAccountAddress,
      expectedSigner: openingSigner,
      expectedTwapTriggerAbove,
      onSuccess: () => {
        closeDialog();
      },
      onError: () => {
        closeDialog();
      },
    });
  const isSubmitting = formDataOverride
    ? isOverrideSubmitting
    : atomIsSubmitting;
  const [perpsCustomSettings, setPerpsCustomSettings] =
    usePerpsCustomSettingsAtom();
  const [atomFormData] = useTradingFormAtom();
  const formData = useMemo(
    () =>
      formDataOverride
        ? {
            ...formDataOverride,
            price: priceOverride ?? formDataOverride.price,
          }
        : atomFormData,
    [atomFormData, formDataOverride, priceOverride],
  );
  const [activeInstrument] = useActiveTradeInstrumentAtom();
  const isSpot = activeInstrument.mode === 'spot';
  const effectiveSide = overrideSide || formData.side;
  const {
    computedSizeForSide: atomComputedSizeForSide,
    orderValue: atomOrderValue,
  } = useTradingCalculationsForSide(effectiveSide);
  // The independent popover holds its own size/price, so calculations derived
  // from the global atom must be overridden for an accurate confirm display.
  const computedSizeForSide = useMemo(
    () =>
      formDataOverride
        ? new BigNumber(formDataOverride.size || '0')
        : atomComputedSizeForSide,
    [atomComputedSizeForSide, formDataOverride],
  );
  const orderValue = useMemo(
    () =>
      formDataOverride
        ? computedSizeForSide.multipliedBy(
            new BigNumber((priceOverride ?? formDataOverride.price) || '0'),
          )
        : atomOrderValue,
    [atomOrderValue, computedSizeForSide, formDataOverride, priceOverride],
  );
  const szDecimals =
    activeInstrument.mode === 'spot'
      ? (activeInstrument.universe?.baseSzDecimals ?? 2)
      : (activeInstrument.universe?.szDecimals ?? 2);
  const actionColor = getTradingSideTextColor(effectiveSide);

  const [onekeyFee, setOnekeyFee] = useState<number | undefined>(undefined);
  useEffect(() => {
    void backgroundApiProxy.simpleDb.perp
      .getExpectMaxBuilderFee()
      .then((fee) => {
        setOnekeyFee(fee ?? 0);
      });
  }, []);
  const buttonStyleProps = getTradingButtonStyleProps(effectiveSide);
  const intl = useIntl();

  const isTriggerMode = formData.orderMode === 'trigger';
  const isScaleMode = formData.orderMode === 'scale';
  const isTwapMode = formData.orderMode === 'twap';
  const isAlgoOrderMode = isScaleMode || isTwapMode;
  const isLimitTrigger =
    formData.triggerOrderType === ETriggerOrderType.TRIGGER_LIMIT;
  const limitTifLabel = getTifLabel(formData.limitTif ?? 'Gtc') ?? 'GTC';
  const shouldShowStandardLimitTif =
    !isSpot && !isTriggerMode && !isAlgoOrderMode && formData.type === 'limit';

  const { baseName: activeBaseName } = useActiveTradeDisplay();
  const { midPriceBN } = useTradingPrice({
    allowSpotMarkPriceFallback: !isTwapMode,
  });

  const triggerTypeLabel = useMemo(() => {
    if (!isTriggerMode) return null;
    switch (formData.triggerOrderType) {
      case ETriggerOrderType.TRIGGER_MARKET:
        return intl.formatMessage({
          id: ETranslations.perp_order_trigger_market,
        });
      case ETriggerOrderType.TRIGGER_LIMIT:
        return intl.formatMessage({
          id: ETranslations.perp_order_trigger_limit,
        });
      default:
        return null;
    }
  }, [isTriggerMode, formData.triggerOrderType, intl]);

  const twapPreview = useMemo(() => {
    if (!isTwapMode) {
      return null;
    }
    // The user must confirm the exact wire prices the submit path sends.
    const triggerPrice = formatTwapPriceForOrder({
      price: formData.twapTriggerPrice,
      szDecimals,
      assetType: isSpot ? 'spot' : 'perp',
    });
    const stopPrice = formatTwapPriceForOrder({
      price: formData.twapStopPrice,
      szDecimals,
      assetType: isSpot ? 'spot' : 'perp',
    });
    return {
      minutes: Number(formData.twapDurationMinutes ?? 0),
      triggerPrice: triggerPrice
        ? `$${formatLocalizedNumberString(triggerPrice)}`
        : undefined,
      stopPrice: stopPrice
        ? `$${formatLocalizedNumberString(stopPrice)}`
        : undefined,
    };
  }, [
    formData.twapDurationMinutes,
    formData.twapStopPrice,
    formData.twapTriggerPrice,
    isSpot,
    isTwapMode,
    szDecimals,
  ]);
  const twapEstimatedSliceSizeDisplay = useMemo(
    () =>
      isTwapMode
        ? formatTwapEstimatedSliceSize({
            size: computedSizeForSide,
            midPrice: midPriceBN,
            symbol: activeBaseName,
            szDecimals,
            durationMinutes: Number(formData.twapDurationMinutes ?? ''),
          })
        : undefined,
    [
      computedSizeForSide,
      formData.twapDurationMinutes,
      isTwapMode,
      szDecimals,
      midPriceBN,
      activeBaseName,
    ],
  );

  const _inferredTpslBadge = useMemo(() => {
    if (!isTriggerMode || !formData.triggerPrice) return null;
    const triggerPriceBN = new BigNumber(formData.triggerPrice);
    if (
      !triggerPriceBN.isFinite() ||
      triggerPriceBN.lte(0) ||
      !midPriceBN.isFinite() ||
      midPriceBN.lte(0) ||
      triggerPriceBN.eq(midPriceBN)
    ) {
      return null;
    }
    const tpsl = inferTpsl({
      side: effectiveSide,
      triggerPrice: triggerPriceBN,
      currentPrice: midPriceBN,
    });
    if (tpsl === 'tp') {
      return intl.formatMessage({
        id:
          effectiveSide === 'long'
            ? ETranslations.perps_take_profit_buy
            : ETranslations.perps_take_profit_sell,
      });
    }
    return intl.formatMessage({
      id:
        effectiveSide === 'long'
          ? ETranslations.perps_stop_loss_buy
          : ETranslations.perps_stop_loss_sell,
    });
  }, [isTriggerMode, formData.triggerPrice, midPriceBN, effectiveSide, intl]);

  const actionText = isSpot
    ? intl.formatMessage({
        id:
          effectiveSide === 'long'
            ? ETranslations.dexmarket_details_transactions_buy
            : ETranslations.dexmarket_details_transactions_sell,
      })
    : intl.formatMessage({
        id:
          effectiveSide === 'long'
            ? ETranslations.perp_trade_long
            : ETranslations.perp_trade_short,
      });

  const orderTypeText = useMemo(() => {
    if (isScaleMode) {
      return intl.formatMessage({
        id: ETranslations.perp_scale_order__title,
      });
    }
    if (isTwapMode) {
      return intl.formatMessage({
        id: ETranslations.perp_twap_order__title,
      });
    }
    return actionText;
  }, [actionText, intl, isScaleMode, isTwapMode]);

  const yesText = intl.formatMessage({ id: ETranslations.perp_yes__title });
  const noText = intl.formatMessage({ id: ETranslations.perp_no__title });
  const minuteUnit = intl
    .formatMessage({ id: ETranslations.Limit_expire_minutes })
    .toLowerCase();

  const sizeDisplay = useMemo(() => {
    const sizeString = computedSizeForSide.toFixed(szDecimals);
    if (activeInstrument?.coin) {
      // Spot coins use @N format, resolve to display name (e.g. HYPE)
      const coinDisplay =
        activeInstrument.mode === 'spot'
          ? getSpotTokenDisplayName(
              activeInstrument.universe?.baseName ?? activeInstrument.coin,
            )
          : parseDexCoin(activeInstrument.coin).displayName;
      return `${sizeString} ${coinDisplay}`;
    }
    return sizeString;
  }, [
    computedSizeForSide,
    szDecimals,
    activeInstrument?.coin,
    activeInstrument.mode,
    activeInstrument.universe,
  ]);

  const priceDisplay = useMemo(() => {
    if (formData.type === 'market') {
      return (
        <SizableText size="$bodyMdMedium">
          {intl.formatMessage({
            id: ETranslations.perp_trade_market,
          })}
        </SizableText>
      );
    }

    if (formData.bboPriceMode) {
      const { offsetTicks, type } = formData.bboPriceMode;
      const modeName = intl.formatMessage({
        id:
          type === 'counterparty'
            ? ETranslations.Perps_BBO_Counterparty
            : ETranslations.Perps_BBO_Queue,
      });

      return (
        <YStack alignItems="flex-end" gap="$1">
          <SizableText size="$bodyMdMedium">
            {formatBboModeLabel(modeName, offsetTicks)}
          </SizableText>
        </YStack>
      );
    }

    if (!formData.price) {
      return (
        <SizableText size="$bodyMdMedium">
          {intl.formatMessage({
            id: ETranslations.perp_trade_market,
          })}
        </SizableText>
      );
    }

    return (
      <SizableText size="$bodyMdMedium">
        {formatOrderPriceDisplay({
          price: formData.price,
          isSpot,
          szDecimals,
        })}
      </SizableText>
    );
  }, [
    formData.type,
    formData.price,
    formData.bboPriceMode,
    intl,
    isSpot,
    szDecimals,
  ]);

  const buttonText = useMemo(() => {
    if (isSubmitting) {
      return intl.formatMessage({
        id: ETranslations.perp_trading_button_placing,
      });
    }
    return intl.formatMessage({
      id: ETranslations.perp_confirm_order,
    });
  }, [isSubmitting, intl]);

  const setSkipOrderConfirm = useCallback(
    (value: boolean) => {
      setPerpsCustomSettings({
        ...perpsCustomSettings,
        skipOrderConfirm: value,
      });
    },
    [perpsCustomSettings, setPerpsCustomSettings],
  );

  const isConfirmLoading = isSubmitting || isPreparingEnableTrading;
  const isConfirmDisabled =
    isConfirmLoading || !selectionResolved || !accountMatchesSnapshot;

  const submitReviewedOrder = useCallback(async () => {
    if (
      !formDataOverride ||
      overrideSubmitLock.current ||
      isDialogClosedRef.current
    ) {
      return;
    }
    if (activeInstrument.assetId === undefined) {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.perp_token_info_not_found__msg,
        }),
      });
      return;
    }
    // Active asset may have switched between pressing buy/sell and confirming;
    // never submit the snapshot ticket against a different live coin. Mirrors
    // the keyless string submitOrder itself throws (actions.ts) — no i18n key.
    if (expectedCoin && activeInstrument.coin !== expectedCoin) {
      Toast.error({
        title: 'Trading market changed. Please review and submit again.',
      });
      closeDialog();
      return;
    }
    if (!getCurrentPerpsMarketDataFreshness().isReady) {
      Toast.error({
        title: intl.formatMessage({ id: ETranslations.perp_offline }),
        message: intl.formatMessage({
          id: ETranslations.perps_offline_moblie,
        }),
      });
      return;
    }
    overrideSubmitLock.current = true;
    setIsOverrideSubmitting(true);
    try {
      const submitted = await submitReviewed({
        coin: expectedCoin ?? activeInstrument.coin,
        addPositionAccountAddress,
        shouldIgnore: () => isDialogClosedRef.current,
        assetId: activeInstrument.assetId,
        expectedAccountAddress,
        expectedSigner: openingSigner,
        tradingUiMode,
        formData: formDataOverride,
        price: priceOverride ?? formDataOverride.price,
      });
      if (!submitted) return;
      onConfirmSuccess?.();
      closeDialog();
    } catch {
      // submitOrder has already surfaced the error; the ticket keeps its draft.
      closeDialog();
    } finally {
      overrideSubmitLock.current = false;
      if (!isDialogClosedRef.current) setIsOverrideSubmitting(false);
    }
  }, [
    addPositionAccountAddress,
    activeInstrument.assetId,
    activeInstrument.coin,
    closeDialog,
    expectedCoin,
    expectedAccountAddress,
    openingSigner,
    tradingUiMode,
    formDataOverride,
    isDialogClosedRef,
    submitReviewed,
    intl,
    onConfirmSuccess,
    priceOverride,
  ]);

  const handleConfirm = useCallback(async () => {
    if (isConfirmDisabled || isDialogClosedRef.current) {
      return;
    }

    if (formDataOverride) {
      await submitReviewedOrder();
      return;
    }

    if (enableTradingBeforeConfirm) {
      if (shouldIgnoreEnableTradingResult()) {
        closeDialog();
        return;
      }

      let result: IEnableTradingWithDepositFallbackResult | undefined;
      setIsPreparingEnableTrading(true);
      try {
        result = await enableTradingBeforeConfirm({
          closeDialog,
          shouldIgnoreResult: shouldIgnoreEnableTradingResult,
        });
      } finally {
        if (!isDialogClosedRef.current) {
          setIsPreparingEnableTrading(false);
        }
      }

      if (shouldIgnoreEnableTradingResult()) {
        if (!isDialogClosedRef.current) {
          closeDialog();
        }
        return;
      }

      if (!result?.shouldContinue) {
        closeDialog();
        return;
      }
    }

    closeDialog();
    void confirmOrder(overrideSide, computedSizeForSide.toFixed());
  }, [
    closeDialog,
    confirmOrder,
    computedSizeForSide,
    enableTradingBeforeConfirm,
    formDataOverride,
    isDialogClosedRef,
    isConfirmDisabled,
    overrideSide,
    shouldIgnoreEnableTradingResult,
    submitReviewedOrder,
  ]);

  const savedFeeDisplay = useMemo(() => {
    if (!orderValue.isFinite() || orderValue.lte(0)) {
      return undefined;
    }
    const savedFee = orderValue.multipliedBy(SAVED_FEE_BENCHMARK_RATE);
    if (savedFee.lt(0.01)) {
      return undefined;
    }
    const savedFeeStr = savedFee.toFixed(2, BigNumber.ROUND_HALF_UP);
    if (!Number.isFinite(Number(savedFeeStr)) || Number(savedFeeStr) <= 0) {
      return undefined;
    }
    return numberFormat(savedFeeStr, {
      formatter: 'value',
      formatterOptions: { currency: '$' },
    });
  }, [orderValue]);

  const actionSideLabel = intl.formatMessage({
    id:
      effectiveSide === 'long'
        ? ETranslations.dexmarket_details_transactions_buy
        : ETranslations.dexmarket_details_transactions_sell,
  });
  const actionLabel = isAlgoOrderMode
    ? orderTypeText
    : (triggerTypeLabel ?? orderTypeText);
  const shouldShowActionSide = isAlgoOrderMode || Boolean(triggerTypeLabel);
  const scaleDistributionLabel =
    formData.scaleSizeDistribution === 'increasing'
      ? intl.formatMessage({
          id: ETranslations.perp_scale_increasing_distribution__action,
        })
      : intl.formatMessage({
          id: ETranslations.perp_scale_fixed_distribution__action,
        });

  return (
    <YStack gap="$4" p="$1">
      {aggressiveLimitPriceWarning ? (
        <AggressiveLimitPriceWarning warning={aggressiveLimitPriceWarning} />
      ) : null}

      {/* Order Details */}
      <YStack gap="$3">
        {/* Action */}
        {!isScaleMode ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_trade_order_type,
              })}
            </SizableText>
            {shouldShowActionSide ? (
              <SizableText size="$bodyMdMedium" color={actionColor}>
                {actionLabel}
                {' /'} {actionSideLabel}
              </SizableText>
            ) : (
              <SizableText size="$bodyMdMedium" color={actionColor}>
                {actionLabel}
              </SizableText>
            )}
          </XStack>
        ) : null}

        {/* Trigger Price (trigger orders only) */}
        {isTriggerMode && formData.triggerPrice ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.dexmarket_pro_trigger_price,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {formatOrderPriceDisplay({
                price: formData.triggerPrice,
                isSpot,
                szDecimals,
              })}
            </SizableText>
          </XStack>
        ) : null}

        {/* Execution Price (limit trigger orders only) */}
        {isTriggerMode && isLimitTrigger && formData.executionPrice ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perps_pro_execution_price,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {formatOrderPriceDisplay({
                price: formData.executionPrice,
                isSpot,
                szDecimals,
              })}
            </SizableText>
          </XStack>
        ) : null}

        {/* Reduce Only (trigger orders) */}
        {isTriggerMode ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perps_reduce_only,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {formData.triggerReduceOnly ? yesText : noText}
            </SizableText>
          </XStack>
        ) : null}

        {isScaleMode ? (
          <>
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_trade_order_type,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium" color={actionColor}>
                {shouldShowActionSide
                  ? `${actionLabel} / ${actionSideLabel}`
                  : actionLabel}
              </SizableText>
            </XStack>
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_position_position_size,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">{sizeDisplay}</SizableText>
            </XStack>
            {orderValue.isFinite() && orderValue.gt(0) ? (
              <XStack justifyContent="space-between" alignItems="center">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.perp_trade_order_value,
                  })}
                </SizableText>
                <SizableText size="$bodyMdMedium">
                  {numberFormat(orderValue.toFixed(2), {
                    formatter: 'value',
                    formatterOptions: { currency: '$' },
                  })}
                </SizableText>
              </XStack>
            ) : null}
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_scale_lower_price_label__title,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">
                {formatOrderPriceDisplay({
                  price: formData.scaleLowerPrice ?? '0',
                  isSpot,
                  szDecimals,
                })}
              </SizableText>
            </XStack>
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_scale_upper_price_label__title,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">
                {formatOrderPriceDisplay({
                  price: formData.scaleUpperPrice ?? '0',
                  isSpot,
                  szDecimals,
                })}
              </SizableText>
            </XStack>
            {isSpot ? null : (
              <XStack justifyContent="space-between" alignItems="center">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.perp_scale_amount_distribution__title,
                  })}
                </SizableText>
                <SizableText size="$bodyMdMedium">
                  {scaleDistributionLabel}
                </SizableText>
              </XStack>
            )}
          </>
        ) : null}

        {isTwapMode && twapPreview ? (
          <>
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_twap_duration__title,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">
                {twapPreview.minutes} {minuteUnit}
              </SizableText>
            </XStack>
            {twapPreview.triggerPrice ? (
              <XStack justifyContent="space-between" alignItems="center">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.dexmarket_pro_trigger_price,
                  })}
                </SizableText>
                <SizableText size="$bodyMdMedium">
                  {twapPreview.triggerPrice}
                </SizableText>
              </XStack>
            ) : null}
            {twapPreview.stopPrice ? (
              <XStack justifyContent="space-between" alignItems="center">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {intl.formatMessage({
                    id:
                      effectiveSide === 'long'
                        ? ETranslations.perp_scale_upper_price_label__title
                        : ETranslations.perp_scale_lower_price_label__title,
                  })}
                </SizableText>
                <SizableText size="$bodyMdMedium">
                  {twapPreview.stopPrice}
                </SizableText>
              </XStack>
            ) : null}
          </>
        ) : null}

        {/* Position Size */}
        {!isScaleMode ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_position_position_size,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">{sizeDisplay}</SizableText>
          </XStack>
        ) : null}

        {/* Order Value */}
        {!isScaleMode && orderValue.isFinite() && orderValue.gt(0) ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_trade_order_value,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {numberFormat(orderValue.toFixed(2), {
                formatter: 'value',
                formatterOptions: { currency: '$' },
              })}
            </SizableText>
          </XStack>
        ) : null}

        {isTwapMode ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_twap_randomize__title,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {formData.twapRandomize ? yesText : noText}
            </SizableText>
          </XStack>
        ) : null}

        {twapEstimatedSliceSizeDisplay ? (
          <XStack justifyContent="space-between" alignItems="center">
            <DashText
              size="$bodyMd"
              color="$textSubdued"
              dashColor="$textDisabled"
              dashThickness={0.5}
              tooltip={intl.formatMessage({
                id: ETranslations.perp_twap_child_order_size__desc,
              })}
              tooltipTitle={intl.formatMessage({
                id: ETranslations.perp_twap_child_order_size__title,
              })}
            >
              {intl.formatMessage({
                id: ETranslations.perp_twap_child_order_size__title,
              })}
            </DashText>
            <SizableText size="$bodyMdMedium">
              {twapEstimatedSliceSizeDisplay}
            </SizableText>
          </XStack>
        ) : null}

        {/* Price (standard orders only — trigger orders show trigger/execution price above) */}
        {!isTriggerMode && !isAlgoOrderMode ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_orderbook_price,
              })}
            </SizableText>
            {priceDisplay}
          </XStack>
        ) : null}

        {shouldShowStandardLimitTif ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_time_in_force__title,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">{limitTifLabel}</SizableText>
          </XStack>
        ) : null}

        {/* Liquidation Price */}
        {isSpot || isAlgoOrderMode ? null : (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_position_liq_price,
              })}
            </SizableText>
            <SizableText size="$bodyMd">
              <LiquidationPriceDisplay
                textSize="$bodyMdMedium"
                side={effectiveSide}
                size={computedSizeForSide}
                formDataOverride={formDataOverride ? formData : undefined}
              />
            </SizableText>
          </XStack>
        )}

        {/* OneKey Fee */}
        {onekeyFee === 0 && !isTwapMode ? (
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.referral_perps_onekey_fee,
              })}
            </SizableText>
            <YStack alignItems="flex-end" gap="$0.5">
              <SizableText size="$bodyMdMedium" color="$green11">
                {intl.formatMessage({ id: ETranslations.perp_0_fee })}
              </SizableText>
              {savedFeeDisplay ? (
                <Badge badgeType="success" badgeSize="sm">
                  {intl.formatMessage(
                    {
                      id: ETranslations.perps_onekey_has_saved_you,
                    },
                    {
                      fee: savedFeeDisplay,
                    },
                  )}
                </Badge>
              ) : null}
            </YStack>
          </XStack>
        ) : null}
      </YStack>

      <YStack
        pt={platformEnv.isNative ? '$2' : 0}
        gap={platformEnv.isNative ? '$3' : '$2'}
      >
        {/* skip order confirm checkbox */}
        {!aggressiveLimitPriceWarning ? (
          <XStack justifyContent="space-between" alignItems="center" gap="$2">
            <Checkbox
              testID="perp-checkbox"
              labelProps={{
                fontSize: '$bodyMdMedium',
                color: '$textSubdued',
              }}
              label={intl.formatMessage({
                id: ETranslations.perp_confirm_not_show,
              })}
              value={perpsCustomSettings.skipOrderConfirm}
              onChange={(checked) => setSkipOrderConfirm(!!checked)}
            />
          </XStack>
        ) : null}

        <TradingGuardWrapper
          bypassEnableTradingGuard={Boolean(enableTradingBeforeConfirm)}
          disabled={isConfirmDisabled}
          buttonSize={dialogButtonSize}
          beforeDeposit={closeBeforeDeposit}
        >
          <Button
            testID="perp-btn"
            variant="primary"
            size={dialogButtonSize}
            disabled={isConfirmDisabled}
            loading={isConfirmLoading}
            onPress={handleConfirm}
            {...buttonStyleProps}
            color={buttonStyleProps.textColor}
          >
            {buttonText}
          </Button>
        </TradingGuardWrapper>
      </YStack>
    </YStack>
  );
}

export function showOrderConfirmDialog({
  sourcePage,
  beforeDeposit,
  overrideSide,
  intl,
  enableTradingBeforeConfirm,
  enableTradingAccountKey,
  formData,
  price,
  expectedCoin,
  expectedAccountAddress,
  expectedTwapTriggerAbove,
  tradingUiMode,
  aggressiveLimitPriceWarning,
  onConfirmSuccess,
  onDismiss,
  addPositionAccountAddress,
}: {
  sourcePage?: IOverlayPageScope;
  beforeDeposit?: () => void;
  overrideSide?: 'long' | 'short';
  intl: IntlShape;
  enableTradingBeforeConfirm?: (
    context: IOrderConfirmEnableTradingBeforeConfirmContext,
  ) => Promise<IEnableTradingWithDepositFallbackResult>;
  enableTradingAccountKey?: string;
  // Independent (chart-popover) order data. When provided, the confirm content
  // displays and submits this instead of the global tradingFormAtom.
  formData?: ITradingFormData;
  price?: string;
  // Coin the override ticket was built for; submit aborts on a live-coin mismatch.
  expectedCoin?: string;
  expectedAccountAddress: string | undefined;
  expectedTwapTriggerAbove?: boolean;
  tradingUiMode?: IPerpsTradingUiMode;
  aggressiveLimitPriceWarning?: IAggressiveLimitPriceWarning;
  // Fired only after a successful override submit (chart popover closes itself).
  onConfirmSuccess?: () => void;
  onDismiss?: () => void;
  addPositionAccountAddress?: string;
}) {
  const { hostKey, ownerKey } = sourcePage ?? {};
  if (!hostKey || !ownerKey) {
    throw new OneKeyLocalError('Order confirmation requires a source page');
  }
  const isDialogClosedRef = { current: false };
  const dialogInstance = Dialog.show({
    onCloseStart: () => {
      isDialogClosedRef.current = true;
    },
    title: intl.formatMessage({
      id: ETranslations.perp_confirm_order,
    }),
    renderContent: (
      <OverlayPageHostScope hostKey={hostKey}>
        <OverlayPageOwnerScope ownerKey={ownerKey}>
          <PerpsAccountSelectorProviderMirror>
            <PerpsProviderMirror>
              <OrderConfirmContent
                isDialogClosedRef={isDialogClosedRef}
                reviewedLeverage={
                  tradingUiMode === 'simple'
                    ? getCurrentSimpleOrderCapacity(
                        expectedCoin,
                        expectedAccountAddress,
                      )?.leverage
                    : undefined
                }
                onClose={() => {
                  void dialogInstance.close();
                }}
                beforeDeposit={beforeDeposit}
                overrideSide={overrideSide}
                enableTradingBeforeConfirm={enableTradingBeforeConfirm}
                enableTradingAccountKey={enableTradingAccountKey}
                formDataOverride={formData}
                priceOverride={price}
                expectedCoin={expectedCoin}
                expectedAccountAddress={expectedAccountAddress}
                expectedTwapTriggerAbove={expectedTwapTriggerAbove}
                tradingUiMode={tradingUiMode}
                aggressiveLimitPriceWarning={aggressiveLimitPriceWarning}
                onConfirmSuccess={onConfirmSuccess}
                addPositionAccountAddress={addPositionAccountAddress}
              />
            </PerpsProviderMirror>
          </PerpsAccountSelectorProviderMirror>
        </OverlayPageOwnerScope>
      </OverlayPageHostScope>
    ),
    contentContainerProps: PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
    showFooter: false,
    onClose: () => {
      onDismiss?.();
      void dialogInstance.close();
    },
  });

  return dialogInstance;
}
