import { useMemo } from 'react';

import { BigNumber } from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { ITradingFormData } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  useActiveTradeInstrumentAtom,
  useTradingFormAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  type IPerpsSimplePendingLeverage,
  perpsSimplePendingLeverageAtom,
  usePerpsSimplePendingLeverageAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { jotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import {
  EJotaiContextStoreNames,
  perpsActiveAssetDataAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAssetAtom,
  usePerpsActiveAssetCtxAtom,
  usePerpsActiveAssetDataAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import {
  estimateLiquidationPrice,
  getValidPerpsPrice,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IHex,
  IPerpsActiveAssetData,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ETriggerOrderType } from '@onekeyhq/shared/types/hyperliquid/types';

import { isPerpsAccountScopedDataReady } from '../utils/accountScopedData';

import { useOrderPrice } from './useOrderPrice';
import { usePerpsAccountScopedPositionsState } from './usePerpsAccountScopedActivePositions';
import { useIsPerpsAccountSelectionResolved } from './usePerpsAccountScopedCacheAddress';
import { usePerpsCrossAvailableAfterMaintenance } from './usePerpsCrossAvailableAfterMaintenance';
import { usePerpsTradingUiMode } from './usePerpsTradingUiMode';

type ILeverageSetting = IPerpsSimplePendingLeverage['target'];
type ISetLeverageRequests = ReturnType<
  typeof usePerpsSimplePendingLeverageAtom
>[1];

export const LEVERAGE_WRITE_TTL_MS = 10_000;
export const LEVERAGE_RECONCILE_INTERVAL_MS = LEVERAGE_WRITE_TTL_MS + 2000;

export function sameLeverage(
  setting: ILeverageSetting,
  other?: ILeverageSetting,
) {
  return setting.value === other?.value && setting.type === other.type;
}

export function hasTradeCapacity(
  capacity: Pick<IPerpsActiveAssetData, 'markPx' | 'maxTradeSzs'> | undefined,
  side: 'long' | 'short',
) {
  const size = new BigNumber(
    capacity?.maxTradeSzs?.[side === 'long' ? 0 : 1] ?? '',
  );
  const mark = new BigNumber(capacity?.markPx ?? 0);
  return size.isFinite() && size.gte(0) && mark.isFinite() && mark.gt(0);
}

function scopedOrderAssetData(
  live: IPerpsActiveAssetData | undefined,
  coin: string | undefined,
  address: string | null | undefined,
) {
  return live &&
    address &&
    live.coin === coin &&
    live.accountAddress.toLowerCase() === address.toLowerCase()
    ? live
    : undefined;
}

export function getLiveOrderAssetData(
  coin: string | undefined,
  address: string | undefined,
) {
  return scopedOrderAssetData(
    jotaiDefaultStore.get(perpsActiveAssetDataAtom.atom()),
    coin,
    address,
  );
}

export function getSimpleLeverageRequests() {
  return jotaiContextStore
    .getStore({ storeName: EJotaiContextStoreNames.perps })
    ?.get(perpsSimplePendingLeverageAtom());
}

export function replaceSimplePendingLeverage(
  setRequests: ISetLeverageRequests,
  scope: string,
  expected: IPerpsSimplePendingLeverage | undefined,
  next?: IPerpsSimplePendingLeverage,
) {
  setRequests((scopes) => {
    if (scopes[scope] !== expected) return scopes;
    if (next) return { ...scopes, [scope]: next };
    const remaining = { ...scopes };
    delete remaining[scope];
    return remaining;
  });
}

export async function reconcileSimpleLeverage(
  {
    scope,
    coin,
    accountAddress,
  }: { scope: string; coin: string; accountAddress: IHex },
  expected: IPerpsSimplePendingLeverage,
  setRequests: ISetLeverageRequests,
) {
  if (expected.expiresAfter !== undefined) {
    const expired = await backgroundApiProxy.serviceHyperliquidExchange
      .isActionDeadlinePassed(
        { expiresAfter: expected.expiresAfter },
        { expectedAccountAddress: accountAddress },
      )
      .catch(() => false);
    if (expired !== true) return false;
  }
  const actual = await backgroundApiProxy.serviceHyperliquid
    .getActiveAssetDataByCoin({ coin, user: accountAddress })
    .catch(() => undefined);
  if (!actual) return false;
  const frameAtAck = getLiveOrderAssetData(coin, accountAddress);
  const confirmed =
    sameLeverage(actual.leverage, frameAtAck?.leverage) &&
    hasTradeCapacity(frameAtAck, 'long') &&
    hasTradeCapacity(frameAtAck, 'short');
  replaceSimplePendingLeverage(
    setRequests,
    scope,
    expected,
    confirmed
      ? undefined
      : { target: actual.leverage, writing: false, frameAtAck },
  );
  return true;
}

export function getCurrentSimpleOrderCapacity(
  coin: string | undefined,
  address: string | undefined,
) {
  const requests = getSimpleLeverageRequests();
  return requests && !requests[`${address?.toLowerCase()}:${coin}`]
    ? getLiveOrderAssetData(coin, address)
    : undefined;
}

export function usePerpsOrderAssetData(
  simple: boolean,
  coin: string | undefined,
  address: string | null,
) {
  const [requests, setRequests] = usePerpsSimplePendingLeverageAtom();
  const scope = `${address?.toLowerCase()}:${coin}`;
  const pending = simple ? requests[scope] : undefined;
  const [frame] = usePerpsActiveAssetDataAtom();
  const liveData = scopedOrderAssetData(frame, coin, address);
  return {
    liveData,
    capacity: pending ? undefined : liveData,
    pending,
    scope,
    setRequests,
  };
}

export function useLiquidationPrice({
  side,
  size,
  formDataOverride,
}: {
  side: 'long' | 'short';
  // Size the order would be submitted with for this side.
  size: BigNumber;
  // Snapshot ticket (chart popover) that carries its own price.
  formDataOverride?: ITradingFormData;
}): BigNumber | null {
  const [atomFormData] = useTradingFormAtom();
  const formData = formDataOverride ?? atomFormData;
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [activeAccount] = usePerpsActiveAccountAtom();
  const isAccountSelectionResolved = useIsPerpsAccountSelectionResolved();
  const [activeAsset] = usePerpsActiveAssetAtom();
  const [activeAssetCtx] = usePerpsActiveAssetCtxAtom();
  const simple = usePerpsTradingUiMode() === 'simple';
  const { capacity: activeAssetData } = usePerpsOrderAssetData(
    simple,
    activeAsset.coin,
    activeAccount.accountAddress,
  );
  const mark = activeAssetCtx?.ctx?.markPrice;
  const markPriceValue = simple
    ? (getValidPerpsPrice(
        activeAssetCtx?.coin === activeAsset.coin ? mark : undefined,
      ) ?? activeAssetData?.markPx)
    : mark;
  const { activePositions: perpsPositions, accountAddress: positionsOwner } =
    usePerpsAccountScopedPositionsState();
  const positionsReady = isPerpsAccountScopedDataReady({
    activeAccountAddress: activeAccount.accountAddress,
    dataAccountAddress: positionsOwner,
  });
  const { coin, margin } = activeAsset;
  const crossAvailableAfterMaintenance =
    usePerpsCrossAvailableAfterMaintenance(coin);
  const { price: formOrderPrice } = useOrderPrice(side);
  const overridePrice = formDataOverride?.price;
  const orderPrice = useMemo(
    () =>
      formDataOverride ? new BigNumber(overridePrice || 0) : formOrderPrice,
    [formDataOverride, formOrderPrice, overridePrice],
  );

  const currentCoinPosition = useMemo(
    () => perpsPositions.find((pos) => pos.position.coin === coin)?.position,
    [perpsPositions, coin],
  );

  return useMemo(() => {
    if (
      !isAccountSelectionResolved ||
      !positionsReady ||
      activeTradeInstrument.mode === 'spot' ||
      formData.orderMode === 'scale' ||
      formData.orderMode === 'twap'
    ) {
      return null;
    }
    const leverageType = activeAssetData?.leverage?.type;
    if (
      !activeAssetData ||
      (leverageType !== 'cross' && leverageType !== 'isolated')
    ) {
      return null;
    }
    const leverage =
      activeAssetData.leverage.value || activeAsset?.universe?.maxLeverage;
    const markPrice = new BigNumber(markPriceValue ?? 0);
    if (!leverage || !markPrice.isFinite() || markPrice.lte(0)) {
      return null;
    }

    let priceMode: 'market' | 'limit' =
      formData.type === 'market' ? 'market' : 'limit';
    let referencePrice = orderPrice;

    if (formData.orderMode === 'trigger') {
      // Match Hyperliquid's ordinary market/limit preview; the trigger price
      // controls activation only and does not enter the liquidation estimate.
      const isLimit =
        formData.triggerOrderType === ETriggerOrderType.TRIGGER_LIMIT;
      priceMode = isLimit ? 'limit' : 'market';
      if (isLimit) {
        referencePrice = new BigNumber(formData.executionPrice?.trim() || 0);
      }
    }

    if (!size.isFinite() || size.lte(0)) {
      return null;
    }

    const positionLeverage = currentCoinPosition?.leverage;
    const liquidationPrice = estimateLiquidationPrice({
      side,
      orderSize: size,
      priceMode,
      orderPrice: referencePrice,
      markPrice,
      reduceOnly:
        formData.orderMode === 'trigger'
          ? Boolean(formData.triggerReduceOnly)
          : formData.orderMode === 'standard' && Boolean(formData.reduceOnly),
      marginMode: leverageType,
      leverage,
      marginTiers: margin?.marginTiers,
      maxLeverage: activeAsset?.universe?.maxLeverage || 1,
      existingPositionSize: new BigNumber(currentCoinPosition?.szi ?? 0),
      isolatedRawUsd:
        positionLeverage?.type === 'isolated'
          ? new BigNumber(positionLeverage.rawUsd)
          : undefined,
      crossAvailableAfterMaintenance,
    });
    return liquidationPrice?.gt(0) ? liquidationPrice : null;
  }, [
    activeAsset?.universe?.maxLeverage,
    markPriceValue,
    activeAssetData,
    activeTradeInstrument.mode,
    crossAvailableAfterMaintenance,
    currentCoinPosition,
    formData.executionPrice,
    formData.orderMode,
    formData.reduceOnly,
    formData.triggerOrderType,
    formData.triggerReduceOnly,
    formData.type,
    isAccountSelectionResolved,
    positionsReady,
    margin?.marginTiers,
    orderPrice,
    side,
    size,
  ]);
}
