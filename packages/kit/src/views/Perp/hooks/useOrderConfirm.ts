import { useCallback } from 'react';

import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import {
  useActiveTradeInstrumentAtom,
  useHyperliquidActions,
  usePerpsActivePositionAtom,
  useTradingFormAtom,
  useTradingLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  type IPerpsOrderSigner,
  usePerpsActiveAccountAtom,
  usePerpsTradingPreferencesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  SCALE_ORDER_MAX_COUNT,
  SCALE_ORDER_MIN_COUNT,
  buildScaleOrderLegs,
  getReduceOnlyOrderGuardError,
  getReduceOnlyPositionSnapshotError,
  getScaleOrderReferencePrice,
  getScaleOrderSizeSkew,
  normalizeScaleOrderCount,
  validateScaleOrderLegs,
} from '@onekeyhq/shared/src/utils/hyperliquidScaleOrderUtils';
import {
  TWAP_MAX_DURATION_MINUTES,
  TWAP_MIN_DURATION_MINUTES,
  TWAP_MIN_ORDER_NOTIONAL,
  formatTwapMinimumOrderNotional,
  formatTwapPriceForOrder,
  getTwapStopPriceErrorKey,
  getTwapTriggerAbove,
  isTwapStopPriceValid,
  isTwapTotalNotionalValid,
  isValidTwapDuration,
} from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import {
  formatPriceToSignificantDigits,
  formatSpotPriceToValid,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import { ETriggerOrderType } from '@onekeyhq/shared/types/hyperliquid/types';

import { getPerpsMinimumOrderSuggestion } from '../components/TradingPanel/inputs/sizeInputConversion';
import {
  type IPerpsMarketDataFreshness,
  getPerpsMarketDataBlockedMessageIds,
  isPerpsOrderFormDataOfInstrument,
  shouldBlockPerpsTradingForMarketData,
} from '../utils/perpsMarketDataFreshness';
import { resolveTpSlTriggerPx } from '../utils/resolveTpSlTriggerPx';
import { getScaleOrderValidationErrorMessage } from '../utils/scaleOrderValidation';

import { useActiveTradeDisplay } from './useActiveTradeDisplay';
import { useOrderPrice } from './useOrderPrice';
import { usePerpsOrderFormMarketDataFreshness } from './usePerpsMarketDataFreshness';
import { useTradingCalculationsForSide } from './useTradingCalculationsForSide';
import { useTradingPrice } from './useTradingPrice';
import { useTwapReferencePrice } from './useTwapReferencePrice';

interface IUseOrderConfirmOptions {
  expectedAccountAddress?: string;
  expectedSigner?: IPerpsOrderSigner;
  expectedTwapTriggerAbove?: boolean;
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
}

export interface IUseOrderConfirmReturn {
  isSubmitting: boolean;
  handleConfirm: (
    overrideSide?: 'long' | 'short',
    reviewedSize?: string,
  ) => Promise<void>;
}

function useOrderConfirmWithMarketDataFreshness({
  marketDataFreshness,
  ...options
}: IUseOrderConfirmOptions & {
  marketDataFreshness: IPerpsMarketDataFreshness;
}): IUseOrderConfirmReturn {
  const intl = useIntl();
  const [formData] = useTradingFormAtom();
  const [tradingPreferences] = usePerpsTradingPreferencesAtom();
  const { baseName } = useActiveTradeDisplay();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [currentUser] = usePerpsActiveAccountAtom();
  const [activePositionsValue] = usePerpsActivePositionAtom();
  const hyperliquidActions = useHyperliquidActions();
  const [isSubmitting] = useTradingLoadingAtom();
  const { midPrice, midPriceBN } = useTradingPrice({
    allowSpotMarkPriceFallback: formData.orderMode !== 'twap',
  });
  const { sizePriceBN: twapReferencePriceBN, markPriceBN: twapMarkPriceBN } =
    useTwapReferencePrice({
      midPriceBN,
      enabled: formData.orderMode === 'twap',
    });
  const shouldBlockForMarketData =
    shouldBlockPerpsTradingForMarketData(marketDataFreshness);

  const longOrderPrice = useOrderPrice('long');
  const shortOrderPrice = useOrderPrice('short');
  const longCalculations = useTradingCalculationsForSide('long');
  const shortCalculations = useTradingCalculationsForSide('short');

  const handleConfirm = useCallback(
    async (overrideSide?: 'long' | 'short', reviewedSize?: string) => {
      const expectedSigner =
        options.expectedSigner ?? hyperliquidActions.current.getOrderSigner();
      const expectedAccountAddress =
        options.expectedAccountAddress ??
        currentUser?.accountAddress ??
        undefined;
      if (shouldBlockForMarketData) {
        const blocked =
          getPerpsMarketDataBlockedMessageIds(marketDataFreshness);
        Toast.error({
          title: intl.formatMessage({ id: blocked.title }),
          message: blocked.message
            ? intl.formatMessage({ id: blocked.message })
            : undefined,
        });
        return;
      }

      // The order takes the page's asset with the price and sizes of the
      // market the background holds. Another page can have moved that market
      // on, e.g. an extension tab, so all of them must be this token's now.
      if (
        activeTradeInstrument &&
        !(await isPerpsOrderFormDataOfInstrument(activeTradeInstrument))
      ) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.target_market_data_changed__msg,
          }),
        });
        return;
      }

      if (activeTradeInstrument?.assetId === undefined) {
        Toast.error({
          title: 'Order Failed',
          message: 'Token information not available',
        });
        return;
      }

      const side = overrideSide ?? formData.side;
      // When confirmation is skipped, use the size from the button press.
      const calculated =
        side === 'long'
          ? longCalculations.computedSizeForSide
          : shortCalculations.computedSizeForSide;
      const orderSize =
        reviewedSize === undefined ? calculated : new BigNumber(reviewedSize);
      const formDataSnapshot = {
        ...formData,
        side,
        reviewedSize: orderSize.toFixed(),
      };

      if (
        activeTradeInstrument.mode === 'spot' &&
        formDataSnapshot.orderMode === 'trigger'
      ) {
        Toast.error({
          title: 'Order Failed',
          message: 'Trigger orders are not supported in spot mode',
        });
        return;
      }

      // Trigger mode: validate, snapshot, and submit (no TP/SL, no standard price validation)
      if (formDataSnapshot.orderMode === 'trigger') {
        const triggerOrderType =
          formDataSnapshot.triggerOrderType ?? ETriggerOrderType.TRIGGER_MARKET;
        const tp = formDataSnapshot.triggerPrice?.trim();
        if (!tp || new BigNumber(tp).lte(0)) {
          Toast.error({
            title: 'Order Failed',
            message: 'Trigger price is required',
          });
          return;
        }
        const isLimitTrigger =
          triggerOrderType === ETriggerOrderType.TRIGGER_LIMIT;
        if (isLimitTrigger) {
          const ep = formDataSnapshot.executionPrice?.trim();
          if (!ep || new BigNumber(ep).lte(0)) {
            Toast.error({
              title: 'Order Failed',
              message: 'Execution price is required',
            });
            return;
          }
        }
        if (!midPriceBN.isFinite() || midPriceBN.lte(0)) {
          Toast.error({
            title: 'Order Failed',
            message: 'Market price unavailable, please try again',
          });
          return;
        }
        if (new BigNumber(tp).eq(midPriceBN)) {
          Toast.error({
            title: 'Order Failed',
            message: 'Trigger price must differ from current price',
          });
          return;
        }
        hyperliquidActions.current.resetTradingForm();
        try {
          await hyperliquidActions.current.submitOrder({
            assetId: activeTradeInstrument.assetId,
            expectedAccountAddress,
            expectedSigner,
            formData: formDataSnapshot,
            price: midPriceBN.toFixed(),
          });
          options?.onSuccess?.();
        } catch (error) {
          options?.onError?.(error);
        }
        return;
      }

      if (formDataSnapshot.orderMode === 'scale') {
        const referencePrice = getScaleOrderReferencePrice({
          lowerPrice: formDataSnapshot.scaleLowerPrice,
          upperPrice: formDataSnapshot.scaleUpperPrice,
        });
        if (!referencePrice.isFinite() || referencePrice.lte(0)) {
          Toast.error({
            title: 'Order Failed',
            message: intl.formatMessage({
              id: ETranslations.perp_scale_price_range_required__msg,
            }),
          });
          return;
        }
        if (
          new BigNumber(formDataSnapshot.scaleLowerPrice ?? 0).eq(
            formDataSnapshot.scaleUpperPrice ?? 0,
          )
        ) {
          Toast.error({
            title: 'Order Failed',
            message: intl.formatMessage({
              id: ETranslations.perp_scale_price_range_same__msg,
            }),
          });
          return;
        }
        const orderCount = normalizeScaleOrderCount(
          formDataSnapshot.scaleOrderCount ?? 0,
        );
        if (
          orderCount < SCALE_ORDER_MIN_COUNT ||
          orderCount > SCALE_ORDER_MAX_COUNT
        ) {
          Toast.error({
            title: 'Order Failed',
            message: intl.formatMessage(
              {
                id: ETranslations.perp_scale_order_count_range__msg,
              },
              {
                min: SCALE_ORDER_MIN_COUNT,
                max: SCALE_ORDER_MAX_COUNT,
              },
            ),
          });
          return;
        }
        if (!orderSize.isFinite() || orderSize.lte(0)) {
          Toast.error({
            title: 'Order Failed',
            message: 'Order size is required',
          });
          return;
        }
        const isSpotOrder = activeTradeInstrument.mode === 'spot';
        const szDecimals = isSpotOrder
          ? (activeTradeInstrument.universe?.baseSzDecimals ?? 2)
          : (activeTradeInstrument.universe?.szDecimals ?? 2);
        const scaleLegs = buildScaleOrderLegs({
          totalSize: orderSize.toFixed(),
          lowerPrice: formDataSnapshot.scaleLowerPrice ?? '',
          upperPrice: formDataSnapshot.scaleUpperPrice ?? '',
          orderCount,
          szDecimals,
          side,
          sizeSkew: getScaleOrderSizeSkew(
            formDataSnapshot.scaleSizeDistribution,
          ),
          assetType: isSpotOrder ? 'spot' : 'perp',
        });
        const scaleValidation = validateScaleOrderLegs({ legs: scaleLegs });
        if (!scaleValidation.isValid) {
          Toast.error({
            title: 'Order Failed',
            message: getScaleOrderValidationErrorMessage({
              intl,
              validation: scaleValidation,
              fallback: 'Invalid scale order',
            }),
          });
          return;
        }
        if (!isSpotOrder && formDataSnapshot.scaleReduceOnly) {
          const snapshotError = getReduceOnlyPositionSnapshotError({
            reduceOnly: formDataSnapshot.scaleReduceOnly,
            accountAddress: currentUser?.accountAddress,
            positionsAccountAddress: activePositionsValue.accountAddress,
          });
          if (snapshotError) {
            Toast.error({
              title: 'Order Failed',
              message: snapshotError,
            });
            return;
          }
          const position = activePositionsValue.activePositions.find(
            (pos) => pos.position.coin === activeTradeInstrument.coin,
          )?.position;
          const reduceOnlyError = getReduceOnlyOrderGuardError({
            reduceOnly: formDataSnapshot.scaleReduceOnly,
            side,
            size: orderSize,
            positionSize: position?.szi,
            missingPositionMessage: intl.formatMessage({
              id: ETranslations.perp_scale_reduce_only_opposite_position_required__msg,
            }),
            exceedsPositionMessage: intl.formatMessage({
              id: ETranslations.perp_scale_reduce_only_size_exceeds_position__msg,
            }),
          });
          if (reduceOnlyError) {
            Toast.error({
              title: 'Order Failed',
              message: reduceOnlyError,
            });
            return;
          }
        }

        const effectiveFormData = {
          ...formDataSnapshot,
          type: 'limit' as const,
          price: referencePrice.toFixed(),
          bboPriceMode: null,
          hasTpsl: false,
          scaleReduceOnly: isSpotOrder
            ? false
            : formDataSnapshot.scaleReduceOnly,
        };

        hyperliquidActions.current.resetTradingForm();
        try {
          await hyperliquidActions.current.submitOrder({
            assetId: activeTradeInstrument.assetId,
            expectedAccountAddress,
            expectedSigner,
            formData: effectiveFormData,
            price: referencePrice.toFixed(),
          });
          options?.onSuccess?.();
        } catch (error) {
          options?.onError?.(error);
        }
        return;
      }

      if (formDataSnapshot.orderMode === 'twap') {
        const duration = Number(formDataSnapshot.twapDurationMinutes ?? 0);
        if (!isValidTwapDuration(duration)) {
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_failed }),
            message: intl.formatMessage(
              { id: ETranslations.perp_twap_duration_range__msg },
              {
                min: TWAP_MIN_DURATION_MINUTES,
                max: TWAP_MAX_DURATION_MINUTES,
              },
            ),
          });
          return;
        }
        const isSpotOrder = activeTradeInstrument.mode === 'spot';
        const szDecimals = isSpotOrder
          ? (activeTradeInstrument.universe?.baseSzDecimals ?? 2)
          : (activeTradeInstrument.universe?.szDecimals ?? 2);
        const rawTriggerPrice = formDataSnapshot.twapTriggerPrice?.trim();
        const rawStopPrice = formDataSnapshot.twapStopPrice?.trim();
        if (
          !twapReferencePriceBN.isFinite() ||
          twapReferencePriceBN.lte(0) ||
          ((rawTriggerPrice || rawStopPrice) &&
            (!twapMarkPriceBN.isFinite() || twapMarkPriceBN.lte(0)))
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.provider_unavailable,
            }),
            message: intl.formatMessage({
              id: ETranslations.global_an_error_occurred_desc,
            }),
          });
          return;
        }
        const triggerPrice = formatTwapPriceForOrder({
          price: rawTriggerPrice,
          szDecimals,
          assetType: isSpotOrder ? 'spot' : 'perp',
        });
        const triggerAbove = rawTriggerPrice
          ? getTwapTriggerAbove({
              triggerPrice: triggerPrice ?? '',
              markPrice: twapMarkPriceBN,
            })
          : undefined;
        if (rawTriggerPrice && typeof triggerAbove !== 'boolean') {
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_failed }),
            message:
              triggerPrice && new BigNumber(triggerPrice).eq(twapMarkPriceBN)
                ? intl.formatMessage({
                    id: ETranslations.perps_trigger_price_equal_current,
                  })
                : intl.formatMessage({
                    id: ETranslations.perps_input_trigger_price,
                  }),
          });
          return;
        }
        // A mark crossing while the dialog is open must not reverse the trigger.
        if (
          options.expectedTwapTriggerAbove !== undefined &&
          triggerAbove !== options.expectedTwapTriggerAbove
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.target_market_data_changed__msg,
            }),
          });
          return;
        }
        const stopPrice = formatTwapPriceForOrder({
          price: rawStopPrice,
          szDecimals,
          assetType: isSpotOrder ? 'spot' : 'perp',
        });
        if (rawStopPrice) {
          if (
            !stopPrice ||
            !isTwapStopPriceValid({
              isBuy: side === 'long',
              stopPrice,
              referencePrice: twapMarkPriceBN,
              triggerPrice,
            })
          ) {
            Toast.error({
              title: intl.formatMessage({ id: ETranslations.global_failed }),
              message: intl.formatMessage({
                id: getTwapStopPriceErrorKey({
                  isBuy: side === 'long',
                  triggerPrice,
                }),
              }),
            });
            return;
          }
        }
        if (
          !isTwapTotalNotionalValid({
            size: orderSize,
            price: twapReferencePriceBN,
            szDecimals,
          })
        ) {
          const rawInputMode = tradingPreferences.sizeInputUnit ?? 'usd';
          const minimumOrderSuggestion = getPerpsMinimumOrderSuggestion({
            price: twapReferencePriceBN,
            szDecimals,
            minimumNotional: TWAP_MIN_ORDER_NOTIONAL,
            inputMode:
              isSpotOrder && rawInputMode === 'margin' ? 'usd' : rawInputMode,
            leverage: isSpotOrder ? 1 : (formDataSnapshot.leverage ?? 1),
            symbol: baseName,
          });
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_failed }),
            message: minimumOrderSuggestion
              ? intl.formatMessage(
                  { id: ETranslations.perp_size_least },
                  { amount: minimumOrderSuggestion.label },
                )
              : intl.formatMessage(
                  { id: ETranslations.perp_twap_min_order_notional__msg },
                  {
                    amount: formatTwapMinimumOrderNotional({
                      price: twapReferencePriceBN,
                      szDecimals,
                    }),
                  },
                ),
          });
          return;
        }
        if (!isSpotOrder && formDataSnapshot.twapReduceOnly) {
          const snapshotError = getReduceOnlyPositionSnapshotError({
            reduceOnly: formDataSnapshot.twapReduceOnly,
            accountAddress: currentUser?.accountAddress,
            positionsAccountAddress: activePositionsValue.accountAddress,
          });
          if (snapshotError) {
            Toast.error({
              title: intl.formatMessage({ id: ETranslations.global_failed }),
              message: snapshotError,
            });
            return;
          }
          const position = activePositionsValue.activePositions.find(
            (pos) => pos.position.coin === activeTradeInstrument.coin,
          )?.position;
          const reduceOnlyError = getReduceOnlyOrderGuardError({
            reduceOnly: formDataSnapshot.twapReduceOnly,
            side,
            size: orderSize,
            positionSize: position?.szi,
            missingPositionMessage: intl.formatMessage({
              id: ETranslations.perp_twap_reduce_only_opposite_position_required__msg,
            }),
            exceedsPositionMessage: intl.formatMessage({
              id: ETranslations.perp_twap_reduce_only_size_exceeds_position__msg,
            }),
          });
          if (reduceOnlyError) {
            Toast.error({
              title: intl.formatMessage({ id: ETranslations.global_failed }),
              message: reduceOnlyError,
            });
            return;
          }
        }

        const effectiveFormData = {
          ...formDataSnapshot,
          type: 'market' as const,
          price: '',
          bboPriceMode: null,
          hasTpsl: false,
          twapTriggerPrice: triggerPrice ?? '',
          twapStopPrice: stopPrice ?? '',
          twapReduceOnly: isSpotOrder ? false : formDataSnapshot.twapReduceOnly,
        };

        hyperliquidActions.current.resetTradingForm();
        try {
          await hyperliquidActions.current.submitOrder({
            assetId: activeTradeInstrument.assetId,
            expectedAccountAddress,
            expectedSigner,
            formData: effectiveFormData,
            price: twapReferencePriceBN.toFixed(),
            twapTriggerAbove: triggerAbove,
          });
          options?.onSuccess?.();
        } catch (error) {
          options?.onError?.(error);
        }
        return;
      }

      const orderPrice = side === 'long' ? longOrderPrice : shortOrderPrice;

      if (orderPrice.error) {
        Toast.error({
          title: 'Order Failed',
          message: 'Price data is not available. Please try again.',
        });
        return;
      }

      // Use the price from useOrderPrice
      let effectivePrice: string;
      if (formDataSnapshot.type === 'market') {
        if (!midPrice) {
          Toast.error({
            title: 'Order Failed',
            message: 'Market price is not available. Please try again.',
          });
          return;
        }
        effectivePrice = midPrice;
      } else if (activeTradeInstrument.mode === 'spot') {
        const szDec = activeTradeInstrument.universe?.baseSzDecimals ?? 0;
        effectivePrice = formatSpotPriceToValid(
          orderPrice.price.toFixed(),
          szDec,
        );
      } else {
        effectivePrice = formatPriceToSignificantDigits(orderPrice.price);
      }

      hyperliquidActions.current.resetTradingForm();

      let effectiveFormData = {
        ...formDataSnapshot,
        // Manual submission reads size. Keep the quantity reviewed for this side.
        size:
          formDataSnapshot.bboUsdAmount === undefined
            ? formDataSnapshot.size
            : formDataSnapshot.reviewedSize,
        price: effectivePrice,
      };

      const {
        tpValue,
        slValue,
        tpType,
        slType,
        leverage = 1,
      } = formDataSnapshot;
      const { tpTriggerPx, slTriggerPx } = resolveTpSlTriggerPx({
        hasTpsl: formDataSnapshot.hasTpsl,
        tpType,
        tpValue,
        slType,
        slValue,
        referencePrice:
          effectiveFormData.type === 'market'
            ? midPriceBN
            : new BigNumber(effectiveFormData.price || '0'),
        side,
        leverage,
        szDecimals:
          activeTradeInstrument.mode === 'spot'
            ? undefined
            : activeTradeInstrument.universe?.szDecimals,
      });
      if (tpTriggerPx !== undefined || slTriggerPx !== undefined) {
        effectiveFormData = {
          ...effectiveFormData,
          tpTriggerPx: tpTriggerPx ?? '',
          slTriggerPx: slTriggerPx ?? '',
        };
      }

      try {
        await hyperliquidActions.current.submitOrder({
          assetId: activeTradeInstrument.assetId,
          expectedAccountAddress,
          expectedSigner,
          formData: effectiveFormData,
          price:
            effectiveFormData.type === 'market'
              ? midPrice || '0'
              : effectivePrice || '0',
        });

        options?.onSuccess?.();
      } catch (error) {
        options?.onError?.(error);
      }
    },
    [
      midPrice,
      midPriceBN,
      activeTradeInstrument,
      activePositionsValue,
      currentUser?.accountAddress,
      formData,
      tradingPreferences.sizeInputUnit,
      baseName,
      hyperliquidActions,
      options,
      longCalculations.computedSizeForSide,
      longOrderPrice,
      shortCalculations.computedSizeForSide,
      shortOrderPrice,
      intl,
      marketDataFreshness,
      shouldBlockForMarketData,
      twapReferencePriceBN,
      twapMarkPriceBN,
    ],
  );

  return {
    isSubmitting,
    handleConfirm,
  };
}

export function useOrderConfirm(
  options?: IUseOrderConfirmOptions,
): IUseOrderConfirmReturn {
  const marketDataFreshness = usePerpsOrderFormMarketDataFreshness();
  return useOrderConfirmWithMarketDataFreshness({
    ...options,
    marketDataFreshness,
  });
}

export { useOrderConfirmWithMarketDataFreshness };
