import { useMemo } from 'react';

import { BigNumber } from 'bignumber.js';

import type { ITradingFormData } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import type { IPerpsActiveAssetCtxMidPriceSource } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getScaleOrderReferencePrice } from '@onekeyhq/shared/src/utils/hyperliquidScaleOrderUtils';
import {
  formatPriceToSignificantDigits,
  formatSpotPriceToValid,
  getTriggerEffectivePrice,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid';

import { useOrderPrice } from '../../../hooks/useOrderPrice';
import { useTradingPrice } from '../../../hooks/useTradingPrice';
import { useTwapReferencePrice } from '../../../hooks/useTwapReferencePrice';
import { resolveStandardReferencePriceBN } from '../../../utils/tradingReferencePrice';

export type ITradingFormReferencePriceFormData = Pick<
  ITradingFormData,
  | 'side'
  | 'type'
  | 'price'
  | 'bboPriceMode'
  | 'orderMode'
  | 'triggerOrderType'
  | 'triggerPrice'
  | 'executionPrice'
  | 'scaleLowerPrice'
  | 'scaleUpperPrice'
  | 'sizeInputMode'
  | 'size'
  | 'sizePercent'
>;

export function hasTradingFormOrderSizeInput(
  formData: Pick<ITradingFormData, 'sizeInputMode' | 'size' | 'sizePercent'>,
) {
  if (formData.sizeInputMode === EPerpsSizeInputMode.SLIDER) {
    return (formData.sizePercent ?? 0) > 0;
  }
  return Boolean(formData.size?.trim());
}

// An empty standard perp order only shows prices, so it follows the
// throttled display price; anything that sizes or prices an order is live.
export function shouldUseLiveTradingFormPrice({
  formData,
  isSpot,
}: {
  formData: ITradingFormReferencePriceFormData;
  isSpot: boolean;
}) {
  return Boolean(
    isSpot ||
    formData.bboPriceMode ||
    formData.orderMode !== 'standard' ||
    hasTradingFormOrderSizeInput(formData),
  );
}

/**
 * Prices the trading form derives from the market: mid, order price, TWAP
 * prices and the reference price used to size and bound an order.
 *
 * Every mid price tick re-renders the caller, so the form itself only calls
 * this with `enabled` where it shows a price-derived amount (spot, TWAP); the
 * inputs that need the reference price call it in their own leaf components.
 */
export function useTradingFormReferencePrice({
  formData,
  isSpot,
  sizeSzDecimals,
  enabled = true,
}: {
  formData: ITradingFormReferencePriceFormData;
  isSpot: boolean;
  sizeSzDecimals: number;
  enabled?: boolean;
}) {
  const isTwapMode = formData.orderMode === 'twap';
  let priceSource: IPerpsActiveAssetCtxMidPriceSource = 'disabled';
  if (enabled) {
    priceSource = shouldUseLiveTradingFormPrice({ formData, isSpot })
      ? 'live'
      : 'display';
  }
  const { midPrice, midPriceBN } = useTradingPrice({
    source: priceSource,
    allowSpotMarkPriceFallback: !isTwapMode,
  });
  const { sizePriceBN: twapReferencePriceBN, markPriceBN: twapMarkPriceBN } =
    useTwapReferencePrice({
      midPriceBN,
      enabled: enabled && isTwapMode,
    });
  // Without a side the order price never follows the BBO, so a disabled
  // caller does not subscribe to it either.
  const { price: orderPriceBN } = useOrderPrice(
    enabled ? formData.side : undefined,
    { priceSource },
  );

  const referencePriceString = useMemo(() => {
    let price = new BigNumber(0);
    if (formData.orderMode === 'twap') {
      price = twapReferencePriceBN;
    } else if (formData.orderMode === 'trigger' && formData.triggerOrderType) {
      price = getTriggerEffectivePrice({
        triggerOrderType: formData.triggerOrderType,
        triggerPrice: formData.triggerPrice,
        executionPrice: formData.executionPrice,
        midPrice:
          midPriceBN.isFinite() && midPriceBN.gt(0)
            ? midPriceBN.toFixed()
            : undefined,
      });
    } else if (formData.orderMode === 'scale') {
      price = getScaleOrderReferencePrice({
        lowerPrice: formData.scaleLowerPrice,
        upperPrice: formData.scaleUpperPrice,
      });
    } else {
      price = resolveStandardReferencePriceBN({
        type: formData.type,
        bboPriceMode: formData.bboPriceMode,
        orderPriceBN,
        formPrice: formData.price,
        midPriceBN,
      });
    }
    return isSpot
      ? formatSpotPriceToValid(price.toFixed(), sizeSzDecimals)
      : formatPriceToSignificantDigits(price, sizeSzDecimals);
  }, [
    formData.type,
    formData.price,
    formData.bboPriceMode,
    formData.orderMode,
    formData.triggerOrderType,
    formData.triggerPrice,
    formData.executionPrice,
    formData.scaleLowerPrice,
    formData.scaleUpperPrice,
    twapReferencePriceBN,
    isSpot,
    midPriceBN,
    orderPriceBN,
    sizeSzDecimals,
  ]);

  return {
    priceSource,
    midPrice,
    midPriceBN,
    orderPriceBN,
    twapReferencePriceBN,
    twapMarkPriceBN,
    referencePriceString,
  };
}
