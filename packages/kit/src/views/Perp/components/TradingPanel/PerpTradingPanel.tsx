import { memo, useCallback, useEffect, useMemo, useRef } from 'react';

import { useOverlayPageScope } from '@onekeyfe/react-native-native-overlay';
import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  DebugRenderTracker,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IInputRef } from '@onekeyhq/components';
import {
  useActiveTradeInstrumentAtom,
  useTradingFormAtom,
  useTradingFormComputedSize,
  useTradingLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  useHyperLiquidAgentPasswordStatusAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountEnableTradingModeAtom,
  usePerpsActiveAssetDataAtom,
  usePerpsComputedAccountValueAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { markPerpsColdStartPerfOnce } from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useOrderConfirm } from '../../hooks';
import { useGetAggressiveLimitPriceWarning } from '../../hooks/useAggressiveLimitPriceWarning';
import { useOrderPrice } from '../../hooks/useOrderPrice';
import { usePerpsAccountDisplayState } from '../../hooks/usePerpsAccountDisplayState';
import { shouldShowOrderConfirm } from '../../utils/aggressiveLimitPrice';
import { getPerpsFormLeverage } from '../../utils/leverageDisplay';
import { isBelowMinimumOrderValue } from '../../utils/minimumOrderGuard';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../../utils/mobileLayoutTrace';
import { PerpsCensusProfiler } from '../../utils/PerpsCensusProfiler';
import {
  getPerpsOrderPanelEnableTradingModeByAccount,
  shouldReservePerpsMobileEnableTradingLayout,
  shouldShowPerpsOrderPanelTradingButtons,
} from '../../utils/perpsOrderPanelEnableTrading';

import {
  type ITradingKeypad,
  TradingKeypadContext,
} from './inputs/tradingKeypad';
import { showOrderConfirmDialog } from './modals/OrderConfirmModal';
import { PerpTradingForm } from './panels/PerpTradingForm';
import { PerpTradingButton } from './PerpTradingButton';
import { TradingButtonGroup } from './TradingButtonGroup';

import type { ISizeInputMinimumOrderAction } from './inputs/SizeInput';
import type { LayoutChangeEvent } from 'react-native';

function PerpTradingDisabledPlaceOrderButton({
  isMobile = false,
}: {
  isMobile?: boolean;
}) {
  const intl = useIntl();
  const sourcePage = useOverlayPageScope();
  const [perpsAccountLoading] = usePerpsAccountLoadingInfoAtom();
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const [computedValue] = usePerpsComputedAccountValueAtom();
  const [activeAssetData] = usePerpsActiveAssetDataAtom();
  const [formData] = useTradingFormAtom();
  const computedSizeBN = useTradingFormComputedSize();
  const { isSubmitting, handleConfirm } = useOrderConfirm();
  const { price: effectivePriceBN } = useOrderPrice(formData.side);
  const getAggressiveLimitPriceWarning = useGetAggressiveLimitPriceWarning();

  const [perpsCustomSettings] = usePerpsCustomSettingsAtom();
  const [activeTradeInstrumentForMode] = useActiveTradeInstrumentAtom();
  const tradingMode = activeTradeInstrumentForMode.mode;

  const disabledForAccountLoading = useMemo(() => {
    return perpsAccountLoading?.selectAccountLoading;
  }, [perpsAccountLoading?.selectAccountLoading]);

  const leverage = useMemo(() => {
    return (
      getPerpsFormLeverage({
        isSpot: tradingMode === 'spot',
        liveLeverage: formData.leverage ?? activeAssetData?.leverage?.value,
      }) ?? 1
    );
  }, [activeAssetData?.leverage?.value, formData.leverage, tradingMode]);

  const maxTradeSz = useMemo(() => {
    const maxTradeSzs = activeAssetData?.maxTradeSzs || [0, 0];
    return Number(maxTradeSzs[formData.side === 'long' ? 0 : 1]);
  }, [activeAssetData?.maxTradeSzs, formData.side]);

  const isMinimumOrderNotMet = useMemo(() => {
    if (!computedSizeBN.isFinite()) return false;
    if (computedSizeBN.lte(0)) return false;

    const priceBN = effectivePriceBN;
    if (!priceBN.isFinite() || priceBN.lte(0)) return false;

    const orderValue = computedSizeBN.multipliedBy(priceBN);
    return isBelowMinimumOrderValue(orderValue);
  }, [computedSizeBN, effectivePriceBN]);

  const isNoEnoughMargin = useMemo(() => {
    if (
      (formData.orderMode === 'scale' && formData.scaleReduceOnly) ||
      (formData.orderMode === 'twap' && formData.twapReduceOnly)
    ) {
      return false;
    }
    if (!computedSizeBN.isFinite()) return false;
    if (computedSizeBN.lte(0)) return false;

    if (formData.type === 'limit') {
      if (!effectivePriceBN.isFinite() || effectivePriceBN.lte(0)) {
        return false;
      }
      const leverageBN = new BigNumber(leverage || 1);
      const safeLeverage =
        leverageBN.isFinite() && leverageBN.gt(0)
          ? leverageBN
          : new BigNumber(1);
      const withdrawableBN = new BigNumber(computedValue?.withdrawable || 0);
      const requiredMargin = computedSizeBN
        .multipliedBy(effectivePriceBN)
        .dividedBy(safeLeverage);
      if (!requiredMargin.isFinite()) return false;
      return requiredMargin.gt(withdrawableBN);
    }
    return computedSizeBN.gt(maxTradeSz);
  }, [
    computedValue?.withdrawable,
    computedSizeBN,
    maxTradeSz,
    formData.type,
    formData.orderMode,
    formData.scaleReduceOnly,
    formData.twapReduceOnly,
    effectivePriceBN,
    leverage,
  ]);

  const handleShowConfirm = useCallback(() => {
    if (!activeAssetData) {
      console.error(
        '[PerpTradingPanel.handleShowConfirm] No token info available',
      );
      return;
    }
    const aggressiveLimitPriceWarning = getAggressiveLimitPriceWarning({
      formData,
      side: formData.side,
      price: effectivePriceBN.toFixed(),
    });
    if (
      shouldShowOrderConfirm({
        skipOrderConfirm: perpsCustomSettings.skipOrderConfirm,
        aggressiveLimitPriceWarning,
      })
    ) {
      showOrderConfirmDialog({
        sourcePage,
        intl,
        expectedAccountAddress: perpsAccount?.accountAddress ?? undefined,
        aggressiveLimitPriceWarning,
      });
    } else {
      void handleConfirm();
    }
  }, [
    activeAssetData,
    effectivePriceBN,
    formData,
    getAggressiveLimitPriceWarning,
    perpsAccount?.accountAddress,
    perpsCustomSettings.skipOrderConfirm,
    handleConfirm,
    intl,
    sourcePage,
  ]);

  return (
    <PerpTradingButton
      isMobile={isMobile}
      disabledForAccountLoading={disabledForAccountLoading}
      handleShowConfirm={handleShowConfirm}
      formData={formData}
      computedSize={computedSizeBN}
      isMinimumOrderNotMet={isMinimumOrderNotMet}
      isSubmitting={isSubmitting}
      isNoEnoughMargin={isNoEnoughMargin}
    />
  );
}

const PerpTradingDisabledPlaceOrderButtonMemo = memo(
  PerpTradingDisabledPlaceOrderButton,
);

function PerpConnectWalletPromptCard() {
  const intl = useIntl();

  return (
    <XStack
      testID="perp-connect-wallet-prompt-card"
      width="100%"
      gap="$2"
      px="$3"
      py="$2.5"
      borderRadius="$2"
      bg="$bgSubdued"
      alignItems="center"
    >
      <Icon
        name="InfoCircleOutline"
        size="$4"
        color="$iconSubdued"
        flexShrink={0}
      />
      <SizableText
        minWidth={0}
        flex={1}
        flexShrink={1}
        numberOfLines={2}
        size="$bodySmMedium"
        color="$text"
      >
        {intl.formatMessage({
          id: ETranslations.connect_wallet_to_access_perps_trading__desc,
        })}
      </SizableText>
    </XStack>
  );
}

function PerpTradingPanel({
  isMobile = false,
  keypad,
}: {
  isMobile?: boolean;
  keypad?: ITradingKeypad;
}) {
  const sizeInputRef = useRef<IInputRef>(null);
  const minimumOrderActionRef = useRef<
    ISizeInputMinimumOrderAction | undefined
  >(undefined);
  const {
    displayReady,
    displaySnapshot,
    isLiveStatusPending,
    perpsAccountLoading,
    perpsAccountStatus,
    selectedWalletAccount,
    shouldShowConnectWalletPrompt,
    snapshotEntry,
    snapshotLookupAccountAddress,
    snapshotLookupAccountId,
    snapshotLookupIndexedAccountId,
  } = usePerpsAccountDisplayState();
  const [enableTradingMode] = usePerpsActiveAccountEnableTradingModeAtom();
  const [hyperLiquidAgentPasswordStatus] =
    useHyperLiquidAgentPasswordStatusAtom();
  const [activeTradeInstrumentForMode] = useActiveTradeInstrumentAtom();
  const tradingMode = activeTradeInstrumentForMode.mode;
  const [isSubmitting] = useTradingLoadingAtom();
  const layoutRef = useRef<IPerpsMobileLayoutTraceRect | undefined>(undefined);
  const canShowCachedTradingButtons = isLiveStatusPending;
  const coldStartEnableTradingMode = useMemo(() => {
    if (!isLiveStatusPending) {
      return undefined;
    }
    return getPerpsOrderPanelEnableTradingModeByAccount({
      accountId: snapshotEntry?.account.accountId,
      indexedAccountId: snapshotEntry?.account.indexedAccountId,
      requiresPasswordSetupOrVerify:
        hyperLiquidAgentPasswordStatus.requiresPasswordSetupOrVerify,
    });
  }, [
    hyperLiquidAgentPasswordStatus.requiresPasswordSetupOrVerify,
    isLiveStatusPending,
    snapshotEntry?.account.accountId,
    snapshotEntry?.account.indexedAccountId,
  ]);
  const orderPanelEnableTradingMode = useMemo(() => {
    if (
      isLiveStatusPending &&
      coldStartEnableTradingMode &&
      (coldStartEnableTradingMode.canAutoEnableInOrderPanel ||
        coldStartEnableTradingMode.requiresExplicitEnableTrading) &&
      !enableTradingMode.canAutoEnableInOrderPanel &&
      !enableTradingMode.requiresExplicitEnableTrading
    ) {
      return coldStartEnableTradingMode;
    }
    return enableTradingMode;
  }, [coldStartEnableTradingMode, enableTradingMode, isLiveStatusPending]);

  useEffect(() => {
    if (!isMobile) {
      return;
    }
    tracePerpsMobileLayout('tradingPanel.state', {
      isMobile,
      tradingMode,
      canTrade: perpsAccountStatus.canTrade,
      isLiveStatusPending,
      isSubmitting,
    });
  }, [
    isLiveStatusPending,
    isMobile,
    isSubmitting,
    perpsAccountStatus.canTrade,
    tradingMode,
  ]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (!isMobile) {
        return;
      }
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (isPerpsMobileLayoutTraceRectChanged(layoutRef.current, rect)) {
        tracePerpsMobileLayout('tradingPanel.layout', {
          rect,
          tradingMode,
          canTrade: perpsAccountStatus.canTrade,
          isLiveStatusPending,
          isSubmitting,
        });
        layoutRef.current = rect;
      }
    },
    [
      isLiveStatusPending,
      isMobile,
      isSubmitting,
      perpsAccountStatus.canTrade,
      tradingMode,
    ],
  );

  const canShowTradingButtons = useMemo(() => {
    return shouldShowPerpsOrderPanelTradingButtons({
      canShowCachedTradingButtons,
      statusReady: displayReady.statusReady,
      selectAccountLoading: perpsAccountLoading.selectAccountLoading,
      accountStatus: perpsAccountStatus,
      enableTradingMode: orderPanelEnableTradingMode,
    });
  }, [
    canShowCachedTradingButtons,
    displayReady.statusReady,
    orderPanelEnableTradingMode,
    perpsAccountLoading.selectAccountLoading,
    perpsAccountStatus,
  ]);

  // Diagnostic only: separates a snapshot key mismatch (entries present but no
  // hit) from the cached-path exclusion (a hit that !statusReady rejects).
  useEffect(() => {
    markPerpsColdStartPerfOnce(
      canShowTradingButtons
        ? 'trading_buttons_gate_visible_first'
        : 'trading_buttons_gate_blocked_first',
      {
        isMobile,
        snapshotEntries: Object.keys(displaySnapshot?.entries ?? {}).length,
        hasLookupAddress: Boolean(snapshotLookupAccountAddress),
        hasLookupAccountId: Boolean(snapshotLookupAccountId),
        hasLookupIndexedAccountId: Boolean(snapshotLookupIndexedAccountId),
        snapshotHit: Boolean(snapshotEntry),
        snapshotHasAddress: Boolean(snapshotEntry?.account.accountAddress),
        walletAccountReady: selectedWalletAccount.ready,
        statusReady: displayReady.statusReady,
        selectAccountLoading: perpsAccountLoading.selectAccountLoading,
        statusHasAddress: Boolean(perpsAccountStatus.accountAddress),
        accountNotSupport: Boolean(perpsAccountStatus.accountNotSupport),
        canCreateAddress: Boolean(perpsAccountStatus.canCreateAddress),
        canTrade: Boolean(perpsAccountStatus.canTrade),
        canShowCachedTradingButtons,
        canShowTradingButtons,
      },
    );
  }, [
    canShowCachedTradingButtons,
    canShowTradingButtons,
    displayReady.statusReady,
    displaySnapshot?.entries,
    isMobile,
    perpsAccountLoading.selectAccountLoading,
    perpsAccountStatus.accountAddress,
    perpsAccountStatus.accountNotSupport,
    perpsAccountStatus.canCreateAddress,
    perpsAccountStatus.canTrade,
    selectedWalletAccount.ready,
    snapshotEntry,
    snapshotLookupAccountAddress,
    snapshotLookupAccountId,
    snapshotLookupIndexedAccountId,
  ]);

  const reserveMobileEnableTradingLayout = useMemo(
    () =>
      shouldReservePerpsMobileEnableTradingLayout({
        isMobile,
        canShowTradingButtons,
      }),
    [canShowTradingButtons, isMobile],
  );
  const handleRequestSizeInputFocus = useCallback(() => {
    if (!platformEnv.isNative) return;
    requestAnimationFrame(() => sizeInputRef.current?.focus());
  }, []);

  let tradingActionContent = (
    <PerpTradingDisabledPlaceOrderButtonMemo isMobile={isMobile} />
  );
  if (canShowTradingButtons) {
    tradingActionContent = (
      <TradingButtonGroup
        onRequestSizeInputFocus={handleRequestSizeInputFocus}
        minimumOrderActionRef={minimumOrderActionRef}
        isMobile={isMobile}
        isLiveStatusPending={isLiveStatusPending}
        enableTradingModeOverride={orderPanelEnableTradingMode}
      />
    );
  } else if (shouldShowConnectWalletPrompt) {
    tradingActionContent = (
      <YStack gap="$3">
        <PerpConnectWalletPromptCard />
        <PerpTradingDisabledPlaceOrderButtonMemo isMobile={isMobile} />
      </YStack>
    );
  }

  const content = (
    <YStack
      gap={isMobile && tradingMode === 'spot' ? '$0.5' : '$2'}
      px={isMobile ? undefined : '$4'}
      flex={isMobile ? 1 : undefined}
      justifyContent={
        isMobile && tradingMode !== 'spot' ? 'space-between' : undefined
      }
      onLayout={handleLayout}
    >
      <PerpsCensusProfiler id="tradingPanel.form">
        <TradingKeypadContext.Provider
          value={tradingMode === 'perp' ? keypad : undefined}
        >
          <PerpTradingForm
            sizeInputRef={sizeInputRef}
            minimumOrderActionRef={minimumOrderActionRef}
            isSubmitting={isSubmitting}
            isMobile={isMobile}
            reserveMobileEnableTradingLayout={
              shouldShowConnectWalletPrompt
                ? false
                : reserveMobileEnableTradingLayout
            }
          />
        </TradingKeypadContext.Provider>
      </PerpsCensusProfiler>
      <PerpsCensusProfiler id="tradingPanel.action">
        {tradingActionContent}
      </PerpsCensusProfiler>
    </YStack>
  );
  return (
    <DebugRenderTracker name="PerpTradingPanel" position="top-right">
      {content}
    </DebugRenderTracker>
  );
}

const PerpTradingPanelMemo = memo(PerpTradingPanel);
export { PerpTradingPanelMemo as PerpTradingPanel };
