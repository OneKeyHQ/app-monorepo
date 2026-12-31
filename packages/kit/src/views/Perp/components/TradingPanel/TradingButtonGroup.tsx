import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import type { MutableRefObject } from 'react';

import { useOverlayPageScope } from '@onekeyfe/react-native-native-overlay';
import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import {
  Button,
  DashText,
  NumberSizeableText,
  Popover,
  SizableText,
  Toast,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import {
  type IActiveTradeInstrument,
  type ITradingFormData,
  type ITradingFormEmptySizeParams,
  useActiveTradeInstrumentAtom,
  useHyperliquidActions,
  usePerpsActivePositionAtom,
  useTradingFormAtom,
  useTradingFormEmptySizeParams,
  useTradingFormOrderPriceParams,
  useTradingFormSide,
  useTradingLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  perpsActiveAccountStatusAtom,
  perpsNetworkStatusAtom,
  perpsWebSocketReadyStateAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountEnableTradingModeAtom,
  usePerpsActiveAccountStatusAtom,
  usePerpsActiveAssetAtom,
  usePerpsCommonConfigPersistAtom,
  usePerpsCustomSettingsAtom,
  usePerpsTradingPreferencesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  TPerpLocalInvalidReason,
  TPerpTradeOrderType,
  TPerpTradePriceMode,
  TPerpTradeValidationState,
} from '@onekeyhq/shared/src/logger/scopes/perp/type';
import {
  SCALE_ORDER_MAX_COUNT,
  SCALE_ORDER_MIN_COUNT,
  buildScaleOrderLegs,
  getReduceOnlyOrderGuardError,
  getReduceOnlyPositionSnapshotError,
  getScaleOrderSizeSkew,
  normalizeScaleOrderCount,
  validateScaleOrderLegs,
} from '@onekeyhq/shared/src/utils/hyperliquidScaleOrderUtils';
import {
  TWAP_MAX_DURATION_MINUTES,
  TWAP_MIN_DURATION_MINUTES,
  formatTwapMinimumOrderNotional,
  formatTwapPriceForOrder,
  getTwapStopPriceErrorKey,
  getTwapTriggerAbove,
  isTwapStopPriceValid,
  isTwapTotalNotionalValid,
  isValidTwapDuration,
} from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import {
  getSpotTokenDisplayName,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import {
  EPerpsSizeInputMode,
  ETriggerOrderType,
} from '@onekeyhq/shared/types/hyperliquid/types';

import {
  useOrderConfirmWithMarketDataFreshness,
  usePerpsOrderFormMarketDataFreshness,
} from '../../hooks';
import { useGetAggressiveLimitPriceWarning } from '../../hooks/useAggressiveLimitPriceWarning';
import {
  type IEnableTradingWithDepositFallbackResult,
  useConfirmHyperliquidTerms,
  useFirstDepositAction,
  useRequestEnableTradingWithDepositFallback,
} from '../../hooks/useEnableTradingWithDepositFallback';
import { useLiquidationPrice } from '../../hooks/useLiquidationPrice';
import {
  usePreloadPerpsUnifoldDepositModals,
  useShowDepositWithdrawModal,
} from '../../hooks/useShowDepositWithdrawModal';
import { useTradingCalculationsForSide } from '../../hooks/useTradingCalculationsForSide';
import { useTradingPrice } from '../../hooks/useTradingPrice';
import { useTwapReferencePrice } from '../../hooks/useTwapReferencePrice';
import { PerpTestIDs } from '../../testIDs';
import {
  getPerpsAccountKey,
  shouldPreserveColdStartButtonVisualState,
} from '../../utils/accountScopedData';
import { shouldShowOrderConfirm } from '../../utils/aggressiveLimitPrice';
import {
  getEnableTradingDialogConfirmDecision,
  shouldShowPerpsFirstDepositPrompt,
} from '../../utils/enableTradingDialogConfirm';
import { isBelowMinimumOrderValue } from '../../utils/minimumOrderGuard';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../../utils/mobileLayoutTrace';
import {
  type IPerpsMarketDataFreshness,
  PERPS_MARKET_DATA_GRACE_MS,
  PERPS_MARKET_DATA_STALE_MS,
  getPerpsMarketDataBlockedMessageIds,
  getPerpsMarketDataFreshness,
  isPerpsOrderFormDataOfInstrument,
  shouldBlockPerpsTradingForMarketData,
  withPerpsMarketOfInstrument,
} from '../../utils/perpsMarketDataFreshness';
import {
  type IPerpsOrderPanelEnableTradingMode,
  getPerpsOrderPanelActivationReview,
  getPerpsOrderPanelPostEnableTradingResult,
  shouldBlockPerpsOrderPanelPreEnableTradingForMargin,
  shouldDisablePerpsOrderPanelTradingButton,
  shouldDisablePerpsOrderPanelTradingButtonForAccountLoading,
  shouldSkipPerpsOrderPanelComputedSizeValidation,
} from '../../utils/perpsOrderPanelEnableTrading';
import { getScaleOrderValidationErrorMessage } from '../../utils/scaleOrderValidation';
import { getTradingButtonStyleValues } from '../../utils/styleUtils';

import { PerpsFirstDepositPromptCard } from './components/PerpsFirstDepositPromptCard';
import {
  type ISizeInputMinimumOrderAction,
  ManualOrderInputContext,
  getMinimumOrderToastActionProps,
} from './inputs/SizeInput';
import { showEnableTradingStepsDialog } from './modals/EnableTradingStepsDialog';
import { showOrderConfirmDialog } from './modals/OrderConfirmModal';

import type { IUseOrderConfirmReturn } from '../../hooks/useOrderConfirm';
import type { LayoutChangeEvent } from 'react-native';

interface ITradingButtonGroupProps {
  isMobile: boolean;
  isLiveStatusPending?: boolean;
  enableTradingModeOverride?: IPerpsOrderPanelEnableTradingMode;
  onRequestSizeInputFocus?: () => void;
  minimumOrderActionRef?: MutableRefObject<
    ISizeInputMinimumOrderAction | undefined
  >;
}

// A wallet change can remove this group before it renders the next account.
function useShouldIgnoreAccountResult(accountKey: string | undefined) {
  const currentKey = useRef<string | null | undefined>(accountKey);
  useLayoutEffect(() => {
    currentKey.current = accountKey;
    return () => {
      currentKey.current = null;
    };
  }, [accountKey]);
  return useCallback(() => currentKey.current !== accountKey, [accountKey]);
}

function IpRestrictedSingleButton({ isMobile }: { isMobile: boolean }) {
  const intl = useIntl();

  return (
    <YStack {...(!isMobile && { mt: '$4' })}>
      <Button
        testID="perp-ip-restricted-button"
        size="medium"
        disabled
        childrenAsText={false}
        borderRadius="$full"
        variant="secondary"
        disabledStyle={{ opacity: 1 }}
        h={isMobile ? 46 : 44}
        iconAfter="LockOutline"
        iconColor="$iconSubdued"
      >
        <SizableText
          size={isMobile ? '$bodySmMedium' : '$bodyMdMedium'}
          color="$textSubdued"
        >
          {intl.formatMessage({
            id: ETranslations.trading_unavailable__action,
          })}
        </SizableText>
      </Button>
    </YStack>
  );
}

interface ISideButtonProps {
  side: 'long' | 'short';
  isMobile: boolean;
  isLiveStatusPending?: boolean;
  enableTradingModeOverride?: IPerpsOrderPanelEnableTradingMode;
  marketDataFreshness: IPerpsMarketDataFreshness;
  handleConfirm: IUseOrderConfirmReturn['handleConfirm'];
  onRequestSizeInputFocus?: () => void;
  minimumOrderActionRef?: MutableRefObject<
    ISizeInputMinimumOrderAction | undefined
  >;
  justifyContent?:
    | 'flex-start'
    | 'flex-end'
    | 'center'
    | 'space-between'
    | 'space-around'
    | 'space-evenly'
    | undefined;
}

const PERPS_WEBSOCKET_OPEN_READY_STATE = 1;
const noopHandleConfirm: ISideButtonProps['handleConfirm'] = async () =>
  undefined;

function hasPerpsOrderSizeInput(
  formData: Pick<ITradingFormData, 'sizeInputMode' | 'size' | 'sizePercent'>,
) {
  if (formData.sizeInputMode === EPerpsSizeInputMode.SLIDER) {
    return (formData.sizePercent ?? 0) > 0;
  }
  return Boolean(formData.size?.trim());
}

function shouldUseEmptySizeTradingButtons(
  formData: ITradingFormEmptySizeParams,
) {
  const isAlgoOrderMode =
    formData.orderMode === 'scale' || formData.orderMode === 'twap';
  return (
    formData.orderMode !== 'trigger' &&
    !isAlgoOrderMode &&
    !formData.bboPriceMode &&
    !hasPerpsOrderSizeInput(formData)
  );
}

// As the atoms hold it when the order is pressed, the market included: its
// data is the order's only while it is on the page's token.
async function getLatestPerpsMarketDataFreshness(
  instrument: IActiveTradeInstrument,
) {
  const [networkStatus, readyState, isDataOfInstrument] = await Promise.all([
    perpsNetworkStatusAtom.get(),
    perpsWebSocketReadyStateAtom.get(),
    isPerpsOrderFormDataOfInstrument(instrument),
  ]);

  return withPerpsMarketOfInstrument(
    getPerpsMarketDataFreshness({
      isWebSocketConnected:
        readyState?.readyState === PERPS_WEBSOCKET_OPEN_READY_STATE,
      networkConnected: networkStatus?.connected,
      lastMessageAt: networkStatus?.lastMessageAt ?? null,
      staleMs: PERPS_MARKET_DATA_STALE_MS + PERPS_MARKET_DATA_GRACE_MS,
    }),
    isDataOfInstrument,
  );
}

// Est. Liq price isolated into its own leaf: it owns the price-driven
// `useLiquidationPrice` subscription, so a price tick re-renders ONLY this
// text node instead of the whole side button. Value is debounced (~10Hz).
const EstLiqPriceLeaf = memo(
  ({
    side,
    size,
    textSize = '$bodySmMedium',
  }: {
    side: 'long' | 'short';
    size: BigNumber;
    textSize?: '$bodySmMedium' | '$bodyXsMedium';
  }) => {
    const liquidationPrice = useDebounce(
      useLiquidationPrice({ side, size }),
      100,
    );
    if (liquidationPrice) {
      return (
        <NumberSizeableText
          size={textSize}
          fontFamily="$body"
          color="$text"
          formatter="price"
          formatterOptions={{ currency: '$' }}
        >
          {liquidationPrice.toNumber()}
        </NumberSizeableText>
      );
    }
    return (
      <SizableText size={textSize} fontFamily="$body" color="$text">
        --
      </SizableText>
    );
  },
);
EstLiqPriceLeaf.displayName = 'EstLiqPriceLeaf';

function getPerpSideButtonStyles(isLong: boolean) {
  const styles = getTradingButtonStyleValues(isLong ? 'long' : 'short');
  return styles;
}

function getPerpTradeButtonState({
  canTrade,
  activatedOk,
}: {
  canTrade: boolean;
  activatedOk?: boolean;
}) {
  if (canTrade) {
    return 'readyToTrade' as const;
  }
  if (activatedOk === false) {
    return 'depositRequired' as const;
  }
  return 'enableTrading' as const;
}

type IPerpTradeAnalyticsFormData = Pick<
  ITradingFormData,
  'orderMode' | 'type'
> &
  Partial<
    Pick<
      ITradingFormData,
      | 'bboPriceMode'
      | 'hasTpsl'
      | 'limitTif'
      | 'reduceOnly'
      | 'scaleReduceOnly'
      | 'scaleTif'
      | 'triggerOrderType'
      | 'triggerReduceOnly'
      | 'twapReduceOnly'
    >
  >;

function getPerpTradeOrderType(
  formData: IPerpTradeAnalyticsFormData,
): TPerpTradeOrderType {
  if (formData.orderMode === 'trigger') {
    return formData.triggerOrderType === ETriggerOrderType.TRIGGER_LIMIT
      ? 'triggerLimit'
      : 'triggerMarket';
  }
  if (formData.orderMode === 'scale') {
    return 'scale';
  }
  if (formData.orderMode === 'twap') {
    return 'twap';
  }
  return formData.type;
}

function getPerpTradePriceMode(
  formData: IPerpTradeAnalyticsFormData,
): TPerpTradePriceMode {
  if (
    formData.orderMode === 'standard' &&
    formData.type === 'limit' &&
    formData.bboPriceMode
  ) {
    return formData.bboPriceMode.type === 'counterparty'
      ? 'bboCounterparty'
      : 'bboQueue';
  }
  if (
    formData.orderMode === 'twap' ||
    (formData.orderMode === 'standard' && formData.type === 'market') ||
    (formData.orderMode === 'trigger' &&
      formData.triggerOrderType !== ETriggerOrderType.TRIGGER_LIMIT)
  ) {
    return 'market';
  }
  return 'manualLimit';
}

function getPerpTradeReduceOnly(
  formData: IPerpTradeAnalyticsFormData,
): boolean | undefined {
  if (formData.orderMode === 'trigger') {
    return formData.triggerReduceOnly;
  }
  if (formData.orderMode === 'scale') {
    return formData.scaleReduceOnly;
  }
  if (formData.orderMode === 'twap') {
    return formData.twapReduceOnly;
  }
  return formData.reduceOnly;
}

function getPerpTradeTif(
  formData: IPerpTradeAnalyticsFormData,
): string | undefined {
  if (formData.orderMode === 'scale') {
    return formData.scaleTif;
  }
  if (formData.orderMode === 'standard' && formData.type === 'limit') {
    return formData.limitTif;
  }
  return undefined;
}

function logPerpTradeButtonClick({
  side,
  canTrade,
  activatedOk,
  validationState,
  localInvalidReason,
  formData,
  symbol,
  leverage,
  orderValue,
}: {
  side: 'long' | 'short';
  canTrade: boolean;
  activatedOk?: boolean;
  validationState: TPerpTradeValidationState;
  localInvalidReason?: TPerpLocalInvalidReason;
  formData: IPerpTradeAnalyticsFormData;
  symbol: string;
  leverage?: number;
  orderValue?: BigNumber;
}) {
  defaultLogger.perp.common.perpTradeButtonClick({
    tradingUiMode: 'pro',
    side,
    isTradingEnabled: canTrade,
    buttonState: getPerpTradeButtonState({ canTrade, activatedOk }),
    validationState,
    ...(localInvalidReason ? { localInvalidReason } : {}),
    symbol,
    orderType: getPerpTradeOrderType(formData),
    priceMode: getPerpTradePriceMode(formData),
    reduceOnly: getPerpTradeReduceOnly(formData),
    hasTpsl: formData.orderMode === 'standard' ? formData.hasTpsl : undefined,
    tif: getPerpTradeTif(formData),
    leverage:
      typeof leverage === 'number' && Number.isFinite(leverage) && leverage > 0
        ? leverage
        : undefined,
    orderValue:
      orderValue?.isFinite() && orderValue.gt(0)
        ? orderValue.toNumber()
        : undefined,
  });
}

function SideButtonInternal({
  side,
  isMobile,
  isLiveStatusPending = false,
  enableTradingModeOverride,
  marketDataFreshness,
  handleConfirm,
  onRequestSizeInputFocus,
  minimumOrderActionRef,
  justifyContent = 'flex-start',
}: ISideButtonProps) {
  const intl = useIntl();
  const sourcePage = useOverlayPageScope();
  const actions = useHyperliquidActions();
  const layoutRef = useRef<IPerpsMobileLayoutTraceRect | undefined>(undefined);
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [enableTradingMode] = usePerpsActiveAccountEnableTradingModeAtom();
  const effectiveEnableTradingMode =
    enableTradingModeOverride ?? enableTradingMode;
  const [perpsAccountLoading] = usePerpsAccountLoadingInfoAtom();
  const [perpsCustomSettings] = usePerpsCustomSettingsAtom();
  const [formData] = useTradingFormAtom();
  const manualInput = useContext(ManualOrderInputContext);
  const [tradingPreferences] = usePerpsTradingPreferencesAtom();
  const [activeTradeInstrumentForMode] = useActiveTradeInstrumentAtom();
  const tradingMode = activeTradeInstrumentForMode.mode;
  const isSpot = tradingMode === 'spot';
  // SizeInput already collapses 'margin' → 'usd' in spot to keep the input
  // box consistent. Mirror that here so secondary text and minimum-order
  // hints stay aligned with what the user actually sees.
  const resolvedSizeInputUnit =
    isSpot && tradingPreferences.sizeInputUnit === 'margin'
      ? 'usd'
      : tradingPreferences.sizeInputUnit;
  const [activeAsset] = usePerpsActiveAssetAtom();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const orderContextKey = useMemo(
    () =>
      [
        tradingMode,
        activeTradeInstrument.mode,
        activeTradeInstrument.assetId ?? '',
        activeAsset?.coin ?? '',
      ].join(':'),
    [
      activeAsset?.coin,
      activeTradeInstrument.assetId,
      activeTradeInstrument.mode,
      tradingMode,
    ],
  );
  const [activePositionsValue] = usePerpsActivePositionAtom();

  const [isSubmitting] = useTradingLoadingAtom();
  const { midPriceBN } = useTradingPrice({
    allowSpotMarkPriceFallback: formData.orderMode !== 'twap',
  });
  const getAggressiveLimitPriceWarning = useGetAggressiveLimitPriceWarning();
  const {
    sizePriceBN: twapReferencePriceBN,
    markPriceBN: twapTriggerReferencePriceBN,
  } = useTwapReferencePrice({
    midPriceBN,
    enabled: formData.orderMode === 'twap',
  });
  const shouldBlockForMarketData =
    shouldBlockPerpsTradingForMarketData(marketDataFreshness);
  const confirmHyperliquidTerms = useConfirmHyperliquidTerms();
  const requestEnableTradingWithDepositFallback =
    useRequestEnableTradingWithDepositFallback();
  const { showDepositWithdrawModal, isDepositDisabled } =
    useShowDepositWithdrawModal('tradingPanel');
  const shouldIgnoreEnableTradingResult = useShouldIgnoreAccountResult(
    getPerpsAccountKey(perpsAccount),
  );
  const handleDepositFromToast = useCallback(() => {
    if (!shouldIgnoreEnableTradingResult()) {
      void showDepositWithdrawModal('deposit');
    }
  }, [shouldIgnoreEnableTradingResult, showDepositWithdrawModal]);
  const showNoEnoughMarginToast = useCallback(
    (latestIsSpot: boolean) => {
      Toast.error({
        title: intl.formatMessage({
          id: latestIsSpot
            ? ETranslations.dexmarket_insufficient_balance
            : ETranslations.perp_insufficient_margin__title,
        }),
        actions: {
          testID: PerpTestIDs.MarginToastDepositButton,
          variant: 'primary',
          disabled: isDepositDisabled,
          label: intl.formatMessage({ id: ETranslations.perp_trade_deposit }),
          onPress: handleDepositFromToast,
        },
        actionsAlign: 'left',
        toastId: `perp-no-enough-margin-${latestIsSpot ? 'spot' : 'perp'}`,
      });
    },
    [handleDepositFromToast, intl, isDepositDisabled],
  );
  // handleConfirmRef: always points to the latest handleConfirm so that
  // after an async await we use fresh formData, not a stale closure.
  const handleConfirmRef = useRef(handleConfirm);
  handleConfirmRef.current = handleConfirm;

  const szDecimals = useMemo(() => {
    if (isSpot && activeTradeInstrument.mode === 'spot') {
      return activeTradeInstrument.universe?.baseSzDecimals ?? 2;
    }
    return activeAsset?.universe?.szDecimals ?? 2;
  }, [isSpot, activeTradeInstrument, activeAsset?.universe?.szDecimals]);

  const calculations = useTradingCalculationsForSide(side);
  const {
    computedSizeForSide,
    orderValue,
    marginRequired: marginRequiredRaw,
    isNoEnoughMargin,
    effectivePriceBN,
    priceError,
    leverage,
  } = calculations;

  const marginRequired = useDebounce(marginRequiredRaw, 100);

  const isMinimumOrderNotMetForSide = useMemo(
    () => isBelowMinimumOrderValue(orderValue),
    [orderValue],
  );

  const isAccountLoading = useMemo<boolean>(() => {
    return (
      perpsAccountLoading.enableTradingLoading ||
      perpsAccountLoading.selectAccountLoading
    );
  }, [
    perpsAccountLoading.enableTradingLoading,
    perpsAccountLoading.selectAccountLoading,
  ]);

  const isServerActionDisabled = useMemo(
    () =>
      Boolean(
        perpConfigCommon?.disablePerpActionPerp ||
        perpConfigCommon?.ipDisablePerp,
      ),
    [perpConfigCommon?.disablePerpActionPerp, perpConfigCommon?.ipDisablePerp],
  );

  const shouldAutoEnableTrading = useMemo(
    () =>
      !perpsAccountStatus.canTrade &&
      effectiveEnableTradingMode.canAutoEnableInOrderPanel,
    [
      effectiveEnableTradingMode.canAutoEnableInOrderPanel,
      perpsAccountStatus.canTrade,
    ],
  );

  const shouldShowEnableTradingDialog = useMemo(
    () =>
      !perpsAccountStatus.canTrade &&
      effectiveEnableTradingMode.requiresExplicitEnableTrading,
    [
      effectiveEnableTradingMode.requiresExplicitEnableTrading,
      perpsAccountStatus.canTrade,
    ],
  );

  const shouldEnableTradingBeforeOrder =
    shouldAutoEnableTrading || shouldShowEnableTradingDialog;

  const isTradingStatusDisabled = useMemo(
    () => !perpsAccountStatus.canTrade && !shouldEnableTradingBeforeOrder,
    [perpsAccountStatus.canTrade, shouldEnableTradingBeforeOrder],
  );

  const shouldDisableForAccountLoading = useMemo(
    () =>
      shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
        selectAccountLoading: perpsAccountLoading.selectAccountLoading,
        enableTradingLoading: perpsAccountLoading.enableTradingLoading,
        enableTradingTriggered: perpsAccountLoading.enableTradingTriggered,
        enableTradingStatusPending:
          perpsAccountLoading.enableTradingStatusPending,
        isLiveStatusPending,
      }),
    [
      isLiveStatusPending,
      perpsAccountLoading.enableTradingLoading,
      perpsAccountLoading.enableTradingTriggered,
      perpsAccountLoading.enableTradingStatusPending,
      perpsAccountLoading.selectAccountLoading,
    ],
  );
  const hasNonColdStartDisabledReason = useMemo(
    () =>
      Boolean(
        (!perpsAccountStatus.canTrade && !shouldEnableTradingBeforeOrder) ||
        isSubmitting ||
        priceError === 'bbo_unavailable' ||
        isServerActionDisabled,
      ),
    [
      perpsAccountStatus.canTrade,
      isServerActionDisabled,
      isSubmitting,
      priceError,
      shouldEnableTradingBeforeOrder,
    ],
  );

  const shouldPreserveDisabledButtonStyle =
    isSubmitting ||
    shouldPreserveColdStartButtonVisualState({
      isLiveStatusPending,
      hasNonColdStartDisabledReason,
    });
  const buttonDisabled = useMemo(() => {
    return shouldDisablePerpsOrderPanelTradingButton({
      isTradingStatusDisabled,
      shouldEnableTradingBeforeOrder,
      isNoEnoughMargin,
      isAccountLoading: shouldDisableForAccountLoading,
      isSubmitting,
      hasBboPriceError: priceError === 'bbo_unavailable',
      isServerActionDisabled,
    });
  }, [
    isTradingStatusDisabled,
    shouldEnableTradingBeforeOrder,
    isNoEnoughMargin,
    shouldDisableForAccountLoading,
    isSubmitting,
    priceError,
    isServerActionDisabled,
  ]);

  const buttonSecondaryText = useMemo(() => {
    if (isMobile && formData.orderMode === 'scale') {
      return null;
    }

    if (orderValue.isZero() || !orderValue.isFinite()) return null;

    if (resolvedSizeInputUnit === 'usd') {
      const usdValue = orderValue
        .decimalPlaces(2, BigNumber.ROUND_DOWN)
        .toFixed(2);
      return `≈ $${usdValue || '0.00'}`;
    }

    const sizeValue = computedSizeForSide
      .decimalPlaces(szDecimals, BigNumber.ROUND_DOWN)
      .toFixed(szDecimals);
    const displayName = (() => {
      if (isSpot && activeTradeInstrument.mode === 'spot') {
        const u = activeTradeInstrument.universe;
        return u ? getSpotTokenDisplayName(u.displayName || u.baseName) : '';
      }
      const symbol = activeAsset?.coin || '';
      return symbol ? parseDexCoin(symbol).displayName : '';
    })();
    return `${sizeValue} ${displayName}`;
  }, [
    formData.orderMode,
    isMobile,
    orderValue,
    resolvedSizeInputUnit,
    computedSizeForSide,
    szDecimals,
    isSpot,
    activeTradeInstrument,
    activeAsset?.coin,
  ]);

  const hasOrderValue = useMemo(
    () => orderValue.isFinite() && !orderValue.isZero(),
    [orderValue],
  );

  const spotTradeSymbol = useMemo(() => {
    if (!isSpot || activeTradeInstrument.mode !== 'spot') {
      return '';
    }
    const u = activeTradeInstrument.universe;
    if (!u) return '';
    return getSpotTokenDisplayName(u.displayName || u.baseName);
  }, [activeTradeInstrument, isSpot]);

  const buttonText = useMemo(() => {
    if (formData.orderMode === 'scale') {
      return side === 'long'
        ? intl.formatMessage({
            id: ETranslations.perp_preview_buy__action,
          })
        : intl.formatMessage({
            id: ETranslations.perp_preview_sell__action,
          });
    }
    if (priceError === 'bbo_unavailable' && !shouldEnableTradingBeforeOrder)
      return intl.formatMessage({
        id: ETranslations.Perps_BBO_unavailable,
      });
    if (perpConfigCommon?.disablePerpActionPerp)
      return intl.formatMessage({
        id: ETranslations.perp_button_disable_perp,
      });
    if (isSpot) {
      if (!spotTradeSymbol) {
        return side === 'long'
          ? intl.formatMessage({
              id: ETranslations.dexmarket_details_transactions_buy,
            })
          : intl.formatMessage({
              id: ETranslations.dexmarket_details_transactions_sell,
            });
      }
      return side === 'long'
        ? intl.formatMessage(
            {
              id: ETranslations.dexmarket_buy_token_default,
            },
            { TokenName: spotTradeSymbol },
          )
        : intl.formatMessage(
            {
              id: ETranslations.dexmarket_sell_token_default,
            },
            { TokenName: spotTradeSymbol },
          );
    }
    return side === 'long'
      ? intl.formatMessage({ id: ETranslations.perp_trade_long })
      : intl.formatMessage({ id: ETranslations.perp_trade_short });
  }, [
    priceError,
    formData.orderMode,
    isSpot,
    side,
    spotTradeSymbol,
    intl,
    perpConfigCommon?.disablePerpActionPerp,
    shouldEnableTradingBeforeOrder,
  ]);

  const isLong = side === 'long';
  const isTriggerMode = formData.orderMode === 'trigger';
  const isScaleMode = formData.orderMode === 'scale';
  const isTwapMode = formData.orderMode === 'twap';
  const shouldShowCostAndLiqPrice = !isSpot && !isScaleMode && !isTwapMode;
  const latestOrderPanelStateRef = useRef({
    activeAsset,
    activePositionsValue,
    activeTradeInstrument,
    computedSizeForSide,
    maxPositionSize: calculations.maxPositionSize,
    isPerpMarginInsufficient: calculations.isPerpMarginInsufficient,
    effectivePriceBN,
    formData,
    isMinimumOrderNotMetForSide,
    isNoEnoughMargin,
    isSpot,
    isScaleMode,
    isTriggerMode,
    isTwapMode,
    leverage,
    marketDataFreshness,
    midPriceBN,
    orderContextKey,
    orderValue,
    perpsAccount,
    perpsCustomSettings,
    priceError,
    resolvedSizeInputUnit,
    side,
    shouldBlockForMarketData,
    szDecimals,
    twapReferencePriceBN,
    twapTriggerReferencePriceBN,
  });
  latestOrderPanelStateRef.current = {
    activeAsset,
    activePositionsValue,
    activeTradeInstrument,
    computedSizeForSide,
    maxPositionSize: calculations.maxPositionSize,
    isPerpMarginInsufficient: calculations.isPerpMarginInsufficient,
    effectivePriceBN,
    formData,
    isMinimumOrderNotMetForSide,
    isNoEnoughMargin,
    isSpot,
    isScaleMode,
    isTriggerMode,
    isTwapMode,
    leverage,
    marketDataFreshness,
    midPriceBN,
    orderContextKey,
    orderValue,
    perpsAccount,
    perpsCustomSettings,
    priceError,
    resolvedSizeInputUnit,
    side,
    shouldBlockForMarketData,
    szDecimals,
    twapReferencePriceBN,
    twapTriggerReferencePriceBN,
  };

  type ILatestOrderPanelState = typeof latestOrderPanelStateRef.current;

  const validateOrderPanelState = useCallback(
    ({
      orderPanelState,
      validationSide,
      shouldValidateBboPriceError,
    }: {
      orderPanelState: ILatestOrderPanelState;
      validationSide: 'long' | 'short';
      shouldValidateBboPriceError: boolean;
    }) => {
      const {
        computedSizeForSide: latestComputedSizeForSide,
        effectivePriceBN: latestEffectivePriceBN,
        formData: latestFormData,
        isMinimumOrderNotMetForSide: latestIsMinimumOrderNotMetForSide,
        isNoEnoughMargin: latestIsNoEnoughMargin,
        isSpot: latestIsSpot,
        isScaleMode: latestIsScaleMode,
        isTriggerMode: latestIsTriggerMode,
        isTwapMode: latestIsTwapMode,
        midPriceBN: latestMidPriceBN,
        marketDataFreshness: latestMarketDataFreshness,
        priceError: latestPriceError,
        shouldBlockForMarketData: latestShouldBlockForMarketData,
        szDecimals: latestSzDecimals,
        twapReferencePriceBN: latestTwapReferencePriceBN,
        twapTriggerReferencePriceBN: latestTwapTriggerReferencePriceBN,
      } = orderPanelState;

      if (
        shouldValidateBboPriceError &&
        latestPriceError === 'bbo_unavailable'
      ) {
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.Perps_BBO_unavailable,
          }),
        });
        return 'bboUnavailable' as const;
      }

      if (latestShouldBlockForMarketData) {
        const blocked = getPerpsMarketDataBlockedMessageIds(
          latestMarketDataFreshness,
        );
        Toast.error({
          title: intl.formatMessage({ id: blocked.title }),
          message: blocked.message
            ? intl.formatMessage({ id: blocked.message })
            : undefined,
        });
        return 'marketDataUnavailable' as const;
      }

      if (latestIsTriggerMode && latestFormData.triggerOrderType) {
        const tp = latestFormData.triggerPrice?.trim();
        if (!tp || new BigNumber(tp).lte(0)) {
          Toast.message({
            title: intl.formatMessage({
              id: ETranslations.perps_input_trigger_price,
            }),
          });
          return 'invalidTriggerPrice' as const;
        }
        const isLimitTrigger =
          latestFormData.triggerOrderType === ETriggerOrderType.TRIGGER_LIMIT;
        if (isLimitTrigger) {
          const ep = latestFormData.executionPrice?.trim();
          if (!ep || new BigNumber(ep).lte(0)) {
            Toast.message({
              title: intl.formatMessage({
                id: ETranslations.perp_trade_price_place_holder,
              }),
            });
            return 'invalidLimitPrice' as const;
          }
        }
        if (!latestMidPriceBN.isFinite() || latestMidPriceBN.lte(0)) {
          Toast.error({ title: 'Market price unavailable, please try again' });
          return 'marketDataUnavailable' as const;
        }
        if (new BigNumber(tp).eq(latestMidPriceBN)) {
          Toast.error({
            title: 'Trigger price must differ from current price',
          });
          return 'invalidTriggerPrice' as const;
        }
      }

      if (
        !latestIsTriggerMode &&
        !latestIsScaleMode &&
        !latestIsTwapMode &&
        latestFormData.type === 'limit' &&
        (!latestFormData.price || latestFormData.price.trim() === '')
      ) {
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.perp_trade_price_place_holder,
          }),
        });
        return 'missingLimitPrice' as const;
      }

      if (latestIsScaleMode) {
        const lowerPrice = new BigNumber(latestFormData.scaleLowerPrice ?? 0);
        const upperPrice = new BigNumber(latestFormData.scaleUpperPrice ?? 0);
        if (
          !lowerPrice.isFinite() ||
          lowerPrice.lte(0) ||
          !upperPrice.isFinite() ||
          upperPrice.lte(0)
        ) {
          Toast.message({
            title: intl.formatMessage({
              id: ETranslations.perp_scale_price_range_required__msg,
            }),
          });
          return 'invalidScaleConfig' as const;
        }
        if (lowerPrice.eq(upperPrice)) {
          Toast.message({
            title: intl.formatMessage({
              id: ETranslations.perp_scale_price_range_same__msg,
            }),
          });
          return 'invalidScaleConfig' as const;
        }
        const orderCount = normalizeScaleOrderCount(
          latestFormData.scaleOrderCount ?? 0,
        );
        if (
          orderCount < SCALE_ORDER_MIN_COUNT ||
          orderCount > SCALE_ORDER_MAX_COUNT
        ) {
          Toast.message({
            title: intl.formatMessage(
              {
                id: ETranslations.perp_scale_order_count_range__msg,
              },
              {
                min: SCALE_ORDER_MIN_COUNT,
                max: SCALE_ORDER_MAX_COUNT,
              },
            ),
          });
          return 'invalidScaleConfig' as const;
        }
      }

      let twapTriggerAbove: boolean | undefined;
      if (latestIsTwapMode) {
        const duration = Number(latestFormData.twapDurationMinutes ?? 0);
        if (!isValidTwapDuration(duration)) {
          Toast.message({
            title: intl.formatMessage(
              { id: ETranslations.perp_twap_duration_range__msg },
              {
                min: TWAP_MIN_DURATION_MINUTES,
                max: TWAP_MAX_DURATION_MINUTES,
              },
            ),
          });
          return 'invalidTwapConfig' as const;
        }
        const rawTriggerPrice = latestFormData.twapTriggerPrice?.trim();
        const rawStopPrice = latestFormData.twapStopPrice?.trim();
        if (
          !latestTwapReferencePriceBN.isFinite() ||
          latestTwapReferencePriceBN.lte(0) ||
          ((rawTriggerPrice || rawStopPrice) &&
            (!latestTwapTriggerReferencePriceBN.isFinite() ||
              latestTwapTriggerReferencePriceBN.lte(0)))
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.provider_unavailable,
            }),
          });
          return 'marketDataUnavailable' as const;
        }
        const triggerPrice = formatTwapPriceForOrder({
          price: rawTriggerPrice,
          szDecimals: latestSzDecimals,
          assetType: latestIsSpot ? 'spot' : 'perp',
        });
        if (triggerPrice) {
          twapTriggerAbove = getTwapTriggerAbove({
            triggerPrice,
            markPrice: latestTwapTriggerReferencePriceBN,
          });
        }
        if (rawTriggerPrice && twapTriggerAbove === undefined) {
          Toast.message({
            title: intl.formatMessage({
              id: ETranslations.perps_input_trigger_price,
            }),
          });
          return 'invalidTwapConfig' as const;
        }
        const stopPrice = formatTwapPriceForOrder({
          price: rawStopPrice,
          szDecimals: latestSzDecimals,
          assetType: latestIsSpot ? 'spot' : 'perp',
        });
        if (
          rawStopPrice &&
          (!stopPrice ||
            !isTwapStopPriceValid({
              isBuy: validationSide === 'long',
              stopPrice,
              referencePrice: latestTwapTriggerReferencePriceBN,
              triggerPrice,
            }))
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: getTwapStopPriceErrorKey({
                isBuy: validationSide === 'long',
                triggerPrice,
              }),
            }),
          });
          return 'invalidTwapConfig' as const;
        }
      }

      const isSliderMode = latestFormData.sizeInputMode === 'slider';
      if (latestIsTwapMode) {
        if (
          !isTwapTotalNotionalValid({
            size: latestComputedSizeForSide,
            price: latestTwapReferencePriceBN,
            szDecimals: latestSzDecimals,
          })
        ) {
          const minimumOrderAction = minimumOrderActionRef?.current;
          Toast.message({
            title: minimumOrderAction
              ? intl.formatMessage(
                  { id: ETranslations.perp_size_least },
                  { amount: minimumOrderAction.amountLabel },
                )
              : intl.formatMessage(
                  { id: ETranslations.perp_twap_min_order_notional__msg },
                  {
                    amount: formatTwapMinimumOrderNotional({
                      price: latestTwapReferencePriceBN,
                      szDecimals: latestSzDecimals,
                    }),
                  },
                ),
            ...getMinimumOrderToastActionProps(
              minimumOrderAction,
              intl.formatMessage({
                id: ETranslations.fill_minimum_amount__action,
              }),
            ),
          });
          onRequestSizeInputFocus?.();
          return 'invalidTwapConfig' as const;
        }
      }

      const hasSizeEmpty = isSliderMode
        ? !latestFormData.sizePercent || latestFormData.sizePercent <= 0
        : !latestFormData.size || latestFormData.size.trim() === '';
      const shouldSkipComputedSizeValidation =
        shouldSkipPerpsOrderPanelComputedSizeValidation({
          shouldValidateBboPriceError,
          hasBboPriceError: latestPriceError === 'bbo_unavailable',
        });
      if (
        hasSizeEmpty ||
        (!shouldSkipComputedSizeValidation &&
          (!latestComputedSizeForSide.gt(0) ||
            latestIsMinimumOrderNotMetForSide))
      ) {
        const minimumOrderAction = minimumOrderActionRef?.current;
        Toast.message({
          title: intl.formatMessage(
            { id: ETranslations.perp_order_size_small },
            { amount: minimumOrderAction?.amountLabel ?? '$10' },
          ),
          ...getMinimumOrderToastActionProps(
            minimumOrderAction,
            intl.formatMessage({
              id: ETranslations.fill_minimum_amount__action,
            }),
          ),
        });
        onRequestSizeInputFocus?.();
        return hasSizeEmpty
          ? ('emptySize' as const)
          : ('minimumOrderNotMet' as const);
      }

      if (latestIsNoEnoughMargin) {
        showNoEnoughMarginToast(latestIsSpot);
        return 'insufficientMargin' as const;
      }

      if (latestIsScaleMode) {
        const legs = buildScaleOrderLegs({
          totalSize: latestComputedSizeForSide.toFixed(),
          lowerPrice: latestFormData.scaleLowerPrice ?? '',
          upperPrice: latestFormData.scaleUpperPrice ?? '',
          orderCount: normalizeScaleOrderCount(
            latestFormData.scaleOrderCount ?? 0,
          ),
          szDecimals: latestSzDecimals,
          side: validationSide,
          sizeSkew: getScaleOrderSizeSkew(latestFormData.scaleSizeDistribution),
          assetType: latestIsSpot ? 'spot' : 'perp',
        });
        const validation = validateScaleOrderLegs({ legs });
        if (!validation.isValid) {
          Toast.message({
            title: getScaleOrderValidationErrorMessage({
              intl,
              validation,
              fallback: 'Invalid scale order',
            }),
          });
          return 'invalidScaleConfig' as const;
        }
      }

      const tpValue = latestFormData.tpValue?.trim();
      const slValue = latestFormData.slValue?.trim();
      const hasTpValue = Boolean(tpValue);
      const hasSlValue = Boolean(slValue);

      if (
        !latestIsTriggerMode &&
        !latestIsScaleMode &&
        !latestIsTwapMode &&
        latestFormData.hasTpsl &&
        (hasTpValue || hasSlValue)
      ) {
        let tpTriggerPrice: BigNumber | null = null;
        let slTriggerPrice: BigNumber | null = null;

        if (hasTpValue && tpValue) {
          if (latestFormData.tpType === 'price') {
            tpTriggerPrice = new BigNumber(tpValue);
          } else {
            const percent = new BigNumber(tpValue);
            if (percent.isFinite()) {
              const percentChange = latestEffectivePriceBN
                .multipliedBy(percent)
                .dividedBy(100);
              tpTriggerPrice =
                validationSide === 'long'
                  ? latestEffectivePriceBN.plus(percentChange)
                  : latestEffectivePriceBN.minus(percentChange);
            }
          }
        }

        if (hasSlValue && slValue) {
          if (latestFormData.slType === 'price') {
            slTriggerPrice = new BigNumber(slValue);
          } else {
            const percent = new BigNumber(slValue);
            if (percent.isFinite()) {
              const percentChange = latestEffectivePriceBN
                .multipliedBy(percent)
                .dividedBy(100);
              slTriggerPrice =
                validationSide === 'long'
                  ? latestEffectivePriceBN.minus(percentChange)
                  : latestEffectivePriceBN.plus(percentChange);
            }
          }
        }

        if (
          hasTpValue &&
          tpTriggerPrice &&
          tpTriggerPrice.isFinite() &&
          latestEffectivePriceBN.gt(0)
        ) {
          if (
            validationSide === 'long' &&
            tpTriggerPrice.lte(latestEffectivePriceBN)
          ) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.perp_invaild_tp_sl,
              }),
              message: intl.formatMessage({
                id: ETranslations.perp_invaild_tp_desc_1,
              }),
            });
            return 'invalidTpsl' as const;
          }
          if (
            validationSide === 'short' &&
            tpTriggerPrice.gte(latestEffectivePriceBN)
          ) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.perp_invaild_tp_sl,
              }),
              message: intl.formatMessage({
                id: ETranslations.perp_invaild_tp_desc_2,
              }),
            });
            return 'invalidTpsl' as const;
          }
        }

        if (
          hasSlValue &&
          slTriggerPrice &&
          slTriggerPrice.isFinite() &&
          latestEffectivePriceBN.gt(0)
        ) {
          if (
            validationSide === 'long' &&
            slTriggerPrice.gte(latestEffectivePriceBN)
          ) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.perp_invaild_tp_sl,
              }),
              message: intl.formatMessage({
                id: ETranslations.perp_invaild_sl_desc_1,
              }),
            });
            return 'invalidTpsl' as const;
          }
          if (
            validationSide === 'short' &&
            slTriggerPrice.lte(latestEffectivePriceBN)
          ) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.perp_invaild_tp_sl,
              }),
              message: intl.formatMessage({
                id: ETranslations.perp_invaild_sl_desc_2,
              }),
            });
            return 'invalidTpsl' as const;
          }
        }
      }

      return { twapTriggerAbove };
    },
    [
      intl,
      minimumOrderActionRef,
      onRequestSizeInputFocus,
      showNoEnoughMarginToast,
    ],
  );

  const requestOrderPanelEnableTrading = useCallback(
    async ({
      beforeDeposit,
      shouldIgnoreResult,
      showLoadingToast,
    }: {
      beforeDeposit?: () => void;
      shouldIgnoreResult: () => boolean;
      showLoadingToast: boolean;
    }): Promise<IEnableTradingWithDepositFallbackResult> => {
      const stopResult: IEnableTradingWithDepositFallbackResult = {
        shouldContinue: false,
        status: undefined,
      };
      if (shouldShowEnableTradingDialog) {
        // The dialog must reflect a fresh account-status snapshot; the
        // background enable flow revalidates immediately and can otherwise
        // require more signatures than the stale UI predicted.
        try {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-call
          await backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus();
        } catch (error) {
          errorToastUtils.toastIfError(error);
          return stopResult;
        }
        const latestPerpsAccountStatus =
          (await perpsActiveAccountStatusAtom.get()) ?? perpsAccountStatus;
        if (shouldIgnoreResult()) {
          return stopResult;
        }
        const confirmDecision = getEnableTradingDialogConfirmDecision(
          latestPerpsAccountStatus,
        );
        if (confirmDecision === 'continue') {
          return {
            shouldContinue: true,
            status: latestPerpsAccountStatus,
          };
        }
        if (confirmDecision === 'deposit') {
          beforeDeposit?.();
          await showDepositWithdrawModal('deposit');
          return stopResult;
        }
        const result = await showEnableTradingStepsDialog({
          accountStatus: latestPerpsAccountStatus,
          onConfirm: async ({ closeDialog, signing }) => {
            if (shouldIgnoreResult()) {
              return stopResult;
            }
            const didAcceptTerms = await confirmHyperliquidTerms();
            if (!didAcceptTerms || shouldIgnoreResult()) {
              return stopResult;
            }
            return requestEnableTradingWithDepositFallback({
              signing,
              beforeDeposit: () => {
                closeDialog();
                beforeDeposit?.();
              },
              shouldIgnoreResult,
            });
          },
        });
        return result ?? stopResult;
      }

      const didAcceptTerms = await confirmHyperliquidTerms();
      if (!didAcceptTerms || shouldIgnoreResult()) {
        return stopResult;
      }

      const loadingToast = showLoadingToast
        ? Toast.loading({
            title: intl.formatMessage({
              id: ETranslations.perp_trade_button_enable_trading,
            }),
            duration: Infinity,
          })
        : undefined;
      try {
        return await requestEnableTradingWithDepositFallback({
          beforeDeposit,
          shouldIgnoreResult,
        });
      } finally {
        loadingToast?.close();
      }
    },
    [
      confirmHyperliquidTerms,
      intl,
      perpsAccountStatus,
      requestEnableTradingWithDepositFallback,
      showDepositWithdrawModal,
      shouldShowEnableTradingDialog,
    ],
  );

  const buttonStyles = getPerpSideButtonStyles(isLong);
  const labelColor = buttonStyles.textColor;

  const handlePress = useDebouncedCallback(
    async (): Promise<void> => {
      if (!shouldEnableTradingBeforeOrder && !perpsAccountStatus.canTrade) {
        return;
      }

      const logTradeClick = ({
        orderPanelState,
        validationState,
        localInvalidReason,
      }: {
        orderPanelState: ILatestOrderPanelState;
        validationState: TPerpTradeValidationState;
        localInvalidReason?: TPerpLocalInvalidReason;
      }) => {
        if (orderPanelState.isSpot) {
          return;
        }
        logPerpTradeButtonClick({
          side,
          canTrade: Boolean(perpsAccountStatus.canTrade),
          activatedOk: perpsAccountStatus.details?.activatedOk,
          validationState,
          localInvalidReason,
          formData: orderPanelState.formData,
          symbol: orderPanelState.activeTradeInstrument.coin,
          leverage: orderPanelState.leverage,
          orderValue: orderPanelState.orderValue,
        });
      };

      const preEnableOrderPanelState = latestOrderPanelStateRef.current;
      const inputAtPress = manualInput?.current;
      if (
        preEnableOrderPanelState.isTwapMode &&
        preEnableOrderPanelState.formData.side !== side &&
        preEnableOrderPanelState.formData.twapStopPrice?.trim()
      ) {
        // Keep the price protection while the user reviews the opposite side.
        actions.current.updateTradingForm({
          side,
          size: '',
          sizePercent: 0,
          sizeInputMode: EPerpsSizeInputMode.MANUAL,
          twapStopPrice: preEnableOrderPanelState.formData.twapStopPrice,
        });
        Toast.message({
          title: intl.formatMessage({
            id:
              side === 'long'
                ? ETranslations.perp_scale_upper_price_placeholder__desc
                : ETranslations.perp_scale_lower_price_placeholder__desc,
          }),
        });
        return;
      }
      let hasLoggedDeferredClick = false;
      let insufficientMargin = false;

      if (shouldEnableTradingBeforeOrder) {
        const isDepositRequired =
          perpsAccountStatus.details?.activatedOk === false;
        if (
          shouldBlockPerpsOrderPanelPreEnableTradingForMargin({
            shouldEnableTradingBeforeOrder,
            isNoEnoughMargin: preEnableOrderPanelState.isNoEnoughMargin,
            isDepositRequired,
          })
        ) {
          logTradeClick({
            orderPanelState: preEnableOrderPanelState,
            validationState: 'invalid',
            localInvalidReason: 'insufficientMargin',
          });
          showNoEnoughMarginToast(preEnableOrderPanelState.isSpot);
          return;
        }

        logTradeClick({
          orderPanelState: preEnableOrderPanelState,
          validationState: 'deferred',
        });
        hasLoggedDeferredClick = !preEnableOrderPanelState.isSpot;

        const enableTradingSide = side;
        const enableTradingOrderContextKey =
          preEnableOrderPanelState.orderContextKey;

        // Enable trading MUST run before the order confirm dialog: the order
        // panel first resolves the trading-enabled state (auto-enable or the
        // hardware steps dialog), then shows the order confirmation. Do not
        // defer this into the confirm dialog's pre-confirm hook.
        const result = await requestOrderPanelEnableTrading({
          shouldIgnoreResult: shouldIgnoreEnableTradingResult,
          showLoadingToast: shouldAutoEnableTrading,
        });
        const postEnableState = latestOrderPanelStateRef.current;
        const postEnableTradingResult =
          getPerpsOrderPanelPostEnableTradingResult({
            enableTradingShouldContinue: result?.shouldContinue,
            shouldIgnoreEnableTradingResult: shouldIgnoreEnableTradingResult(),
            isOrderContextChanged:
              postEnableState.side !== enableTradingSide ||
              postEnableState.orderContextKey !== enableTradingOrderContextKey,
            isNoEnoughMargin: postEnableState.isNoEnoughMargin,
          });
        if (postEnableTradingResult === 'stop') {
          return;
        }
        insufficientMargin = postEnableTradingResult === 'noEnoughMargin';
      }

      // Validate the order only AFTER trading is enabled (matching the
      // original flow): a not-yet-enabled account has no margin/leverage data
      // yet, so computedSizeForSide is 0 and a pre-enable size check would
      // wrongly raise the "minimum $10" toast and swallow the enable-trading
      // dialog. Running validation here covers both the just-enabled path and
      // accounts that can already trade.
      let submitState = latestOrderPanelStateRef.current;
      const aggressiveLimitPriceWarning = getAggressiveLimitPriceWarning({
        formData: submitState.formData,
        side,
        price: submitState.effectivePriceBN.toFixed(),
      });
      const showConfirmation = shouldShowOrderConfirm({
        skipOrderConfirm: submitState.perpsCustomSettings.skipOrderConfirm,
        aggressiveLimitPriceWarning,
      });
      const review =
        shouldEnableTradingBeforeOrder && !showConfirmation
          ? getPerpsOrderPanelActivationReview(
              { ...preEnableOrderPanelState, manualInput: inputAtPress },
              { ...submitState, manualInput: manualInput?.current },
              !submitState.isSpot &&
                Boolean(getPerpTradeReduceOnly(submitState.formData)),
            )
          : undefined;
      if (review?.manualSize !== undefined) {
        const size = new BigNumber(review.manualSize);
        const value = size.multipliedBy(submitState.effectivePriceBN);
        insufficientMargin = submitState.isPerpMarginInsufficient(size);
        submitState = {
          ...submitState,
          formData: { ...submitState.formData, size: review.manualSize },
          computedSizeForSide: size,
          orderValue: value,
          isMinimumOrderNotMetForSide: isBelowMinimumOrderValue(value),
          isNoEnoughMargin: insufficientMargin,
        };
      }
      if (insufficientMargin) {
        showNoEnoughMarginToast(submitState.isSpot);
        return;
      }
      if (review?.blocked) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.target_market_data_changed__msg,
          }),
        });
        return;
      }
      // A tick during activation can bring a reviewed order above the
      // minimum, but should not invalidate one that already met it.
      // TWAP always checks the latest reference price.
      const validationState =
        review?.reviewedSize === undefined
          ? submitState
          : {
              ...submitState,
              computedSizeForSide: preEnableOrderPanelState.computedSizeForSide,
              isMinimumOrderNotMetForSide:
                (submitState.isTwapMode ||
                  preEnableOrderPanelState.isMinimumOrderNotMetForSide) &&
                isBelowMinimumOrderValue(
                  preEnableOrderPanelState.computedSizeForSide.multipliedBy(
                    submitState.isTwapMode
                      ? submitState.twapReferencePriceBN
                      : submitState.effectivePriceBN,
                  ),
                ),
            };
      const validation = validateOrderPanelState({
        orderPanelState: validationState,
        validationSide: side,
        shouldValidateBboPriceError: true,
      });
      if (typeof validation === 'string') {
        if (!hasLoggedDeferredClick) {
          logTradeClick({
            orderPanelState: validationState,
            validationState: 'invalid',
            localInvalidReason: validation,
          });
        }
        return;
      }
      const reduceOnly =
        !submitState.isSpot &&
        ((submitState.isScaleMode && submitState.formData.scaleReduceOnly) ||
          (submitState.isTwapMode && submitState.formData.twapReduceOnly));
      if (reduceOnly) {
        const snapshotError = getReduceOnlyPositionSnapshotError({
          reduceOnly,
          accountAddress: submitState.perpsAccount?.accountAddress,
          positionsAccountAddress:
            submitState.activePositionsValue.accountAddress,
        });
        if (snapshotError) {
          if (!hasLoggedDeferredClick) {
            logTradeClick({
              orderPanelState: submitState,
              validationState: 'invalid',
              localInvalidReason: 'invalidReduceOnly',
            });
          }
          Toast.message({ title: snapshotError });
          return;
        }
        const position = submitState.activePositionsValue.activePositions.find(
          (pos) => pos.position.coin === submitState.activeTradeInstrument.coin,
        )?.position;
        const reduceOnlyError = getReduceOnlyOrderGuardError({
          reduceOnly,
          side,
          size: validationState.computedSizeForSide,
          positionSize: position?.szi,
          missingPositionMessage: submitState.isTwapMode
            ? intl.formatMessage({
                id: ETranslations.perp_twap_reduce_only_opposite_position_required__msg,
              })
            : intl.formatMessage({
                id: ETranslations.perp_scale_reduce_only_opposite_position_required__msg,
              }),
          exceedsPositionMessage: submitState.isTwapMode
            ? intl.formatMessage({
                id: ETranslations.perp_twap_reduce_only_size_exceeds_position__msg,
              })
            : intl.formatMessage({
                id: ETranslations.perp_scale_reduce_only_size_exceeds_position__msg,
              }),
        });
        if (reduceOnlyError) {
          if (!hasLoggedDeferredClick) {
            logTradeClick({
              orderPanelState: submitState,
              validationState: 'invalid',
              localInvalidReason: 'invalidReduceOnly',
            });
          }
          Toast.message({ title: reduceOnlyError });
          return;
        }
      }

      if (!hasLoggedDeferredClick) {
        logTradeClick({
          orderPanelState: submitState,
          validationState: 'valid',
        });
      }

      if (showConfirmation) {
        showOrderConfirmDialog({
          sourcePage,
          overrideSide: side,
          expectedTwapTriggerAbove: validation.twapTriggerAbove,
          expectedAccountAddress:
            submitState.perpsAccount?.accountAddress ?? undefined,
          intl,
          aggressiveLimitPriceWarning,
        });
      } else {
        void handleConfirmRef.current(
          side,
          review?.manualSize ?? review?.reviewedSize,
        );
      }
    },
    1000,
    {
      leading: true,
      trailing: false,
    },
  );
  useEffect(() => {
    if (!isMobile) {
      return;
    }
    tracePerpsMobileLayout('tradingButton.side.state', {
      side,
      isSpot,
      canTrade: perpsAccountStatus.canTrade,
      buttonDisabled,
      isAccountLoading,
      isLiveStatusPending,
      enableTradingLoading: perpsAccountLoading.enableTradingLoading,
      enableTradingTriggered: perpsAccountLoading.enableTradingTriggered,
      enableTradingStatusPending:
        perpsAccountLoading.enableTradingStatusPending,
      selectAccountLoading: perpsAccountLoading.selectAccountLoading,
      isNoEnoughMargin,
      priceError,
      hasSecondaryText: Boolean(buttonSecondaryText),
      hasOrderValue,
      disablePerpAction: Boolean(perpConfigCommon?.disablePerpActionPerp),
      ipDisablePerp: Boolean(perpConfigCommon?.ipDisablePerp),
      marketDataFreshness: marketDataFreshness.reason,
    });
  }, [
    buttonDisabled,
    buttonSecondaryText,
    hasOrderValue,
    isAccountLoading,
    isLiveStatusPending,
    isMobile,
    isNoEnoughMargin,
    isSpot,
    perpConfigCommon?.disablePerpActionPerp,
    perpConfigCommon?.ipDisablePerp,
    perpsAccountLoading.enableTradingLoading,
    perpsAccountLoading.enableTradingTriggered,
    perpsAccountLoading.enableTradingStatusPending,
    perpsAccountLoading.selectAccountLoading,
    perpsAccountStatus.canTrade,
    priceError,
    side,
    marketDataFreshness.reason,
  ]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (!isMobile) {
        return;
      }
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (isPerpsMobileLayoutTraceRectChanged(layoutRef.current, rect)) {
        tracePerpsMobileLayout('tradingButton.side.layout', {
          rect,
          side,
          isSpot,
          buttonDisabled,
          isAccountLoading,
          isLiveStatusPending,
          hasSecondaryText: Boolean(buttonSecondaryText),
        });
        layoutRef.current = rect;
      }
    },
    [
      buttonDisabled,
      buttonSecondaryText,
      isAccountLoading,
      isLiveStatusPending,
      isMobile,
      isSpot,
      side,
    ],
  );
  const desktopCostTooltipContent = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.perp_trade_margin_tooltip,
      }),
    [intl],
  );
  const desktopCostTooltipTrigger = useMemo(
    () => (
      <DashText
        size="$bodyXs"
        color="$textSubdued"
        cursor="default"
        dashThickness={0.5}
      >
        {intl.formatMessage({
          id: ETranslations.perp_cost,
        })}
      </DashText>
    ),
    [intl],
  );
  const desktopLiqPriceTooltipContent = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.perp_est_liq_price_tooltip,
      }),
    [intl],
  );
  const desktopLiqPriceTooltipTrigger = useMemo(
    () => (
      <DashText
        size="$bodyXs"
        color="$textSubdued"
        cursor="default"
        dashThickness={0.5}
      >
        {intl.formatMessage({
          id: ETranslations.perp_est_liq_price,
        })}
      </DashText>
    ),
    [intl],
  );
  const actionButton = (() => {
    return (
      <Button
        testID={isLong ? PerpTestIDs.LongButton : PerpTestIDs.ShortButton}
        size="medium"
        childrenAsText={false}
        borderRadius={isMobile ? '$5' : '$4'}
        bg={buttonStyles.bg}
        hoverStyle={!buttonDisabled ? { bg: buttonStyles.hoverBg } : undefined}
        pressStyle={!buttonDisabled ? { bg: buttonStyles.pressBg } : undefined}
        disabled={buttonDisabled}
        disabledStyle={
          shouldPreserveDisabledButtonStyle
            ? { opacity: 1, bg: buttonStyles.bg }
            : undefined
        }
        opacity={shouldPreserveDisabledButtonStyle ? 1 : undefined}
        onPress={handlePress}
        h={isMobile ? 42 : 36}
        py={!orderValue.isZero() && orderValue.isFinite() ? '$0.5' : undefined}
      >
        <YStack alignItems="center" gap={isMobile ? 0 : 2}>
          <SizableText
            size={isMobile ? '$headingSm' : '$bodyMdMedium'}
            lineHeight={isMobile ? 20 : 18}
            color={labelColor}
            numberOfLines={1}
          >
            {buttonText}
          </SizableText>

          {buttonSecondaryText ? (
            <SizableText
              size={isMobile ? '$bodySmMedium' : '$bodyXs'}
              color={labelColor}
              opacity={isMobile ? 1 : 0.8}
              lineHeight={isMobile ? 16 : 11}
              numberOfLines={1}
            >
              {buttonSecondaryText}
            </SizableText>
          ) : null}
        </YStack>
      </Button>
    );
  })();

  if (isMobile) {
    return (
      <YStack gap="$2" flex={1} onLayout={handleLayout}>
        {shouldShowCostAndLiqPrice ? (
          <YStack gap="$1.5">
            {/* <XStack justifyContent="space-between">
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.perp_trade_order_value })}
          </SizableText>
          <NumberSizeableText
            size="$bodySm"
            color="$text"
            formatter="value"
            formatterOptions={{ currency: '$' }}
          >
            {orderValue.toNumber()}
          </NumberSizeableText>
        </XStack> */}

            <XStack justifyContent="space-between">
              <DashText
                size="$bodySm"
                color="$textSubdued"
                dashThickness={0.3}
                tooltip={intl.formatMessage({
                  id: ETranslations.perp_trade_margin_tooltip,
                })}
                tooltipDisplayMode="popover"
                tooltipTitle={intl.formatMessage({
                  id: ETranslations.perp_trade_margin_required,
                })}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_cost,
                })}
              </DashText>

              <NumberSizeableText
                size="$bodySmMedium"
                fontFamily="$body"
                color="$text"
                formatter="value"
                formatterOptions={{ currency: '$' }}
              >
                {marginRequired.toNumber()}
              </NumberSizeableText>
            </XStack>

            <XStack justifyContent="space-between">
              <DashText
                size="$bodySm"
                color="$textSubdued"
                dashThickness={0.5}
                tooltip={intl.formatMessage({
                  id: ETranslations.perp_est_liq_price_tooltip,
                })}
                tooltipDisplayMode="popover"
                tooltipTitle={intl.formatMessage({
                  id: ETranslations.perp_est_liq_price,
                })}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_est_liq_price,
                })}
              </DashText>

              <EstLiqPriceLeaf side={side} size={computedSizeForSide} />
            </XStack>
          </YStack>
        ) : null}

        {actionButton}
      </YStack>
    );
  }
  return (
    <YStack gap="$2" flex={1} minWidth={0} onLayout={handleLayout}>
      {actionButton}
      {shouldShowCostAndLiqPrice ? (
        <YStack gap="$1.5">
          {/* <XStack justifyContent="space-between">
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.perp_trade_order_value })}
            </SizableText>
            <NumberSizeableText
              size="$bodySmMedium"
              fontFamily="$body"
              color="$text"
              formatter="value"
              formatterOptions={{ currency: '$' }}
            >
              {orderValue.toNumber()}
            </NumberSizeableText>
          </XStack> */}

          <XStack
            gap="$2"
            rowGap="$1"
            flexWrap="wrap"
            justifyContent={justifyContent}
          >
            <Tooltip
              placement="top"
              triggerAsChild="except-style"
              renderContent={desktopCostTooltipContent}
              renderTrigger={desktopCostTooltipTrigger}
            />

            <NumberSizeableText
              size="$bodyXs"
              color="$text"
              maxWidth="100%"
              textAlign={isLong ? 'left' : 'right'}
              formatter="value"
              formatterOptions={{ currency: '$' }}
            >
              {marginRequired.toNumber()}
            </NumberSizeableText>
          </XStack>

          <XStack
            gap="$2"
            rowGap="$1"
            flexWrap="wrap"
            justifyContent={justifyContent}
          >
            <Tooltip
              placement="top"
              triggerAsChild="except-style"
              renderContent={desktopLiqPriceTooltipContent}
              renderTrigger={desktopLiqPriceTooltipTrigger}
            />

            <EstLiqPriceLeaf
              side={side}
              size={computedSizeForSide}
              textSize="$bodyXsMedium"
            />
          </XStack>
        </YStack>
      ) : null}
    </YStack>
  );
}

const SideButtonLive = memo(SideButtonInternal);

function EmptySizeSideButton({
  side,
  isMobile,
  isLiveStatusPending = false,
  enableTradingModeOverride,
  onRequestSizeInputFocus,
  minimumOrderActionRef,
  justifyContent = 'flex-start',
}: Omit<ISideButtonProps, 'handleConfirm' | 'marketDataFreshness'>) {
  const intl = useIntl();
  const layoutRef = useRef<IPerpsMobileLayoutTraceRect | undefined>(undefined);
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [enableTradingMode] = usePerpsActiveAccountEnableTradingModeAtom();
  const effectiveEnableTradingMode =
    enableTradingModeOverride ?? enableTradingMode;
  const [perpsAccountLoading] = usePerpsAccountLoadingInfoAtom();
  const formData = useTradingFormOrderPriceParams();
  const [activeTradeInstrumentForMode] = useActiveTradeInstrumentAtom();
  const tradingMode = activeTradeInstrumentForMode.mode;
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [isSubmitting] = useTradingLoadingAtom();
  const isSpot = tradingMode === 'spot';
  const isLong = side === 'long';
  const confirmHyperliquidTerms = useConfirmHyperliquidTerms();
  const requestEnableTradingWithDepositFallback =
    useRequestEnableTradingWithDepositFallback();
  const { showDepositWithdrawModal } =
    useShowDepositWithdrawModal('tradingPanel');
  const shouldIgnoreEnableTradingResult = useShouldIgnoreAccountResult(
    getPerpsAccountKey(perpsAccount),
  );
  const isAccountLoading =
    perpsAccountLoading.enableTradingLoading ||
    perpsAccountLoading.selectAccountLoading;
  const shouldAutoEnableTrading =
    !perpsAccountStatus.canTrade &&
    effectiveEnableTradingMode.canAutoEnableInOrderPanel;
  const shouldShowEnableTradingDialog =
    !perpsAccountStatus.canTrade &&
    effectiveEnableTradingMode.requiresExplicitEnableTrading;
  const shouldEnableTradingBeforeOrder =
    shouldAutoEnableTrading || shouldShowEnableTradingDialog;
  const isServerActionDisabled = Boolean(
    perpConfigCommon?.disablePerpActionPerp || perpConfigCommon?.ipDisablePerp,
  );
  const hasNonColdStartDisabledReason =
    isSubmitting ||
    isServerActionDisabled ||
    (!shouldEnableTradingBeforeOrder && !perpsAccountStatus.canTrade);
  const shouldDisableForAccountLoading =
    shouldDisablePerpsOrderPanelTradingButtonForAccountLoading({
      selectAccountLoading: perpsAccountLoading.selectAccountLoading,
      enableTradingLoading: perpsAccountLoading.enableTradingLoading,
      enableTradingTriggered: perpsAccountLoading.enableTradingTriggered,
      enableTradingStatusPending:
        perpsAccountLoading.enableTradingStatusPending,
      isLiveStatusPending,
    });
  const shouldPreserveAccountLoadingButtonVisualState =
    shouldDisableForAccountLoading &&
    !perpsAccountLoading.enableTradingTriggered &&
    !hasNonColdStartDisabledReason;
  const buttonDisabled =
    isLiveStatusPending ||
    shouldDisableForAccountLoading ||
    isSubmitting ||
    isServerActionDisabled ||
    (!shouldEnableTradingBeforeOrder && !perpsAccountStatus.canTrade);
  const shouldPreserveDisabledButtonStyle =
    isSubmitting ||
    shouldPreserveAccountLoadingButtonVisualState ||
    shouldPreserveColdStartButtonVisualState({
      isLiveStatusPending,
      hasNonColdStartDisabledReason,
    });

  const spotTradeSymbol = useMemo(() => {
    if (!isSpot || activeTradeInstrument.mode !== 'spot') {
      return '';
    }
    const u = activeTradeInstrument.universe;
    if (!u) return '';
    return getSpotTokenDisplayName(u.displayName || u.baseName);
  }, [activeTradeInstrument, isSpot]);

  const buttonText = useMemo(() => {
    if (perpConfigCommon?.disablePerpActionPerp)
      return intl.formatMessage({
        id: ETranslations.perp_button_disable_perp,
      });
    if (isSpot) {
      if (!spotTradeSymbol) {
        return side === 'long'
          ? intl.formatMessage({
              id: ETranslations.dexmarket_details_transactions_buy,
            })
          : intl.formatMessage({
              id: ETranslations.dexmarket_details_transactions_sell,
            });
      }
      return side === 'long'
        ? intl.formatMessage(
            {
              id: ETranslations.dexmarket_buy_token_default,
            },
            { TokenName: spotTradeSymbol },
          )
        : intl.formatMessage(
            {
              id: ETranslations.dexmarket_sell_token_default,
            },
            { TokenName: spotTradeSymbol },
          );
    }
    return side === 'long'
      ? intl.formatMessage({ id: ETranslations.perp_trade_long })
      : intl.formatMessage({ id: ETranslations.perp_trade_short });
  }, [
    intl,
    isSpot,
    perpConfigCommon?.disablePerpActionPerp,
    side,
    spotTradeSymbol,
  ]);

  const buttonStyles = getPerpSideButtonStyles(isLong);
  const labelColor = buttonStyles.textColor;

  const requestEmptySizeEnableTrading = useCallback(
    async ({
      beforeDeposit,
      shouldIgnoreResult,
      showLoadingToast,
    }: {
      beforeDeposit?: () => void;
      shouldIgnoreResult: () => boolean;
      showLoadingToast: boolean;
    }): Promise<IEnableTradingWithDepositFallbackResult> => {
      const stopResult: IEnableTradingWithDepositFallbackResult = {
        shouldContinue: false,
        status: undefined,
      };
      if (shouldShowEnableTradingDialog) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-call
          await backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus();
        } catch (error) {
          errorToastUtils.toastIfError(error);
          return stopResult;
        }
        const latestPerpsAccountStatus =
          (await perpsActiveAccountStatusAtom.get()) ?? perpsAccountStatus;
        if (shouldIgnoreResult()) {
          return stopResult;
        }
        const confirmDecision = getEnableTradingDialogConfirmDecision(
          latestPerpsAccountStatus,
        );
        if (confirmDecision === 'continue') {
          return {
            shouldContinue: true,
            status: latestPerpsAccountStatus,
          };
        }
        if (confirmDecision === 'deposit') {
          beforeDeposit?.();
          await showDepositWithdrawModal('deposit');
          return stopResult;
        }
        const result = await showEnableTradingStepsDialog({
          accountStatus: latestPerpsAccountStatus,
          onConfirm: async ({ closeDialog, signing }) => {
            if (shouldIgnoreResult()) {
              return stopResult;
            }
            const didAcceptTerms = await confirmHyperliquidTerms();
            if (!didAcceptTerms || shouldIgnoreResult()) {
              return stopResult;
            }
            return requestEnableTradingWithDepositFallback({
              signing,
              beforeDeposit: () => {
                closeDialog();
                beforeDeposit?.();
              },
              shouldIgnoreResult,
            });
          },
        });
        return result ?? stopResult;
      }

      const didAcceptTerms = await confirmHyperliquidTerms();
      if (!didAcceptTerms || shouldIgnoreResult()) {
        return stopResult;
      }

      const loadingToast = showLoadingToast
        ? Toast.loading({
            title: intl.formatMessage({
              id: ETranslations.perp_trade_button_enable_trading,
            }),
            duration: Infinity,
          })
        : undefined;
      try {
        return await requestEnableTradingWithDepositFallback({
          beforeDeposit,
          shouldIgnoreResult,
        });
      } finally {
        loadingToast?.close();
      }
    },
    [
      confirmHyperliquidTerms,
      intl,
      perpsAccountStatus,
      requestEnableTradingWithDepositFallback,
      shouldShowEnableTradingDialog,
      showDepositWithdrawModal,
    ],
  );

  const handlePress = useDebouncedCallback(
    async (): Promise<void> => {
      if (!shouldEnableTradingBeforeOrder && !perpsAccountStatus.canTrade) {
        return;
      }

      let hasLoggedDeferredClick = false;
      if (!isSpot && shouldEnableTradingBeforeOrder) {
        logPerpTradeButtonClick({
          side,
          canTrade: Boolean(perpsAccountStatus.canTrade),
          activatedOk: perpsAccountStatus.details?.activatedOk,
          validationState: 'deferred',
          formData,
          symbol: activeTradeInstrument.coin,
        });
        hasLoggedDeferredClick = true;
      }

      if (shouldEnableTradingBeforeOrder) {
        const result = await requestEmptySizeEnableTrading({
          shouldIgnoreResult: shouldIgnoreEnableTradingResult,
          showLoadingToast: shouldAutoEnableTrading,
        });
        if (!result?.shouldContinue || shouldIgnoreEnableTradingResult()) {
          return;
        }
      }

      const marketDataFreshness = await getLatestPerpsMarketDataFreshness(
        activeTradeInstrument,
      );
      const shouldBlockForMarketData =
        shouldBlockPerpsTradingForMarketData(marketDataFreshness);

      if (shouldBlockForMarketData) {
        if (!isSpot && !hasLoggedDeferredClick) {
          logPerpTradeButtonClick({
            side,
            canTrade: Boolean(perpsAccountStatus.canTrade),
            activatedOk: perpsAccountStatus.details?.activatedOk,
            validationState: 'invalid',
            localInvalidReason: 'marketDataUnavailable',
            formData,
            symbol: activeTradeInstrument.coin,
          });
        }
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

      if (
        formData.type === 'limit' &&
        (!formData.price || formData.price.trim() === '')
      ) {
        if (!isSpot && !hasLoggedDeferredClick) {
          logPerpTradeButtonClick({
            side,
            canTrade: Boolean(perpsAccountStatus.canTrade),
            activatedOk: perpsAccountStatus.details?.activatedOk,
            validationState: 'invalid',
            localInvalidReason: 'missingLimitPrice',
            formData,
            symbol: activeTradeInstrument.coin,
          });
        }
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.perp_trade_price_place_holder,
          }),
        });
        return;
      }

      if (!isSpot && !hasLoggedDeferredClick) {
        logPerpTradeButtonClick({
          side,
          canTrade: Boolean(perpsAccountStatus.canTrade),
          activatedOk: perpsAccountStatus.details?.activatedOk,
          validationState: 'invalid',
          localInvalidReason: 'emptySize',
          formData,
          symbol: activeTradeInstrument.coin,
        });
      }
      const minimumOrderAction = minimumOrderActionRef?.current;
      Toast.message({
        title: intl.formatMessage(
          { id: ETranslations.perp_order_size_small },
          { amount: minimumOrderAction?.amountLabel ?? '$10' },
        ),
        ...getMinimumOrderToastActionProps(
          minimumOrderAction,
          intl.formatMessage({
            id: ETranslations.fill_minimum_amount__action,
          }),
        ),
      });
      onRequestSizeInputFocus?.();
    },
    1000,
    {
      leading: true,
      trailing: false,
    },
  );
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (!isMobile) {
        return;
      }
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (isPerpsMobileLayoutTraceRectChanged(layoutRef.current, rect)) {
        tracePerpsMobileLayout('tradingButton.emptySize.layout', {
          rect,
          side,
          isSpot,
          buttonDisabled,
          isAccountLoading,
          isLiveStatusPending,
        });
        layoutRef.current = rect;
      }
    },
    [
      buttonDisabled,
      isAccountLoading,
      isLiveStatusPending,
      isMobile,
      isSpot,
      side,
    ],
  );

  const button = (() => {
    return (
      <Button
        testID={isLong ? PerpTestIDs.LongButton : PerpTestIDs.ShortButton}
        size="medium"
        childrenAsText={false}
        borderRadius={isMobile ? '$5' : '$4'}
        bg={buttonStyles.bg}
        hoverStyle={!buttonDisabled ? { bg: buttonStyles.hoverBg } : undefined}
        pressStyle={!buttonDisabled ? { bg: buttonStyles.pressBg } : undefined}
        disabled={buttonDisabled}
        disabledStyle={
          shouldPreserveDisabledButtonStyle
            ? { opacity: 1, bg: buttonStyles.bg }
            : undefined
        }
        opacity={shouldPreserveDisabledButtonStyle ? 1 : undefined}
        onPress={handlePress}
        h={isMobile ? 42 : 36}
      >
        <YStack alignItems="center" gap={2}>
          <SizableText
            size={isMobile ? '$headingSm' : '$bodyMdMedium'}
            lineHeight={isMobile ? 20 : 18}
            color={labelColor}
            numberOfLines={1}
          >
            {buttonText}
          </SizableText>
        </YStack>
      </Button>
    );
  })();

  if (isMobile) {
    return (
      <YStack gap="$2" flex={1} onLayout={handleLayout}>
        {isSpot ? null : (
          <YStack gap="$1.5">
            <XStack justifyContent="space-between">
              <Popover
                title={intl.formatMessage({
                  id: ETranslations.perp_trade_margin_required,
                })}
                renderTrigger={
                  <DashText
                    size="$bodySm"
                    color="$textSubdued"
                    dashThickness={0.3}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_cost,
                    })}
                  </DashText>
                }
                renderContent={
                  <YStack px="$5" pb="$4">
                    <SizableText>
                      {intl.formatMessage({
                        id: ETranslations.perp_trade_margin_tooltip,
                      })}
                    </SizableText>
                  </YStack>
                }
              />
              <NumberSizeableText
                size="$bodySmMedium"
                fontFamily="$body"
                color="$text"
                formatter="value"
                formatterOptions={{ currency: '$' }}
              >
                {0}
              </NumberSizeableText>
            </XStack>

            <XStack justifyContent="space-between">
              <Popover
                title={intl.formatMessage({
                  id: ETranslations.perp_est_liq_price,
                })}
                renderTrigger={
                  <DashText
                    size="$bodySm"
                    color="$textSubdued"
                    dashThickness={0.5}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_est_liq_price,
                    })}
                  </DashText>
                }
                renderContent={
                  <YStack px="$5" pb="$4">
                    <SizableText>
                      {intl.formatMessage({
                        id: ETranslations.perp_est_liq_price_tooltip,
                      })}
                    </SizableText>
                  </YStack>
                }
              />
              <SizableText
                size="$bodySmMedium"
                fontFamily="$body"
                color="$text"
              >
                --
              </SizableText>
            </XStack>
          </YStack>
        )}
        {button}
      </YStack>
    );
  }

  return (
    <YStack gap="$2" flex={1} minWidth={0} onLayout={handleLayout}>
      {button}
      {isSpot ? null : (
        <YStack gap="$1.5">
          <XStack
            gap="$2"
            rowGap="$1"
            flexWrap="wrap"
            justifyContent={justifyContent}
          >
            <Tooltip
              placement="top"
              renderContent={intl.formatMessage({
                id: ETranslations.perp_trade_margin_tooltip,
              })}
              renderTrigger={
                <DashText
                  size="$bodyXs"
                  color="$textSubdued"
                  cursor="default"
                  dashThickness={0.5}
                >
                  {intl.formatMessage({
                    id: ETranslations.perp_cost,
                  })}
                </DashText>
              }
            />
            <NumberSizeableText
              size="$bodyXsMedium"
              fontFamily="$body"
              color="$text"
              maxWidth="100%"
              textAlign={isLong ? 'left' : 'right'}
              formatter="value"
              formatterOptions={{ currency: '$' }}
            >
              {0}
            </NumberSizeableText>
          </XStack>

          <XStack
            gap="$2"
            rowGap="$1"
            flexWrap="wrap"
            justifyContent={justifyContent}
          >
            <Tooltip
              placement="top"
              renderContent={intl.formatMessage({
                id: ETranslations.perp_est_liq_price_tooltip,
              })}
              renderTrigger={
                <DashText
                  size="$bodyXs"
                  color="$textSubdued"
                  cursor="default"
                  dashThickness={0.5}
                >
                  {intl.formatMessage({
                    id: ETranslations.perp_est_liq_price,
                  })}
                </DashText>
              }
            />
            <SizableText size="$bodyXsMedium" fontFamily="$body" color="$text">
              --
            </SizableText>
          </XStack>
        </YStack>
      )}
    </YStack>
  );
}

const SideButtonEmptySize = memo(EmptySizeSideButton);

const TradingButtonGroupConfirmRef = memo(
  ({
    handleConfirmRef,
    marketDataFreshness,
  }: {
    handleConfirmRef: MutableRefObject<ISideButtonProps['handleConfirm']>;
    marketDataFreshness: IPerpsMarketDataFreshness;
  }) => {
    const { handleConfirm } = useOrderConfirmWithMarketDataFreshness({
      marketDataFreshness,
    });

    useLayoutEffect(() => {
      handleConfirmRef.current = handleConfirm;
    }, [handleConfirm, handleConfirmRef]);

    return null;
  },
);
TradingButtonGroupConfirmRef.displayName = 'TradingButtonGroupConfirmRef';

function TradingButtonGroupLive({
  isMobile,
  isLiveStatusPending = false,
  enableTradingModeOverride,
  onRequestSizeInputFocus,
  minimumOrderActionRef,
}: ITradingButtonGroupProps) {
  const [activeTradeInstrumentForMode] = useActiveTradeInstrumentAtom();
  const tradingMode = activeTradeInstrumentForMode.mode;
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const tradingSide = useTradingFormSide();
  const marketDataFreshness = usePerpsOrderFormMarketDataFreshness();
  const liveHandleConfirmRef = useRef(noopHandleConfirm);
  const handleConfirm = useCallback<ISideButtonProps['handleConfirm']>(
    (...args) => liveHandleConfirmRef.current(...args),
    [],
  );
  const isSpot = tradingMode === 'spot';

  if (perpConfigCommon?.ipDisablePerp) {
    return <IpRestrictedSingleButton isMobile={isMobile} />;
  }

  const renderSideButtons = () => {
    if (isSpot) {
      return (
        <YStack {...(!isMobile && { mt: '$4' })}>
          <SideButtonLive
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side={tradingSide}
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
            marketDataFreshness={marketDataFreshness}
            handleConfirm={handleConfirm}
          />
        </YStack>
      );
    }
    if (isMobile) {
      return (
        <YStack gap="$3">
          <SideButtonLive
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="long"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
            marketDataFreshness={marketDataFreshness}
            handleConfirm={handleConfirm}
          />
          <SideButtonLive
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="short"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
            marketDataFreshness={marketDataFreshness}
            handleConfirm={handleConfirm}
          />
        </YStack>
      );
    }
    return (
      <XStack gap="$2.5" mt="$4">
        <XStack flex={1} flexBasis={0} minWidth={0}>
          <SideButtonLive
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="long"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
            marketDataFreshness={marketDataFreshness}
            handleConfirm={handleConfirm}
            justifyContent="flex-start"
          />
        </XStack>
        <XStack flex={1} flexBasis={0} minWidth={0}>
          <SideButtonLive
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="short"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
            marketDataFreshness={marketDataFreshness}
            handleConfirm={handleConfirm}
            justifyContent="flex-end"
          />
        </XStack>
      </XStack>
    );
  };

  return (
    <YStack>
      <TradingButtonGroupConfirmRef
        handleConfirmRef={liveHandleConfirmRef}
        marketDataFreshness={marketDataFreshness}
      />
      {renderSideButtons()}
    </YStack>
  );
}

function TradingButtonGroupEmptySize({
  isMobile,
  isLiveStatusPending = false,
  enableTradingModeOverride,
  onRequestSizeInputFocus,
  minimumOrderActionRef,
}: ITradingButtonGroupProps) {
  const [activeTradeInstrumentForMode] = useActiveTradeInstrumentAtom();
  const tradingMode = activeTradeInstrumentForMode.mode;
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const tradingSide = useTradingFormSide();
  const isSpot = tradingMode === 'spot';

  if (perpConfigCommon?.ipDisablePerp) {
    return <IpRestrictedSingleButton isMobile={isMobile} />;
  }

  const renderSideButtons = () => {
    if (isSpot) {
      return (
        <YStack {...(!isMobile && { mt: '$4' })}>
          <SideButtonEmptySize
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side={tradingSide}
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
          />
        </YStack>
      );
    }
    if (isMobile) {
      return (
        <YStack gap="$3">
          <SideButtonEmptySize
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="long"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
          />
          <SideButtonEmptySize
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="short"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
          />
        </YStack>
      );
    }
    return (
      <XStack gap="$2.5" mt="$4">
        <XStack flex={1} flexBasis={0} minWidth={0}>
          <SideButtonEmptySize
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="long"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
            justifyContent="flex-start"
          />
        </XStack>
        <XStack flex={1} flexBasis={0} minWidth={0}>
          <SideButtonEmptySize
            onRequestSizeInputFocus={onRequestSizeInputFocus}
            minimumOrderActionRef={minimumOrderActionRef}
            side="short"
            isMobile={isMobile}
            isLiveStatusPending={isLiveStatusPending}
            enableTradingModeOverride={enableTradingModeOverride}
            justifyContent="flex-end"
          />
        </XStack>
      </XStack>
    );
  };

  return <YStack>{renderSideButtons()}</YStack>;
}

function TradingButtonGroup({
  isMobile,
  isLiveStatusPending = false,
  enableTradingModeOverride,
  onRequestSizeInputFocus,
  minimumOrderActionRef,
}: ITradingButtonGroupProps) {
  const intl = useIntl();
  const formData = useTradingFormEmptySizeParams();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const requestFirstDepositAction = useFirstDepositAction();
  const shouldIgnoreDepositResult = useShouldIgnoreAccountResult(
    getPerpsAccountKey(perpsAccount),
  );
  const shouldShowFirstDepositPrompt = shouldShowPerpsFirstDepositPrompt({
    status: perpsAccountStatus,
    isLiveStatusPending,
    isPerpActionDisabled: Boolean(perpConfigCommon?.disablePerpActionPerp),
  });
  usePreloadPerpsUnifoldDepositModals(
    shouldShowFirstDepositPrompt &&
      !perpConfigCommon?.ipDisablePerp &&
      perpConfigCommon?.unifoldDepositEnabled === true,
  );
  const handleFirstDepositPress = useCallback(() => {
    void requestFirstDepositAction({
      shouldIgnoreResult: shouldIgnoreDepositResult,
    });
  }, [requestFirstDepositAction, shouldIgnoreDepositResult]);

  if (perpConfigCommon?.ipDisablePerp) {
    return <IpRestrictedSingleButton isMobile={isMobile} />;
  }

  if (shouldShowFirstDepositPrompt) {
    return (
      <YStack gap="$3">
        <PerpsFirstDepositPromptCard />
        <Button
          width="100%"
          size="medium"
          childrenAsText={false}
          borderRadius="$full"
          variant="primary"
          onPress={handleFirstDepositPress}
          testID="perp-new-user-trading-panel-deposit-btn"
          h={36}
        >
          <YStack alignItems="center" gap={2}>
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
          </YStack>
        </Button>
      </YStack>
    );
  }

  if (shouldUseEmptySizeTradingButtons(formData)) {
    return (
      <TradingButtonGroupEmptySize
        onRequestSizeInputFocus={onRequestSizeInputFocus}
        minimumOrderActionRef={minimumOrderActionRef}
        isMobile={isMobile}
        isLiveStatusPending={isLiveStatusPending}
        enableTradingModeOverride={enableTradingModeOverride}
      />
    );
  }

  return (
    <TradingButtonGroupLive
      onRequestSizeInputFocus={onRequestSizeInputFocus}
      minimumOrderActionRef={minimumOrderActionRef}
      isMobile={isMobile}
      isLiveStatusPending={isLiveStatusPending}
      enableTradingModeOverride={enableTradingModeOverride}
    />
  );
}

const TradingButtonGroupMemo = memo(TradingButtonGroup);
export { TradingButtonGroupMemo as TradingButtonGroup };
