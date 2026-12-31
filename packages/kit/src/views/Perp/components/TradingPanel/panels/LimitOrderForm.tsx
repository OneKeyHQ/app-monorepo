import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  OverlayPageHostScope,
  OverlayPageOwnerScope,
} from '@onekeyfe/react-native-native-overlay';
import { BigNumber } from 'bignumber.js';
import { type IntlShape, useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  DashText,
  Dialog,
  SizableText,
  Skeleton,
  Toast,
  XStack,
  YStack,
  resetToRoute,
  useMedia,
} from '@onekeyhq/components';
import type { IButtonProps, IInputRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorCreateAddressButton } from '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useSelectedAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  type IBBOPriceMode,
  type ITradingFormData,
  useActiveTradeInstrumentAtom,
  useBboForOrderPrice,
  useHyperliquidActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { getPerpsMarketDataLocalReceivedAt } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/l2BookUtils';
import { shouldRedirectOnboardingToTravelMode } from '@onekeyhq/kit/src/utils/onboardingEntryGate';
import {
  perpsActiveAccountStatusAtom,
  usePerpsAccountDisplayReadyAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountEnableTradingModeAtom,
  usePerpsActiveAccountStatusAtom,
  usePerpsActiveAssetAtom,
  usePerpsActiveAssetCtxAtom,
  usePerpsActiveAssetCtxReadyAtom,
  usePerpsActiveAssetDataAtom,
  usePerpsCommonConfigPersistAtom,
  usePerpsCustomSettingsAtom,
  usePerpsTradingPreferencesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  useSpotActiveAssetAtom,
  useSpotActiveAssetCtxReadyAtom,
  useSpotBalancesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/spot';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors/errors/localError';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  estimateLiquidationPrice,
  formatPriceToSignificantDigits,
  formatSpotPriceToValid,
  getSpotTokenDisplayName,
  parseDexCoin,
  resolveTradingSizeBN,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ITIF } from '@onekeyhq/shared/types/hyperliquid/sdk';
import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid/types';

import { useGetAggressiveLimitPriceWarning } from '../../../hooks/useAggressiveLimitPriceWarning';
import {
  type IRequestEnableTradingWithDepositFallbackOptions,
  useConfirmHyperliquidTerms,
  useFirstDepositAction,
  useRequestEnableTradingWithDepositFallback,
} from '../../../hooks/useEnableTradingWithDepositFallback';
import { calculateOrderPrice } from '../../../hooks/useOrderPrice';
import { usePerpsAccountScopedActivePositions } from '../../../hooks/usePerpsAccountScopedActivePositions';
import { useIsPerpsAccountSelectionResolved } from '../../../hooks/usePerpsAccountScopedCacheAddress';
import { usePerpsCrossAvailableAfterMaintenance } from '../../../hooks/usePerpsCrossAvailableAfterMaintenance';
import { usePerpsOrderFormMarketDataFreshness } from '../../../hooks/usePerpsMarketDataFreshness';
import {
  usePreloadPerpsUnifoldDepositModals,
  useShowDepositWithdrawModal,
} from '../../../hooks/useShowDepositWithdrawModal';
import { useTradingPrice } from '../../../hooks/useTradingPrice';
import { PerpsAccountSelectorProviderMirror } from '../../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../../PerpsProviderMirror';
import { getPerpsAccountKey } from '../../../utils/accountScopedData';
import { shouldShowOrderConfirm } from '../../../utils/aggressiveLimitPrice';
import {
  getEnableTradingDialogConfirmDecision,
  shouldShowPerpsFirstDepositPrompt,
} from '../../../utils/enableTradingDialogConfirm';
import { getPerpsBboInteractiveRefreshDelayMs } from '../../../utils/l2BookFreshness';
import { isBelowMinimumOrderValue } from '../../../utils/minimumOrderGuard';
import {
  getPerpsMarketDataBlockedMessageIds,
  isPerpsOrderFormDataOfInstrument,
  shouldBlockPerpsTradingForMarketData,
} from '../../../utils/perpsMarketDataFreshness';
import { shouldDisablePerpsOrderPanelTradingButtonForAccountLoading } from '../../../utils/perpsOrderPanelEnableTrading';
import { resolveTpSlTriggerPx } from '../../../utils/resolveTpSlTriggerPx';
import {
  getTradingButtonStyleValues,
  getTradingSideTextColor,
} from '../../../utils/styleUtils';
import { buildDefaultTpSlPercent } from '../../../utils/tpslSeed';
import { PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS } from '../../PerpDialogLayout';
import { PerpKeyboardAwareDialogContent } from '../../PerpKeyboardAwareDialogContent';
import { PerpsSlider } from '../../PerpsSlider';
import { PerpsAccountNumberValue } from '../components/PerpsAccountNumberValue';
import { PerpsFirstDepositPromptCard } from '../components/PerpsFirstDepositPromptCard';
import { PriceInput } from '../inputs/PriceInput';
import {
  type ISizeInputDisplayValueChangePayload,
  type ISizeInputMinimumOrderAction,
  SizeInput,
  getMinimumOrderToastActionProps,
} from '../inputs/SizeInput';
import { convertPerpsSizeDisplayValueToToken } from '../inputs/sizeInputConversion';
import { TpSlFormInput } from '../inputs/TpSlFormInput';
import { showEnableTradingStepsDialog } from '../modals/EnableTradingStepsDialog';
import { showOrderConfirmDialog } from '../modals/OrderConfirmModal';
import { BBOSelector } from '../selectors/BBOSelector';
import { TimeInForceSelector } from '../selectors/TimeInForceSelector';

import {
  ORDER_TYPE_HELP_CENTER_URL,
  OrderTypeInfoButton,
} from './PerpTradingForm';

import type { IOverlayPageScope } from '@onekeyfe/react-native-native-overlay';
import type { ColorTokens } from 'tamagui';

interface ILimitOrderFormProps {
  sourcePage: IOverlayPageScope;
  symbol: string;
  seededPrice: string;
  displayCoin?: string;
  onClose: () => void;
}

type ITradeSide = 'long' | 'short';
const LIMIT_ORDER_CHECKBOX_SIZE = '$4';

const accountActionSharedButtonProps = {
  size: 'medium' as const,
  borderRadius: '$full' as const,
  h: 44,
};

function getPositiveFiniteNumber(value: number | undefined) {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function getPerpsAccountActionType({
  accountAddress,
  accountNotSupport,
  canCreateAddress,
}: {
  accountAddress?: string | null;
  accountNotSupport?: boolean;
  canCreateAddress?: boolean;
}) {
  if (!accountAddress || accountNotSupport) {
    return canCreateAddress ? 'createAddress' : 'connectWallet';
  }
  return null;
}

export function LimitOrderForm({
  sourcePage,
  symbol,
  seededPrice,
  displayCoin,
  onClose,
}: ILimitOrderFormProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { selectedAccount } = useSelectedAccount({ num: 0 });

  const selectionResolved = useIsPerpsAccountSelectionResolved();
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const [activeAsset] = usePerpsActiveAssetAtom();
  const [activeAssetCtx] = usePerpsActiveAssetCtxAtom();
  const [activeAssetData] = usePerpsActiveAssetDataAtom();
  const [isAssetCtxReady] = usePerpsActiveAssetCtxReadyAtom();
  const [perpsAccountLoading] = usePerpsAccountLoadingInfoAtom();
  const [perpsAccountDisplayReady] = usePerpsAccountDisplayReadyAtom();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [enableTradingMode] = usePerpsActiveAccountEnableTradingModeAtom();
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const perpsPositions = usePerpsAccountScopedActivePositions();
  const { midPrice, midPriceBN } = useTradingPrice();
  const marketDataFreshness = usePerpsOrderFormMarketDataFreshness();
  const confirmHyperliquidTerms = useConfirmHyperliquidTerms();
  const requestEnableTradingWithDepositFallback =
    useRequestEnableTradingWithDepositFallback();
  const requestFirstDepositAction = useFirstDepositAction();
  const { showDepositWithdrawModal } =
    useShowDepositWithdrawModal('tradingPanel');

  // Spot has its own asset/balance atoms; perpsActiveAssetAtom is stale-perp
  // when the active instrument is spot.
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [perpsCustomSettings] = usePerpsCustomSettingsAtom();
  const [tradingPreferences] = usePerpsTradingPreferencesAtom();
  const hyperliquidActions = useHyperliquidActions();
  // Prevents a double press from double-submitting on the direct (skip-confirm)
  // path; the dialog path is already serialized by the dialog itself.
  const isDirectPlacingRef = useRef(false);
  const isSpot = activeTradeInstrument.mode === 'spot';
  const firstDepositAccountKey = getPerpsAccountKey(perpsAccount);
  const firstDepositAccountKeyRef = useRef(firstDepositAccountKey);
  firstDepositAccountKeyRef.current = firstDepositAccountKey;
  const resolvedSizeInputUnit =
    isSpot && tradingPreferences.sizeInputUnit === 'margin'
      ? 'usd'
      : tradingPreferences.sizeInputUnit;
  const sizeInputUnitRef = useRef(resolvedSizeInputUnit);
  sizeInputUnitRef.current = resolvedSizeInputUnit;
  const [spotActiveAsset] = useSpotActiveAssetAtom();
  const [isSpotActiveAssetCtxReady] = useSpotActiveAssetCtxReadyAtom();
  const [{ balances: spotBalances }] = useSpotBalancesAtom();
  const spotUniverse = isSpot ? spotActiveAsset?.universe : undefined;

  // Close on coin drift. activeTradeInstrument.coin tracks the live instrument
  // for BOTH spot and perp; perpsActiveAssetAtom.coin is stale-perp on spot and
  // would always mismatch a spot symbol.
  useEffect(() => {
    if (activeTradeInstrument?.coin && activeTradeInstrument.coin !== symbol) {
      onClose();
    }
  }, [activeTradeInstrument?.coin, symbol, onClose]);

  // All form state is local; this never writes tradingFormAtom (the main panel's).
  const [side, setSide] = useState<ITradeSide>('long');
  const [price, setPrice] = useState(seededPrice);
  const [manualInput, setManualInput] =
    useState<ISizeInputDisplayValueChangePayload>();
  const [sizeInputMode, setSizeInputMode] = useState<EPerpsSizeInputMode>(
    EPerpsSizeInputMode.MANUAL,
  );
  const [sizePercent, setSizePercent] = useState(0);
  const [limitTif, setLimitTif] = useState<ITIF>('Gtc');
  const [bboPriceMode, setBboPriceMode] = useState<IBBOPriceMode>(null);
  const [hasTpsl, setHasTpsl] = useState(false);
  const [reduceOnly, setReduceOnly] = useState(false);
  const [tpType, setTpType] = useState<'price' | 'percentage'>('price');
  const [tpValue, setTpValue] = useState('');
  const [slType, setSlType] = useState<'price' | 'percentage'>('price');
  const [slValue, setSlValue] = useState('');
  const sizeInputRef = useRef<IInputRef>(null);
  const minimumOrderActionRef = useRef<
    ISizeInputMinimumOrderAction | undefined
  >(undefined);

  const isBBOActive = Boolean(bboPriceMode);

  const szDecimals = isSpot
    ? (spotUniverse?.baseSzDecimals ?? 2)
    : (activeAsset?.universe?.szDecimals ?? 2);
  const leverage = useMemo(
    () =>
      isSpot
        ? 1
        : (getPositiveFiniteNumber(activeAssetData?.leverage?.value) ??
          getPositiveFiniteNumber(activeAsset?.universe?.maxLeverage) ??
          1),
    [
      isSpot,
      activeAssetData?.leverage?.value,
      activeAsset?.universe?.maxLeverage,
    ],
  );

  // Spot reuses the perps SizeInput via an asset shaped like IPerpsActiveAssetAtom
  // (spot universe + base szDecimals), mirroring the main trading panel.
  const selectedTradeAsset = useMemo(
    () =>
      isSpot
        ? ({
            coin: spotActiveAsset?.coin ?? activeTradeInstrument.coin,
            assetId: spotActiveAsset?.assetId,
            universe: { ...spotUniverse, szDecimals },
          } as typeof activeAsset)
        : activeAsset,
    [
      activeAsset,
      activeTradeInstrument.coin,
      isSpot,
      spotActiveAsset?.assetId,
      spotActiveAsset?.coin,
      spotUniverse,
      szDecimals,
    ],
  );

  const displayName = useMemo(
    () =>
      isSpot && spotUniverse?.baseName
        ? getSpotTokenDisplayName(spotUniverse.baseName)
        : (displayCoin ?? parseDexCoin(symbol).displayName),
    [displayCoin, isSpot, spotUniverse?.baseName, symbol],
  );

  // A silent BBO stream must expire the preview used for unit conversions.
  const rawBbo = useBboForOrderPrice(isBBOActive);
  const [expiredBbo, setExpiredBbo] = useState<typeof rawBbo>(null);
  useEffect(() => {
    const delay = getPerpsBboInteractiveRefreshDelayMs({
      bboTime: rawBbo?.time,
      bboReceivedAt: getPerpsMarketDataLocalReceivedAt(rawBbo),
    });
    if (delay === undefined) return;
    const timer = setTimeout(() => setExpiredBbo(rawBbo), delay);
    return () => clearTimeout(timer);
  }, [rawBbo]);
  const bbo = rawBbo === expiredBbo ? null : rawBbo;

  // Resolve the latest BBO and mid after asynchronous order checks.
  const bboRef = useRef(bbo);
  bboRef.current = bbo;
  const midPriceBNRef = useRef(midPriceBN);
  midPriceBNRef.current = midPriceBN;
  const getAggressiveLimitPriceWarning = useGetAggressiveLimitPriceWarning();

  // With a BBO mode the price comes from the live orderbook; otherwise the typed input.
  const resolvePriceForSide = useCallback(
    (forSide: ITradeSide, quote = bboRef.current) =>
      calculateOrderPrice(
        'limit',
        price,
        bboPriceMode ?? undefined,
        quote,
        midPriceBNRef.current,
        forSide,
        'standard',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        szDecimals,
        undefined,
        isSpot ? 'spot' : 'perp',
      ),
    [bboPriceMode, isSpot, price, szDecimals],
  );

  // Spot available balances (total minus on-hold), mirroring PerpTradingForm.
  const spotAvailableBaseBN = useMemo(() => {
    if (!spotUniverse?.baseName) {
      return new BigNumber(0);
    }
    const balance = spotBalances.find(
      (item) => item.coin === spotUniverse.baseName,
    );
    return balance
      ? BigNumber.max(new BigNumber(balance.total).minus(balance.hold ?? 0), 0)
      : new BigNumber(0);
  }, [spotBalances, spotUniverse?.baseName]);

  const spotAvailableQuoteBN = useMemo(() => {
    if (!spotUniverse?.quoteName) {
      return new BigNumber(0);
    }
    const balance = spotBalances.find(
      (item) => item.coin === spotUniverse.quoteName,
    );
    return balance
      ? BigNumber.max(new BigNumber(balance.total).minus(balance.hold ?? 0), 0)
      : new BigNumber(0);
  }, [spotBalances, spotUniverse?.quoteName]);

  // Full base holding (does NOT subtract `hold`): the position row must show what
  // the user owns, otherwise open sell orders shrink it into "available to sell".
  const spotHoldingBaseBN = useMemo(() => {
    if (!spotUniverse?.baseName) {
      return new BigNumber(0);
    }
    const balance = spotBalances.find(
      (item) => item.coin === spotUniverse.baseName,
    );
    return balance
      ? BigNumber.max(new BigNumber(balance.total), 0)
      : new BigNumber(0);
  }, [spotBalances, spotUniverse?.baseName]);

  // [buyMax, sellMax] in base-token units: buy is bounded by quote balance / price,
  // sell by the base-token balance.
  const computeSpotMaxTradeSzs = useCallback(
    (refPrice: BigNumber): [string, string] => {
      const effectivePriceBN =
        refPrice.isFinite() && refPrice.gt(0) ? refPrice : midPriceBN;
      const buyMax = effectivePriceBN.gt(0)
        ? spotAvailableQuoteBN.dividedBy(effectivePriceBN)
        : new BigNumber(0);
      return [
        buyMax.decimalPlaces(szDecimals, BigNumber.ROUND_FLOOR).toFixed(),
        spotAvailableBaseBN
          .decimalPlaces(szDecimals, BigNumber.ROUND_FLOOR)
          .toFixed(),
      ];
    },
    [midPriceBN, spotAvailableBaseBN, spotAvailableQuoteBN, szDecimals],
  );

  const computeSizeBN = useCallback(
    (forSide: ITradeSide, refPrice: BigNumber) => {
      const refPriceStr = refPrice.gt(0) ? refPrice.toFixed() : '';
      // The cached token size can belong to the other side or a previous
      // quote. Size the visible amount at the side's BBO or typed limit.
      const manualSize =
        manualInput && manualInput.inputMode !== 'token'
          ? convertPerpsSizeDisplayValueToToken({
              displayValue: manualInput.displayValue,
              inputMode: manualInput.inputMode,
              referencePrice: refPriceStr,
              leverage,
              szDecimals,
            })
          : manualInput?.displayValue;
      return resolveTradingSizeBN({
        sizeInputMode,
        manualSize,
        sizePercent,
        side: forSide,
        price: refPriceStr,
        markPrice: isSpot
          ? refPriceStr || midPrice
          : activeAssetCtx?.ctx?.markPrice,
        maxTradeSzs: isSpot
          ? computeSpotMaxTradeSzs(refPrice)
          : activeAssetData?.maxTradeSzs,
        leverageValue: isSpot ? 1 : activeAssetData?.leverage?.value,
        fallbackLeverage: isSpot ? 1 : activeAsset?.universe?.maxLeverage,
        szDecimals,
      });
    },
    [
      isSpot,
      computeSpotMaxTradeSzs,
      midPrice,
      activeAsset?.universe?.maxLeverage,
      activeAssetCtx?.ctx?.markPrice,
      activeAssetData?.leverage?.value,
      activeAssetData?.maxTradeSzs,
      leverage,
      manualInput,
      sizeInputMode,
      sizePercent,
      szDecimals,
    ],
  );

  const currentCoinPosition = useMemo(
    () =>
      perpsPositions.filter(
        (pos) => pos.position.coin === activeAsset?.coin,
      )?.[0]?.position,
    [perpsPositions, activeAsset?.coin],
  );

  // Available-to-trade / current-position values for the summary card.
  const perpsAvailableToTrade = useMemo(() => {
    const available = activeAssetData?.availableToTrade;
    if (!available) {
      return '0';
    }
    const longValue = Number(available[0] ?? 0);
    const shortValue = Number(available[1] ?? 0);
    return new BigNumber(Math.min(longValue, shortValue)).toFixed(
      2,
      BigNumber.ROUND_DOWN,
    );
  }, [activeAssetData?.availableToTrade]);

  const [perpsPositionSize, perpsPositionSide] = useMemo(() => {
    const szi = Number(currentCoinPosition?.szi ?? 0);
    const positionSide: ITradeSide = szi >= 0 ? 'long' : 'short';
    return [Math.abs(szi), positionSide] as const;
  }, [currentCoinPosition?.szi]);
  const perpsPositionColor =
    perpsPositionSize > 0
      ? getTradingSideTextColor(perpsPositionSide)
      : '$text';

  const spotHoldingDisplay = useMemo(() => {
    if (!isSpot) {
      return '';
    }
    const baseName = spotUniverse?.baseName
      ? getSpotTokenDisplayName(spotUniverse.baseName)
      : '';
    return `${numberFormat(spotHoldingBaseBN.toFixed(), {
      formatter: 'balance',
    })} ${baseName}`;
  }, [isSpot, spotHoldingBaseBN, spotUniverse?.baseName]);
  const crossAvailableAfterMaintenance = usePerpsCrossAvailableAfterMaintenance(
    activeAsset?.coin,
  );
  const leverageType = activeAssetData?.leverage?.type;
  // Asset data can lag an account or coin switch; never mix it with another's.
  const isLiquidationAssetDataReady =
    Boolean(perpsAccount?.accountAddress) &&
    activeAssetData?.accountAddress?.toLowerCase() ===
      perpsAccount?.accountAddress?.toLowerCase() &&
    activeAssetData?.coin === activeAsset?.coin;
  const sideStats = useMemo(() => {
    const buildStats = (targetSide: ITradeSide) => {
      const sidePriceBN = resolvePriceForSide(targetSide, bbo).price;
      const sideSizeBN = computeSizeBN(targetSide, sidePriceBN);
      const sideOrderValueBN =
        !sideSizeBN.isFinite() ||
        sideSizeBN.lte(0) ||
        !sidePriceBN.isFinite() ||
        sidePriceBN.lte(0)
          ? new BigNumber(0)
          : sideSizeBN.multipliedBy(sidePriceBN);

      if (isSpot) {
        return {
          liquidationPriceBN: null,
          marginRequiredBN: new BigNumber(0),
          orderValueBN: sideOrderValueBN,
          priceBN: sidePriceBN,
          sizeBN: sideSizeBN,
        };
      }

      const sideMarginRequiredBN = sideOrderValueBN.isZero()
        ? new BigNumber(0)
        : sideOrderValueBN.dividedBy(leverage || 1);

      const sideLiquidationPriceBN =
        !isLiquidationAssetDataReady ||
        !sideSizeBN.isFinite() ||
        sideSizeBN.lte(0) ||
        !sidePriceBN.isFinite() ||
        sidePriceBN.lte(0) ||
        (leverageType !== 'cross' && leverageType !== 'isolated')
          ? null
          : estimateLiquidationPrice({
              side: targetSide,
              orderSize: sideSizeBN,
              priceMode: 'limit',
              orderPrice: sidePriceBN,
              markPrice: new BigNumber(activeAssetCtx?.ctx?.markPrice ?? 0),
              reduceOnly,
              marginMode: leverageType,
              leverage,
              marginTiers: activeAsset?.margin?.marginTiers,
              maxLeverage: activeAsset?.universe?.maxLeverage || 1,
              existingPositionSize: new BigNumber(
                currentCoinPosition?.szi ?? 0,
              ),
              isolatedRawUsd:
                currentCoinPosition?.leverage?.type === 'isolated'
                  ? new BigNumber(currentCoinPosition.leverage.rawUsd)
                  : undefined,
              crossAvailableAfterMaintenance,
            });

      return {
        liquidationPriceBN: sideLiquidationPriceBN?.gt(0)
          ? sideLiquidationPriceBN
          : null,
        marginRequiredBN: sideMarginRequiredBN,
        orderValueBN: sideOrderValueBN,
        priceBN: sidePriceBN,
        sizeBN: sideSizeBN,
      };
    };

    return {
      long: buildStats('long'),
      short: buildStats('short'),
    };
  }, [
    activeAsset?.margin?.marginTiers,
    activeAsset?.universe?.maxLeverage,
    activeAssetCtx?.ctx?.markPrice,
    bbo,
    computeSizeBN,
    crossAvailableAfterMaintenance,
    currentCoinPosition,
    isLiquidationAssetDataReady,
    isSpot,
    leverage,
    leverageType,
    reduceOnly,
    resolvePriceForSide,
  ]);

  const buttonSecondaryText = useMemo(() => {
    const formatSecondaryText = (stats: (typeof sideStats)[ITradeSide]) => {
      if (stats.orderValueBN.isZero() || !stats.orderValueBN.isFinite()) {
        return null;
      }

      if (resolvedSizeInputUnit === 'usd') {
        return `≈ $${stats.orderValueBN
          .decimalPlaces(2, BigNumber.ROUND_DOWN)
          .toFixed(2)}`;
      }

      return `${stats.sizeBN
        .decimalPlaces(szDecimals, BigNumber.ROUND_DOWN)
        .toFixed(szDecimals)} ${displayName}`;
    };

    return {
      long: formatSecondaryText(sideStats.long),
      short: formatSecondaryText(sideStats.short),
    };
  }, [displayName, resolvedSizeInputUnit, sideStats, szDecimals]);

  const shouldShowEnableTrading = useMemo(
    () => !perpsAccountStatus.canTrade,
    [perpsAccountStatus.canTrade],
  );
  const isTradingActionLoading = Boolean(
    perpsAccountLoading.selectAccountLoading ||
    perpsAccountLoading.enableTradingLoading,
  );
  const shouldDisableForAccountLoading =
    shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
      selectAccountLoading: perpsAccountLoading.selectAccountLoading,
      enableTradingLoading: perpsAccountLoading.enableTradingLoading,
      enableTradingTriggered: perpsAccountLoading.enableTradingTriggered,
      enableTradingStatusPending:
        perpsAccountLoading.enableTradingStatusPending,
      isLiveStatusPending: false,
    });
  const isPerpActionDisabled = Boolean(
    perpConfigCommon?.disablePerpActionPerp || perpConfigCommon?.ipDisablePerp,
  );
  const shouldDisableActionButtons = Boolean(
    !selectionResolved ||
    shouldDisableForAccountLoading ||
    perpsAccountStatus.accountNotSupport ||
    isPerpActionDisabled,
  );
  const accountActionType = useMemo(
    () =>
      getPerpsAccountActionType({
        accountAddress: perpsAccount?.accountAddress,
        accountNotSupport: perpsAccountStatus.accountNotSupport,
        canCreateAddress: perpsAccountStatus.canCreateAddress,
      }),
    [
      perpsAccount?.accountAddress,
      perpsAccountStatus.accountNotSupport,
      perpsAccountStatus.canCreateAddress,
    ],
  );
  const shouldDisableAccountActionButtons = isTradingActionLoading;
  const isConnectWalletDisabled = shouldRedirectOnboardingToTravelMode();
  const shouldShowFirstDepositAction = shouldShowPerpsFirstDepositPrompt({
    status: perpsAccountStatus,
    isLiveStatusPending: !perpsAccountDisplayReady.statusReady,
    isPerpActionDisabled,
  });
  usePreloadPerpsUnifoldDepositModals(
    shouldShowFirstDepositAction &&
      perpConfigCommon?.unifoldDepositEnabled === true,
  );

  const handleFirstDepositPress = useCallback(() => {
    const accountKey = firstDepositAccountKey;
    void requestFirstDepositAction({
      beforeDeposit: onClose,
      shouldIgnoreResult: () =>
        Boolean(accountKey && firstDepositAccountKeyRef.current !== accountKey),
    });
  }, [firstDepositAccountKey, onClose, requestFirstDepositAction]);

  const handleConnectWallet = useCallback(async () => {
    onClose();
    if (platformEnv.isWebDappMode) {
      navigation.pushModal(EModalRoutes.OnboardingModal, {
        screen: EOnboardingPages.ConnectWalletOptions,
      });
    } else {
      resetToRoute(ERootRoutes.Onboarding, {
        screen: EOnboardingV2Routes.OnboardingV2,
        params: {
          screen: EOnboardingPagesV2.GetStarted,
        },
      });
    }
  }, [navigation, onClose]);

  const createAddressAccount = useMemo(
    () => ({
      ...selectedAccount,
      deriveType: perpsAccount.deriveType,
      indexedAccountId:
        perpsAccount.indexedAccountId || selectedAccount.indexedAccountId,
      networkId: getNetworkIdsMap().onekeyall,
    }),
    [perpsAccount.deriveType, perpsAccount.indexedAccountId, selectedAccount],
  );

  const ensureEnableTrading = useCallback(async () => {
    if (!shouldShowEnableTrading || shouldDisableActionButtons) {
      return true;
    }
    const closeLimitDialog = () => {
      onClose();
    };
    const requestEnableTradingWithLoadingToast = async (
      options: IRequestEnableTradingWithDepositFallbackOptions,
    ) => {
      const loadingToast = Toast.loading({
        title: intl.formatMessage({
          id: ETranslations.perp_trade_button_enable_trading,
        }),
        duration: Infinity,
      });
      try {
        return await requestEnableTradingWithDepositFallback(options);
      } finally {
        loadingToast?.close();
      }
    };

    if (enableTradingMode.requiresExplicitEnableTrading) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        await backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus();
      } catch (error) {
        errorToastUtils.toastIfError(error);
        return false;
      }
      const latestPerpsAccountStatus =
        (await perpsActiveAccountStatusAtom.get()) ?? perpsAccountStatus;
      const confirmDecision = getEnableTradingDialogConfirmDecision(
        latestPerpsAccountStatus,
      );

      if (confirmDecision === 'continue') {
        return true;
      }

      if (confirmDecision === 'deposit') {
        closeLimitDialog();
        await showDepositWithdrawModal('deposit');
        return false;
      }

      const result = await showEnableTradingStepsDialog({
        accountStatus: latestPerpsAccountStatus,
        onConfirm: async ({ closeDialog, signing }) => {
          const didAcceptTerms = await confirmHyperliquidTerms();
          if (!didAcceptTerms) {
            return {
              shouldContinue: false,
              status: undefined,
            };
          }
          return requestEnableTradingWithLoadingToast({
            signing,
            beforeDeposit: () => {
              closeDialog();
              closeLimitDialog();
            },
          });
        },
      });

      return Boolean(result?.shouldContinue);
    }

    const didAcceptTerms = await confirmHyperliquidTerms();
    if (!didAcceptTerms) {
      return false;
    }

    const result = await requestEnableTradingWithLoadingToast({
      beforeDeposit: closeLimitDialog,
    });
    return Boolean(result.shouldContinue);
  }, [
    confirmHyperliquidTerms,
    enableTradingMode.requiresExplicitEnableTrading,
    intl,
    onClose,
    perpsAccountStatus,
    requestEnableTradingWithDepositFallback,
    shouldDisableActionButtons,
    shouldShowEnableTrading,
    showDepositWithdrawModal,
  ]);

  const { priceBN: referencePriceBN, orderValueBN: spotOrderValueBN } =
    sideStats[side];
  const referencePriceString = referencePriceBN.gt(0)
    ? referencePriceBN.toFixed()
    : '';
  const spotAvailableDisplay = useMemo(() => {
    if (!isSpot) {
      return '';
    }
    return side === 'long'
      ? `${spotAvailableQuoteBN.toFixed(2, BigNumber.ROUND_DOWN)} ${
          spotUniverse?.quoteName ?? ''
        }`.trim()
      : `${spotAvailableBaseBN.toFixed(
          szDecimals,
          BigNumber.ROUND_DOWN,
        )} ${displayName}`.trim();
  }, [
    isSpot,
    side,
    spotAvailableQuoteBN,
    spotAvailableBaseBN,
    spotUniverse?.quoteName,
    szDecimals,
    displayName,
  ]);

  // Size/slider/mode coordination replicates PerpTradingForm, in local state.
  const handleManualSizeChange = useCallback((value: string) => {
    setManualInput((input) =>
      input && input.tokenValue !== value
        ? { ...input, tokenValue: value }
        : input,
    );
    setSizeInputMode(EPerpsSizeInputMode.MANUAL);
    setSizePercent(0);
  }, []);

  const switchToManual = useCallback(() => {
    setSizeInputMode((mode) => {
      if (mode === EPerpsSizeInputMode.SLIDER) {
        setSizePercent(0);
        setManualInput(undefined);
        return EPerpsSizeInputMode.MANUAL;
      }
      return mode;
    });
  }, []);

  const handleSliderPercentChange = useCallback(
    (nextValue: number | number[]) => {
      const raw = Array.isArray(nextValue) ? nextValue[0] : nextValue;
      const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
      const clamped = Math.max(0, Math.min(100, value));
      setSizeInputMode(EPerpsSizeInputMode.SLIDER);
      setSizePercent(clamped);
      setManualInput(undefined);
    },
    [],
  );

  const sliderValue =
    sizeInputMode === EPerpsSizeInputMode.SLIDER ? sizePercent : 0;
  const sliderEnabled =
    referencePriceBN.gt(0) && sideStats[side].sizeBN.isFinite();

  const handleBBOToggle = useCallback(() => {
    setBboPriceMode((prev) =>
      prev ? null : { type: 'counterparty', offsetTicks: 0 },
    );
  }, []);

  const handleTpslCheckboxChange = useCallback(
    (checked: boolean) => {
      setHasTpsl(checked);
      if (!checked) {
        setTpValue('');
        setSlValue('');
        return;
      }
      // Seed the same 10% ROE default the main panel applies, so the chart
      // ticket does not open its TP/SL legs empty.
      const seeded = buildDefaultTpSlPercent({
        tpType,
        tpValue,
        slType,
        slValue,
      });
      setTpType(seeded.tpType);
      setTpValue(seeded.tpValue);
      setSlType(seeded.slType);
      setSlValue(seeded.slValue);
    },
    [slType, slValue, tpType, tpValue],
  );

  const requestSizeInputFocus = useCallback(() => {
    if (!platformEnv.isNative) return;
    requestAnimationFrame(() => sizeInputRef.current?.focus());
  }, []);

  const showMinimumOrderToast = useCallback(() => {
    const minimumOrderAction = minimumOrderActionRef.current;
    const unit = sizeInputUnitRef.current;
    Toast.message({
      title: intl.formatMessage(
        { id: ETranslations.perp_size_least },
        { amount: minimumOrderAction?.amountLabel ?? '$10' },
      ),
      ...getMinimumOrderToastActionProps(
        minimumOrderAction && {
          ...minimumOrderAction,
          onPress: () => {
            // Keep the advertised amount unless the unit has changed.
            const action =
              sizeInputUnitRef.current === unit
                ? minimumOrderAction
                : minimumOrderActionRef.current;
            action?.onPress();
          },
        },
        intl.formatMessage({
          id: ETranslations.fill_minimum_amount__action,
        }),
      ),
    });
    requestSizeInputFocus();
  }, [intl, requestSizeInputFocus]);

  const handlePlace = useCallback(
    async (pressedSide: ITradeSide) => {
      const expectedAccountAddress = perpsAccount?.accountAddress ?? undefined;
      const expectedSigner = hyperliquidActions.current.getOrderSigner();
      setSide(pressedSide);
      const isTradingReady = await ensureEnableTrading();
      if (!isTradingReady) {
        return;
      }

      // Abort if the active coin drifted from the snapshot — the form computes
      // off the live instrument, so a stale ticket must not submit against it.
      if (
        !activeTradeInstrument?.coin ||
        activeTradeInstrument.coin !== symbol
      ) {
        onClose();
        return;
      }

      // Same blocks as the main panel (validateOrderPanelState): the order
      // ticket holds independent state, so it must enforce them itself instead
      // of bypassing straight to submitOrder.
      if (shouldBlockPerpsTradingForMarketData(marketDataFreshness)) {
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
      // As the atoms hold the market at this press: its sizes are the
      // ticket's only while it is on the ticket's token.
      if (
        !(await isPerpsOrderFormDataOfInstrument({
          mode: activeTradeInstrument.mode,
          coin: activeTradeInstrument.coin,
          assetId: activeTradeInstrument.assetId,
        }))
      ) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.target_market_data_changed__msg,
          }),
        });
        return;
      }

      const orderPrice = resolvePriceForSide(pressedSide);
      if (orderPrice.error || !orderPrice.isValid || orderPrice.price.lte(0)) {
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.perp_trade_price_place_holder,
          }),
        });
        return;
      }
      const resolvedPriceBN = orderPrice.price;
      // Spot prices validate against MAX_DECIMALS_SPOT; the perp significant-
      // digits rule truncates them, mirroring the main panel (useOrderConfirm).
      const resolvedPrice = isSpot
        ? formatSpotPriceToValid(resolvedPriceBN.toFixed(), szDecimals)
        : formatPriceToSignificantDigits(resolvedPriceBN, szDecimals);

      const computedSizeBN = computeSizeBN(pressedSide, resolvedPriceBN);
      if (!computedSizeBN.isFinite() || computedSizeBN.lte(0)) {
        // A slider % resolving to 0 means no funds, so show that rather than the
        // misleading "enter amount" hint.
        const pickedPercentButNoFunds =
          sizeInputMode === EPerpsSizeInputMode.SLIDER && sizePercent > 0;
        let emptySizeMessageId = ETranslations.perp_trade_amount_place_holder;
        if (pickedPercentButNoFunds) {
          emptySizeMessageId = isSpot
            ? ETranslations.dexmarket_insufficient_balance
            : ETranslations.perp_insufficient_margin__title;
        }
        Toast.message({
          title: intl.formatMessage({ id: emptySizeMessageId }),
        });
        return;
      }

      const orderValueBN = computedSizeBN.multipliedBy(resolvedPriceBN);
      if (isBelowMinimumOrderValue(orderValueBN)) {
        showMinimumOrderToast();
        return;
      }

      let insufficientBalance: boolean;
      if (isSpot) {
        insufficientBalance =
          pressedSide === 'long'
            ? orderValueBN.gt(spotAvailableQuoteBN)
            : computedSizeBN.gt(spotAvailableBaseBN);
      } else if (reduceOnly) {
        // Reduce-only closes an existing position and consumes no new margin, so
        // the available-margin check must not block it (HL bounds it to the
        // position size); otherwise closing at zero free margin is impossible.
        insufficientBalance = false;
      } else {
        const available = activeAssetData?.availableToTrade;
        const sideAvailableBN = new BigNumber(
          (pressedSide === 'long' ? available?.[0] : available?.[1]) ?? 0,
        );
        insufficientBalance = orderValueBN
          .dividedBy(leverage > 0 ? leverage : 1)
          .gt(sideAvailableBN);
      }
      if (insufficientBalance) {
        Toast.message({
          title: intl.formatMessage({
            id: isSpot
              ? ETranslations.dexmarket_insufficient_balance
              : ETranslations.perp_insufficient_margin__title,
          }),
        });
        return;
      }

      const { tpTriggerPx, slTriggerPx } = resolveTpSlTriggerPx({
        hasTpsl,
        tpType,
        tpValue,
        slType,
        slValue,
        referencePrice: resolvedPriceBN,
        side: pressedSide,
        leverage,
        szDecimals: isSpot ? undefined : szDecimals,
      });

      // Normalize to a concrete manual token size so the confirm dialog display
      // and the submitted order stay consistent (slider sizes resolve to 0 in
      // the confirm content otherwise).
      const builtFormData: ITradingFormData = {
        side: pressedSide,
        type: 'limit',
        price: resolvedPrice,
        size: computedSizeBN.toFixed(),
        sizeInputMode: EPerpsSizeInputMode.MANUAL,
        sizePercent: 0,
        leverage,
        bboPriceMode: bboPriceMode ?? null,
        limitTif,
        // Reduce-only is a perps-only concept; spot has no position to reduce.
        reduceOnly: isSpot ? false : reduceOnly,
        hasTpsl: isSpot ? false : hasTpsl,
        tpTriggerPx: tpTriggerPx ?? '',
        tpGainPercent: '',
        slTriggerPx: slTriggerPx ?? '',
        slLossPercent: '',
        tpType,
        tpValue,
        slType,
        slValue,
        orderMode: 'standard',
      };
      const aggressiveLimitPriceWarning = isSpot
        ? undefined
        : getAggressiveLimitPriceWarning({
            coin: symbol,
            formData: builtFormData,
            side: pressedSide,
            price: resolvedPrice,
          });

      // Same gate as the main panel: honour "skip order confirmation", except
      // an aggressive limit price still forces the dialog so its warning is
      // seen before submitting.
      if (
        shouldShowOrderConfirm({
          skipOrderConfirm: perpsCustomSettings.skipOrderConfirm,
          aggressiveLimitPriceWarning,
        })
      ) {
        showOrderConfirmDialog({
          sourcePage,
          beforeDeposit: onClose,
          overrideSide: pressedSide,
          formData: builtFormData,
          price: resolvedPrice,
          expectedCoin: symbol,
          expectedAccountAddress,
          intl,
          aggressiveLimitPriceWarning,
          onConfirmSuccess: onClose,
        });
        return;
      }

      // Mirrors the confirm dialog's override submit path, minus the dialog.
      if (activeTradeInstrument.assetId === undefined) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.perp_token_info_not_found__msg,
          }),
        });
        return;
      }
      if (isDirectPlacingRef.current) {
        return;
      }
      isDirectPlacingRef.current = true;
      try {
        await hyperliquidActions.current.submitOrder({
          assetId: activeTradeInstrument.assetId,
          expectedAccountAddress,
          expectedSigner,
          formData: builtFormData,
          price: resolvedPrice,
        });
        onClose();
      } catch {
        // Errors surface via withToast inside submitOrder; keep the ticket
        // open so the inputs can be corrected.
      } finally {
        isDirectPlacingRef.current = false;
      }
    },
    [
      activeTradeInstrument?.coin,
      activeTradeInstrument?.assetId,
      activeTradeInstrument?.mode,
      activeAssetData?.availableToTrade,
      bboPriceMode,
      computeSizeBN,
      ensureEnableTrading,
      hasTpsl,
      hyperliquidActions,
      intl,
      isSpot,
      getAggressiveLimitPriceWarning,
      leverage,
      limitTif,
      marketDataFreshness,
      onClose,
      perpsAccount?.accountAddress,
      perpsCustomSettings.skipOrderConfirm,
      reduceOnly,
      resolvePriceForSide,
      showMinimumOrderToast,
      sizeInputMode,
      sizePercent,
      slType,
      slValue,
      spotAvailableBaseBN,
      spotAvailableQuoteBN,
      sourcePage,
      symbol,
      szDecimals,
      tpType,
      tpValue,
    ],
  );

  const createActionButtonRender = useCallback(
    (props: IButtonProps) => (
      <Button
        {...accountActionSharedButtonProps}
        testID="chart-limit-create-address"
        variant="primary"
        disabled={shouldDisableAccountActionButtons}
        loading={isTradingActionLoading}
        {...props}
      >
        {props.children}
      </Button>
    ),
    [isTradingActionLoading, shouldDisableAccountActionButtons],
  );

  const renderActionButton = useCallback(
    ({
      sideKey,
      bg,
      hoverBg,
      pressBg,
      textColor,
      defaultText,
      secondaryText,
      onDefaultPress,
    }: {
      sideKey: ITradeSide;
      bg: ColorTokens;
      hoverBg: ColorTokens;
      pressBg: ColorTokens;
      textColor: ColorTokens;
      defaultText: string;
      secondaryText: string | null;
      onDefaultPress: () => void;
    }) => {
      return (
        <Button
          testID={`chart-limit-${sideKey}-button`}
          size="medium"
          childrenAsText={false}
          borderRadius="$4"
          bg={bg}
          hoverStyle={shouldDisableActionButtons ? undefined : { bg: hoverBg }}
          pressStyle={shouldDisableActionButtons ? undefined : { bg: pressBg }}
          onPress={onDefaultPress}
          disabled={shouldDisableActionButtons}
          disabledStyle={
            shouldDisableActionButtons ? { opacity: 1, bg } : undefined
          }
          opacity={shouldDisableActionButtons ? 1 : undefined}
          h={36}
          py={secondaryText ? '$0.5' : undefined}
        >
          <YStack alignItems="center" gap={2} minWidth={0}>
            <SizableText
              size="$bodyMdMedium"
              lineHeight={18}
              color={textColor}
              numberOfLines={1}
            >
              {defaultText}
            </SizableText>
            {secondaryText ? (
              <SizableText
                fontSize={11}
                lineHeight={11}
                color={textColor}
                opacity={0.8}
                numberOfLines={1}
              >
                {secondaryText}
              </SizableText>
            ) : null}
          </YStack>
        </Button>
      );
    },
    [shouldDisableActionButtons],
  );
  const sharedAccountActionButton = useMemo(() => {
    if (accountActionType === 'createAddress') {
      return (
        <AccountSelectorCreateAddressButton
          autoCreateAddress={false}
          num={0}
          account={createAddressAccount}
          buttonRender={createActionButtonRender}
        />
      );
    }

    if (accountActionType === 'connectWallet') {
      return (
        <Button
          {...accountActionSharedButtonProps}
          testID="chart-limit-connect-wallet"
          variant="primary"
          onPress={() => void handleConnectWallet()}
          disabled={
            shouldDisableAccountActionButtons || isConnectWalletDisabled
          }
          loading={isTradingActionLoading}
        >
          {intl.formatMessage({ id: ETranslations.global_connect_wallet })}
        </Button>
      );
    }

    return null;
  }, [
    accountActionType,
    createActionButtonRender,
    createAddressAccount,
    handleConnectWallet,
    intl,
    isTradingActionLoading,
    isConnectWalletDisabled,
    shouldDisableAccountActionButtons,
  ]);
  const reduceOnlyLabel = intl.formatMessage({
    id: ETranslations.perps_reduce_only,
  });
  const reduceOnlyTooltip = intl.formatMessage({
    id: ETranslations.perp_reduce_only__desc,
  });
  const longButtonStyles = getTradingButtonStyleValues('long');
  const shortButtonStyles = getTradingButtonStyleValues('short');

  const longButton = renderActionButton({
    sideKey: 'long',
    bg: longButtonStyles.bg,
    hoverBg: longButtonStyles.hoverBg,
    pressBg: longButtonStyles.pressBg,
    textColor: longButtonStyles.textColor,
    defaultText: intl.formatMessage({
      id: isSpot
        ? ETranslations.dexmarket_details_transactions_buy
        : ETranslations.perp_trade_long,
    }),
    secondaryText: buttonSecondaryText.long,
    onDefaultPress: () => void handlePlace('long'),
  });
  const shortButton = renderActionButton({
    sideKey: 'short',
    bg: shortButtonStyles.bg,
    hoverBg: shortButtonStyles.hoverBg,
    pressBg: shortButtonStyles.pressBg,
    textColor: shortButtonStyles.textColor,
    defaultText: intl.formatMessage({
      id: isSpot
        ? ETranslations.dexmarket_details_transactions_sell
        : ETranslations.perp_trade_short,
    }),
    secondaryText: buttonSecondaryText.short,
    onDefaultPress: () => void handlePlace('short'),
  });
  const depositButton = (
    <Button
      width="100%"
      size="medium"
      childrenAsText={false}
      borderRadius="$full"
      variant="primary"
      onPress={handleFirstDepositPress}
      disabled={!selectionResolved}
      testID="chart-limit-deposit-to-trade"
      h={36}
    >
      <SizableText
        size="$bodyMdMedium"
        lineHeight={18}
        color="$textInverse"
        numberOfLines={1}
      >
        {intl.formatMessage({
          id: ETranslations.perp_trade_deposit,
        })}
      </SizableText>
    </Button>
  );

  const keypadAction =
    sharedAccountActionButton ??
    (shouldShowFirstDepositAction ? (
      depositButton
    ) : (
      <XStack gap="$2.5">
        <YStack flex={1}>{longButton}</YStack>
        <YStack flex={1}>{shortButton}</YStack>
      </XStack>
    ));

  const renderForm = (actionPinned: boolean) => (
    <YStack gap="$2.5">
      {/* Available / Current Position card, same style as the main trading panel. */}
      <YStack
        gap="$2.5"
        p="$2.5"
        borderWidth="$px"
        borderColor="$borderSubdued"
        borderRadius="$2"
      >
        <XStack justifyContent="space-between" alignItems="center">
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_trade_account_overview_available,
            })}
          </SizableText>
          {isSpot ? (
            <SizableText size="$bodySmMedium" color="$text">
              {spotAvailableDisplay || '--'}
            </SizableText>
          ) : (
            <PerpsAccountNumberValue value={perpsAvailableToTrade} />
          )}
        </XStack>
        <XStack justifyContent="space-between" alignItems="center">
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_trade_current_position,
            })}
          </SizableText>
          {perpsAccountLoading?.selectAccountLoading ? (
            <Skeleton width={60} height={16} />
          ) : (
            <SizableText
              size="$bodySmMedium"
              color={isSpot ? '$text' : perpsPositionColor}
            >
              {isSpot
                ? spotHoldingDisplay || '--'
                : `${perpsPositionSize} ${displayName}`}
            </SizableText>
          )}
        </XStack>
      </YStack>

      {/* Price + BBO */}
      <XStack alignItems="center" gap="$2.5">
        {isBBOActive ? (
          <YStack flex={1}>
            <BBOSelector
              value={bboPriceMode}
              onChange={setBboPriceMode}
              inputLike
            />
          </YStack>
        ) : (
          <YStack flex={1}>
            <PriceInput
              value={price}
              onChange={setPrice}
              szDecimals={szDecimals}
            />
          </YStack>
        )}
        <XStack
          borderRadius="$2"
          bg="$bgStrong"
          borderWidth="$px"
          borderColor="$transparent"
          px="$3"
          h={40}
          alignItems="center"
          cursor="pointer"
          hoverStyle={{ bg: '$bgStrong' }}
          pressStyle={{ bg: '$bgStrong' }}
          onPress={handleBBOToggle}
        >
          <DashText size="$bodyMdMedium" dashColor="$text" dashThickness={0.5}>
            {intl.formatMessage({
              id: ETranslations.Perps_BBO_button_title,
            })}
          </DashText>
        </XStack>
      </XStack>

      {/* Size + slider */}
      <SizeInput
        value={manualInput?.tokenValue ?? ''}
        side={side}
        symbol={displayName}
        onChange={handleManualSizeChange}
        onDisplayValueChange={setManualInput}
        activeAsset={selectedTradeAsset}
        isAssetCtxReady={isSpot ? isSpotActiveAssetCtxReady : isAssetCtxReady}
        referencePrice={referencePriceString}
        sizeInputMode={sizeInputMode}
        sliderPercent={sizePercent}
        onSliderPercentChange={
          platformEnv.isNative && !isSpot
            ? handleSliderPercentChange
            : undefined
        }
        sliderDisabled={!sliderEnabled}
        onRequestManualMode={switchToManual}
        allowMarginInput={!isSpot}
        ifOnDialog
        leverage={leverage}
        inputRef={sizeInputRef}
        minimumOrderActionRef={minimumOrderActionRef}
      />
      <PerpsSlider
        alignToInput={!isSpot}
        min={0}
        max={100}
        value={sliderValue}
        showBubble
        onChange={handleSliderPercentChange}
        disabled={!sliderEnabled}
        segments={4}
        snapTapToSegment
        sliderHeight={4}
      />

      {!isSpot ? (
        <>
          <YStack gap="$1">
            {/* Reduce-only (perps only), mirroring the standard order panel. */}
            <XStack alignItems="center" gap="$2">
              <Checkbox
                testID="chart-limit-reduce-only-checkbox"
                value={reduceOnly}
                onChange={(checked) => setReduceOnly(!!checked)}
                containerProps={{
                  p: 0,
                  alignItems: 'center',
                  cursor: 'pointer',
                }}
                width={LIMIT_ORDER_CHECKBOX_SIZE}
                height={LIMIT_ORDER_CHECKBOX_SIZE}
              />
              <DashText
                size="$bodyMd"
                color="$text"
                dashColor="$textDisabled"
                dashThickness={0.5}
                tooltip={reduceOnlyTooltip}
                tooltipTitle={reduceOnlyLabel}
              >
                {reduceOnlyLabel}
              </DashText>
            </XStack>

            {/* TP/SL */}
            <XStack
              width="100%"
              alignItems="center"
              justifyContent="space-between"
              gap="$3"
            >
              <XStack alignItems="center" gap="$2">
                <Checkbox
                  testID="chart-limit-tpsl-checkbox"
                  value={hasTpsl}
                  onChange={(checked) => handleTpslCheckboxChange(!!checked)}
                  containerProps={{
                    p: 0,
                    alignItems: 'center',
                    cursor: 'pointer',
                  }}
                  width={LIMIT_ORDER_CHECKBOX_SIZE}
                  height={LIMIT_ORDER_CHECKBOX_SIZE}
                />
                <DashText
                  size="$bodyMd"
                  color="$text"
                  dashColor="$textDisabled"
                  dashThickness={0.5}
                  tooltip={intl.formatMessage({
                    id: ETranslations.perp_tp_sl_tooltip,
                  })}
                  tooltipTitle={intl.formatMessage({
                    id: ETranslations.perp_position_tp_sl,
                  })}
                >
                  {intl.formatMessage({
                    id: ETranslations.perp_position_tp_sl,
                  })}
                </DashText>
              </XStack>
              <TimeInForceSelector value={limitTif} onChange={setLimitTif} />
            </XStack>
          </YStack>
          {hasTpsl ? (
            <YStack gap="$2">
              <TpSlFormInput
                type="tp"
                label={intl.formatMessage({
                  id: ETranslations.perp_trade_tp_price,
                })}
                value={tpValue}
                inputType={tpType}
                referencePrice={referencePriceString}
                szDecimals={szDecimals}
                onChange={setTpValue}
                onTypeChange={setTpType}
              />
              <TpSlFormInput
                type="sl"
                label={intl.formatMessage({
                  id: ETranslations.perp_trade_sl_price,
                })}
                value={slValue}
                inputType={slType}
                referencePrice={referencePriceString}
                szDecimals={szDecimals}
                onChange={setSlValue}
                onTypeChange={setSlType}
              />
            </YStack>
          ) : null}
        </>
      ) : null}

      {isSpot ? (
        <YStack gap="$1.5">
          <XStack justifyContent="space-between">
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.perp_trade_order_value })}
            </SizableText>
            <SizableText size="$bodySmMedium" color="$text">
              {spotOrderValueBN.gt(0)
                ? `$${spotOrderValueBN.toFixed(2, BigNumber.ROUND_DOWN)}`
                : '--'}
            </SizableText>
          </XStack>
        </YStack>
      ) : null}

      {/* Buy / Sell */}
      {sharedAccountActionButton && !actionPinned ? (
        <YStack gap="$2" {...(!isSpot && { mt: '$1.5' })}>
          {sharedAccountActionButton}
        </YStack>
      ) : null}
      {!sharedAccountActionButton && shouldShowFirstDepositAction ? (
        <YStack gap="$3" {...(!isSpot && { mt: '$1.5' })}>
          <PerpsFirstDepositPromptCard backgroundColor="$bgStrong" />
          {actionPinned ? null : depositButton}
        </YStack>
      ) : null}
      {!sharedAccountActionButton && !shouldShowFirstDepositAction ? (
        <XStack gap="$2.5" {...(!isSpot && { mt: '$1.5' })}>
          <YStack flex={1} flexBasis={0} minWidth={0} gap="$2">
            {actionPinned ? null : longButton}
            {!isSpot ? (
              <YStack gap="$1.5">
                <XStack gap="$2" justifyContent="flex-start">
                  <DashText
                    size="$bodySm"
                    color="$textSubdued"
                    dashColor="$textDisabled"
                    dashThickness={0.5}
                    tooltip={intl.formatMessage({
                      id: ETranslations.perp_trade_margin_required,
                    })}
                    tooltipTitle={intl.formatMessage({
                      id: ETranslations.perp_cost,
                    })}
                  >
                    {intl.formatMessage({ id: ETranslations.perp_cost })}
                  </DashText>
                  <SizableText size="$bodySm" color="$text">
                    {sideStats.long.marginRequiredBN.gt(0)
                      ? `$${sideStats.long.marginRequiredBN.toFixed(
                          2,
                          BigNumber.ROUND_DOWN,
                        )}`
                      : '$0.00'}
                  </SizableText>
                </XStack>
                <XStack gap="$2" justifyContent="flex-start">
                  <DashText
                    size="$bodySm"
                    color="$textSubdued"
                    dashColor="$textDisabled"
                    dashThickness={0.5}
                    tooltip={intl.formatMessage({
                      id: ETranslations.perp_est_liq_price_tooltip,
                    })}
                    tooltipTitle={intl.formatMessage({
                      id: ETranslations.perp_est_liq_price,
                    })}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_est_liq_price,
                    })}
                  </DashText>
                  <SizableText size="$bodySm" color="$text">
                    {sideStats.long.liquidationPriceBN
                      ? `$${formatPriceToSignificantDigits(
                          sideStats.long.liquidationPriceBN,
                          szDecimals,
                        )}`
                      : '--'}
                  </SizableText>
                </XStack>
              </YStack>
            ) : null}
          </YStack>
          <YStack flex={1} flexBasis={0} minWidth={0} gap="$2">
            {actionPinned ? null : shortButton}
            {!isSpot ? (
              <YStack gap="$1.5">
                <XStack gap="$2" justifyContent="flex-end">
                  <DashText
                    size="$bodySm"
                    color="$textSubdued"
                    dashColor="$textDisabled"
                    dashThickness={0.5}
                    tooltip={intl.formatMessage({
                      id: ETranslations.perp_trade_margin_required,
                    })}
                    tooltipTitle={intl.formatMessage({
                      id: ETranslations.perp_cost,
                    })}
                  >
                    {intl.formatMessage({ id: ETranslations.perp_cost })}
                  </DashText>
                  <SizableText size="$bodySm" color="$text">
                    {sideStats.short.marginRequiredBN.gt(0)
                      ? `$${sideStats.short.marginRequiredBN.toFixed(
                          2,
                          BigNumber.ROUND_DOWN,
                        )}`
                      : '$0.00'}
                  </SizableText>
                </XStack>
                <XStack gap="$2" justifyContent="flex-end">
                  <DashText
                    size="$bodySm"
                    color="$textSubdued"
                    dashColor="$textDisabled"
                    dashThickness={0.5}
                    tooltip={intl.formatMessage({
                      id: ETranslations.perp_est_liq_price_tooltip,
                    })}
                    tooltipTitle={intl.formatMessage({
                      id: ETranslations.perp_est_liq_price,
                    })}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_est_liq_price,
                    })}
                  </DashText>
                  <SizableText size="$bodySm" color="$text">
                    {sideStats.short.liquidationPriceBN
                      ? `$${formatPriceToSignificantDigits(
                          sideStats.short.liquidationPriceBN,
                          szDecimals,
                        )}`
                      : '--'}
                  </SizableText>
                </XStack>
              </YStack>
            ) : null}
          </YStack>
        </XStack>
      ) : null}
    </YStack>
  );

  return (
    <PerpKeyboardAwareDialogContent
      keypadAction={isSpot ? undefined : keypadAction}
    >
      {renderForm}
    </PerpKeyboardAwareDialogContent>
  );
}

// symbol/price are snapshotted at open; LimitOrderForm closes and the confirm
// step re-asserts the live coin still matches, so a later active-asset switch
// cannot submit a stale ticket against another coin.
// Dialog title with the order-type info icon (reuses the panel's OrderTypeInfoButton).
function LimitOrderDialogTitle({ title }: { title: string }) {
  const intl = useIntl();
  const media = useMedia();
  return (
    <XStack alignItems="center" gap="$1.5">
      <Dialog.Title>{title}</Dialog.Title>
      <OrderTypeInfoButton
        description={intl.formatMessage({
          id: ETranslations.perp_order_type_limit_desc__desc,
        })}
        helpUrl={ORDER_TYPE_HELP_CENTER_URL}
        isMobile={!media.gtMd}
      />
    </XStack>
  );
}

export function showLimitOrderDialog({
  sourcePage,
  symbol,
  price,
  displayPair,
  displayCoin,
  intl,
}: {
  sourcePage?: IOverlayPageScope;
  symbol: string;
  price: string;
  displayPair?: string;
  displayCoin?: string;
  intl: IntlShape;
}) {
  const { hostKey, ownerKey } = sourcePage ?? {};
  if (!hostKey || !ownerKey) {
    throw new OneKeyLocalError('Limit order requires a source page');
  }
  const displayName = displayPair ?? parseDexCoin(symbol).displayName;
  const titleText = `${intl.formatMessage({
    id: ETranslations.perp_trade_limit,
  })} · ${displayName}`;
  const dialogInstance = Dialog.show({
    // No `title` here: the custom Dialog.Header below supplies the single header
    // (title + info button); the default BasicDialogHeader renders it + close.
    renderContent: (
      <OverlayPageHostScope hostKey={hostKey}>
        <OverlayPageOwnerScope ownerKey={ownerKey}>
          <Dialog.Header>
            <LimitOrderDialogTitle title={titleText} />
          </Dialog.Header>
          <PerpsAccountSelectorProviderMirror>
            <PerpsProviderMirror>
              <LimitOrderForm
                sourcePage={{ hostKey, ownerKey }}
                symbol={symbol}
                seededPrice={price}
                displayCoin={displayCoin}
                onClose={() => {
                  void dialogInstance.close();
                }}
              />
            </PerpsProviderMirror>
          </PerpsAccountSelectorProviderMirror>
        </OverlayPageOwnerScope>
      </OverlayPageHostScope>
    ),
    contentContainerProps: PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS,
    showFooter: false,
    onClose: () => {
      void dialogInstance.close();
    },
  });

  return dialogInstance;
}
