import { memo, useCallback, useEffect, useMemo, useRef } from 'react';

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
  useTradingLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  useHyperLiquidAgentPasswordStatusAtom,
  usePerpsActiveAccountEnableTradingModeAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { markPerpsColdStartPerfOnce } from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { usePerpsAccountDisplayState } from '../../hooks/usePerpsAccountDisplayState';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../../utils/mobileLayoutTrace';
import { PerpsCensusProfiler } from '../../utils/PerpsCensusProfiler';
import {
  type IManualOrderInput,
  getPerpsOrderPanelEnableTradingModeByAccount,
  shouldReservePerpsMobileEnableTradingLayout,
  shouldShowPerpsOrderPanelTradingButtons,
} from '../../utils/perpsOrderPanelEnableTrading';

import { ManualOrderInputContext } from './inputs/SizeInput';
import {
  type ITradingKeypad,
  TradingKeypadContext,
} from './inputs/tradingKeypad';
import { PerpTradingForm } from './panels/PerpTradingForm';
import { PerpTradingButton } from './PerpTradingButton';
import { TradingButtonGroup } from './TradingButtonGroup';

import type { ISizeInputMinimumOrderAction } from './inputs/SizeInput';
import type { LayoutChangeEvent } from 'react-native';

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
  const manualInput = useRef<IManualOrderInput | null>(null);
  const minimumOrderActionRef = useRef<
    ISizeInputMinimumOrderAction | undefined
  >(undefined);
  const {
    displayReady,
    displaySnapshot,
    isAccountSelectionResolved,
    isLiveStatusPending,
    perpsActiveAccount,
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
    if (perpsActiveAccount.accountAddress && !isAccountSelectionResolved)
      return false;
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
    isAccountSelectionResolved,
    perpsActiveAccount.accountAddress,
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

  let tradingActionContent = <PerpTradingButton isMobile={isMobile} />;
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
        <PerpTradingButton isMobile={isMobile} />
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
      <ManualOrderInputContext.Provider value={manualInput}>
        {content}
      </ManualOrderInputContext.Provider>
    </DebugRenderTracker>
  );
}

const PerpTradingPanelMemo = memo(PerpTradingPanel);
export { PerpTradingPanelMemo as PerpTradingPanel };
