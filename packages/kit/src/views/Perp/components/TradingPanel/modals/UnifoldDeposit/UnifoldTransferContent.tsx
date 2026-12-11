// cspell: words unifold Unifold hypercore Hypercore
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  DashText,
  Dialog,
  Empty,
  Icon,
  Page,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  XStack,
  YStack,
  getTokenValue,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import {
  UNIFOLD_ARBITRUM_CHAIN_ID,
  UNIFOLD_ARBITRUM_USDC_SYMBOL,
  UNIFOLD_HYPERCORE_USDC_SPOT_SYMBOL,
} from '@onekeyhq/kit/src/views/Perp/consts/unifold';
import {
  getUnifoldHyperCoreTokenSymbol,
  usePerpsUnifoldDepositSession,
} from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsUnifoldDepositSession';
import type {
  IUnifoldDepositErrorType,
  IUnifoldSourceSelection,
} from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsUnifoldDepositSession';
import { pickUnifoldChainForAsset } from '@onekeyhq/kit/src/views/Perp/utils/unifoldDestination';
import { usePerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';
import { UNIFOLD_THIRD_PARTY_CONVERSION_FEE_PERCENT } from '@onekeyhq/shared/src/consts/perp';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  TPerpDepositAddressSelectionSource,
  TPerpDepositEntrySource,
} from '@onekeyhq/shared/src/logger/scopes/perp/type';
import type { IUnifoldSourceSelectorResult } from '@onekeyhq/shared/src/routes/perp';
import { parseUnifoldExecutionCreatedAtMs } from '@onekeyhq/shared/src/utils/unifoldDepositUtils';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';
import type {
  IUnifoldSupportedAsset,
  IUnifoldSupportedAssetChain,
} from '@onekeyhq/shared/types/unifoldDeposit';

import {
  UNIFOLD_HISTORY_CARD_HEIGHT,
  UnifoldDepositHistoryCard,
} from './UnifoldDepositHistoryCard';
import { UnifoldDepositQRCard } from './UnifoldDepositQRCard';
import {
  formatUnifoldProcessingTime,
  formatUnifoldRouteAssetDescription,
  formatUnifoldUsd,
  normalizeUnifoldIconUrl,
} from './unifoldFormat';
import { UnifoldSourceSelector } from './UnifoldSourceSelector';

// HyperCore uses the same Hyperliquid brand mark as the preset HyperEVM
// network, while dev's plain-chain destination keeps its own chain icon.
const HYPERLIQUID_NETWORK_ICON_URI = getPresetNetworks().find(
  (network) => network.shortcode === 'hyperevm',
)?.logoURI;
const THIRD_PARTY_CONVERSION_FEE = `${UNIFOLD_THIRD_PARTY_CONVERSION_FEE_PERCENT.toFixed(
  2,
)}%`;
// Two address lines (20 each) plus vertical padding (16 on each side).
const DESKTOP_ADDRESS_MIN_HEIGHT = 72;
const HISTORY_CARD_BOTTOM_PADDING = '$3';
const RECENT_TERMINAL_WINDOW_MS = 2 * 60 * 1000;

function DetailRow({
  label,
  value,
  tooltip,
  compact = false,
}: {
  label: string;
  value: string;
  tooltip?: string;
  compact?: boolean;
}) {
  return (
    <XStack
      px={compact ? '$3' : '$4'}
      py={compact ? '$1.5' : '$2'}
      alignItems="center"
      justifyContent="space-between"
      gap="$3"
    >
      <YStack flex={1} minWidth={0} maxWidth="60%">
        {tooltip ? (
          <DashText
            multiline
            size={compact ? '$bodySm' : '$bodyMd'}
            color="$textSubdued"
            dashColor="$textDisabled"
            dashThickness={0.5}
            dashOverlay
            tooltip={tooltip}
            tooltipTitle={label}
            tooltipPlacement="bottom-start"
          >
            {label}
          </DashText>
        ) : (
          <SizableText
            size={compact ? '$bodySm' : '$bodyMd'}
            color="$textSubdued"
          >
            {label}
          </SizableText>
        )}
      </YStack>
      <SizableText
        size={compact ? '$bodySmMedium' : '$bodyMdMedium'}
        color="$text"
        flexShrink={0}
        maxWidth="50%"
        textAlign="right"
      >
        {value}
      </SizableText>
    </XStack>
  );
}

function DepositRouteRow({
  sourceTokenSymbol,
  sourceNetworkName,
  sourceTokenIconUri,
  sourceNetworkIconUri,
  receiveTokenSymbol,
  receiveNetworkName,
  receiveTokenIconUri,
  receiveNetworkIconUri,
}: {
  sourceTokenSymbol: string;
  sourceNetworkName?: string;
  sourceTokenIconUri?: string;
  sourceNetworkIconUri?: string;
  receiveTokenSymbol: string;
  receiveNetworkName?: string;
  receiveTokenIconUri?: string;
  receiveNetworkIconUri?: string;
}) {
  const intl = useIntl();
  const title = intl.formatMessage({
    id: ETranslations.perp_unifold_conversion_route__title,
  });
  const sourceTokenDescription = formatUnifoldRouteAssetDescription({
    tokenSymbol: sourceTokenSymbol,
    networkName: sourceNetworkName,
  });
  const receiveTokenDescription = formatUnifoldRouteAssetDescription({
    tokenSymbol: receiveTokenSymbol,
    networkName: receiveNetworkName,
  });

  return (
    <XStack
      px="$3"
      py="$1.5"
      alignItems="center"
      justifyContent="space-between"
      gap="$3"
      flexWrap="wrap"
    >
      <YStack flexGrow={1} flexShrink={1} flexBasis={120} minWidth={0}>
        <DashText
          multiline
          size="$bodySm"
          color="$textSubdued"
          dashColor="$textDisabled"
          dashThickness={0.5}
          dashOverlay
          tooltip={intl.formatMessage(
            {
              id: ETranslations.perp_unifold_conversion_route_tokens__desc,
            },
            {
              sourceToken: sourceTokenDescription,
              receiveToken: receiveTokenDescription,
            },
          )}
          tooltipTitle={title}
          tooltipPlacement="bottom-start"
        >
          {title}
        </DashText>
      </YStack>
      <XStack
        alignItems="center"
        justifyContent="flex-end"
        gap="$2.5"
        maxWidth="100%"
        flexShrink={1}
        flexWrap="wrap"
        ml="auto"
      >
        <XStack
          alignItems="center"
          gap="$1.5"
          minWidth={0}
          maxWidth="100%"
          flexShrink={1}
        >
          <Token
            size="xxs"
            tokenImageUri={normalizeUnifoldIconUrl(sourceTokenIconUri)}
            symbol={sourceTokenSymbol}
            networkImageUri={normalizeUnifoldIconUrl(sourceNetworkIconUri)}
          />
          <SizableText
            size="$bodySmMedium"
            color="$text"
            flexShrink={1}
            minWidth={0}
          >
            {sourceTokenSymbol}
          </SizableText>
        </XStack>
        <Icon
          name="ArrowRightOutline"
          size="$4"
          color="$iconSubdued"
          flexShrink={0}
        />
        <XStack
          alignItems="center"
          gap="$1.5"
          minWidth={0}
          maxWidth="100%"
          flexShrink={1}
        >
          <Token
            size="xxs"
            tokenImageUri={normalizeUnifoldIconUrl(receiveTokenIconUri)}
            symbol={receiveTokenSymbol}
            networkImageUri={normalizeUnifoldIconUrl(receiveNetworkIconUri)}
          />
          <SizableText
            size="$bodySmMedium"
            color="$text"
            flexShrink={1}
            minWidth={0}
          >
            {receiveTokenSymbol}
          </SizableText>
        </XStack>
      </XStack>
    </XStack>
  );
}

function ErrorState({
  errorType,
  sessionId,
}: {
  errorType: IUnifoldDepositErrorType;
  sessionId: string | null;
}) {
  const intl = useIntl();
  const copy: Record<
    IUnifoldDepositErrorType,
    { icon: Parameters<typeof Empty>[0]['icon']; title: string; body: string }
  > = {
    accountMismatch: {
      icon: 'ErrorOutline',
      // Covers both entry-time mismatch and an account switch made while this
      // panel was open, so it must not claim the address is merely stale.
      title: intl.formatMessage({
        id: ETranslations.feedback_address_mismatch,
      }),
      body: intl.formatMessage({
        id: ETranslations.active_trading_account_changed__msg,
      }),
    },
    // The account's mode changed while this panel was open, so the address
    // on screen may settle to the wrong balance. The history card stays
    // reachable below, and a new deposit from there picks the right address.
    accountModeChanged: {
      icon: 'ErrorOutline',
      title: intl.formatMessage({
        id: ETranslations.perp_account_mode_updated__msg,
      }),
      body: intl.formatMessage({
        id: ETranslations.perp_unifold_return_tracker_try_again__desc,
      }),
    },
    disabled: {
      icon: 'ErrorOutline',
      title: intl.formatMessage({ id: ETranslations.provider_unavailable }),
      body: intl.formatMessage({
        id: ETranslations.global_unknown_error_retry_message,
      }),
    },
    geoBlocked: {
      icon: 'LocationMapOutline',
      title: intl.formatMessage({ id: ETranslations.provider_unavailable }),
      body: intl.formatMessage({ id: ETranslations.description_403 }),
    },
    unavailable: {
      icon: 'ErrorOutline',
      title: intl.formatMessage({ id: ETranslations.provider_unavailable }),
      body: intl.formatMessage({
        id: ETranslations.global_unknown_error_retry_message,
      }),
    },
    sanctioned: {
      icon: 'ErrorOutline',
      title: intl.formatMessage({ id: ETranslations.provider_unavailable }),
      body: sessionId
        ? intl.formatMessage(
            {
              id: ETranslations.perp_unifold_contact_support_ref__desc,
            },
            { ref: sessionId },
          )
        : intl.formatMessage({ id: ETranslations.swap_ch_status_hold }),
    },
    network: {
      icon: 'ErrorOutline',
      title: intl.formatMessage({
        id: ETranslations.perp_unifold_failed_create_address__title,
      }),
      body: intl.formatMessage(
        { id: ETranslations.perp_unifold_retry_automatically__desc },
        { seconds: 5 },
      ),
    },
  };
  const item = copy[errorType];
  return <Empty icon={item.icon} title={item.title} description={item.body} />;
}

// The panel body scrolls inside the desktop dialog (which clamps its height
// but is not itself a scroll container) and is left unbounded under a mobile
// Page, which already scrolls.
function BodyFrame({
  maxHeight,
  children,
}: {
  maxHeight?: number;
  children: React.ReactNode;
}) {
  if (maxHeight === undefined) {
    return <Stack>{children}</Stack>;
  }
  return (
    <ScrollView maxHeight={maxHeight} showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

export type IUnifoldTransferContentRef = {
  selectSource: (
    asset: IUnifoldSupportedAsset,
    chain: IUnifoldSupportedAssetChain,
  ) => void;
};

export const UnifoldTransferContent = forwardRef<
  IUnifoldTransferContentRef,
  {
    expectedRecipient: string | null | undefined;
    onOpenTracker?: () => void;
    onPendingExecutionCountChange?: (count: number) => void;
    bodyMaxHeight?: number;
    historyCardPlacement?: 'overlay' | 'pageFooter' | 'hidden';
    useDialogHeader?: boolean;
    useExternalHeader?: boolean;
    sourceSelectorResult?: IUnifoldSourceSelectorResult;
    onSourceSelectorResultHandled?: () => void;
    onSourceSelectorReady?: ({
      assets,
      asset,
      chain,
    }: {
      assets: IUnifoldSupportedAsset[];
      asset: IUnifoldSourceSelection['asset'];
      chain: IUnifoldSourceSelection['chain'];
    }) => void;
    onSourceSelectorUnavailable?: () => void;
    // The session ended in a veto and will never show an address again; a
    // host that keeps this screen mounted can remount it for a fresh session.
    onSessionEnded?: () => void;
    onOpenMobileTokenSelector?: () => void;
    onOpenMobileChainSelector?: () => void;
    analyticsEntrySource?: TPerpDepositEntrySource;
    tradingUiMode?: IPerpsTradingUiMode;
    trackDefaultSourceSelection?: boolean;
  }
>(
  (
    {
      expectedRecipient,
      onOpenTracker,
      onPendingExecutionCountChange,
      bodyMaxHeight,
      historyCardPlacement = 'overlay',
      useDialogHeader = false,
      useExternalHeader = false,
      sourceSelectorResult,
      onSourceSelectorResultHandled,
      onSourceSelectorReady,
      onSourceSelectorUnavailable,
      onSessionEnded,
      onOpenMobileTokenSelector,
      onOpenMobileChainSelector,
      analyticsEntrySource,
      tradingUiMode = 'pro',
      trackDefaultSourceSelection = false,
    },
    ref,
  ) => {
    const intl = useIntl();
    const [activePerpsAccount] = usePerpsActiveAccountAtom();
    const {
      recipientAddress,
      isLiveAccountAligned,
      destination,
      isHyperCoreDestination,
      addressState,
      sessionId,
      supportedAssets,
      assetsLoading,
      selection,
      selectToken,
      selectChain,
      selectSource,
      qrAddress,
      sessionExecutions,
      acknowledgePresentedExecution,
      activationFee,
      showActivationWarning,
      activationRetrying,
      modeCheckRetrying,
    } = usePerpsUnifoldDepositSession({ enabled: true, expectedRecipient });
    const handledSourceSelectorRequestIdRef = useRef<string | null>(null);
    const previousExecutionTerminalRef = useRef(new Map<string, boolean>());
    const [terminalObservedAt, setTerminalObservedAt] = useState(
      () => new Map<string, number>(),
    );
    const [historyCardNow, setHistoryCardNow] = useState(() => Date.now());

    const lastTrackedSourceRef = useRef<string | null>(null);
    const trackSourceSelection = useCallback(
      (
        asset: IUnifoldSupportedAsset,
        chain: IUnifoldSupportedAssetChain,
        selectionSource: TPerpDepositAddressSelectionSource,
      ) => {
        if (!analyticsEntrySource) {
          return;
        }
        const sourceKey = [asset.symbol, chain.chain_type, chain.chain_id].join(
          ':',
        );
        if (lastTrackedSourceRef.current === sourceKey) {
          return;
        }
        lastTrackedSourceRef.current = sourceKey;
        defaultLogger.perp.deposit.perpDepositAddressSourceSelect({
          tradingUiMode,
          entrySource: analyticsEntrySource,
          walletType: activePerpsAccount.walletType ?? 'unknown',
          sourceTokenSymbol: asset.symbol,
          sourceChainType: chain.chain_type,
          sourceChainId: chain.chain_id,
          sourceChainName: chain.chain_name,
          selectionSource,
        });
      },
      [activePerpsAccount.walletType, analyticsEntrySource, tradingUiMode],
    );

    const handleSelectToken = useCallback(
      (asset: IUnifoldSupportedAsset) => {
        const chain = pickUnifoldChainForAsset(asset, selection?.chain);
        selectToken(asset);
        if (chain) {
          trackSourceSelection(asset, chain, 'user');
        }
      },
      [selectToken, selection?.chain, trackSourceSelection],
    );

    const handleSelectChain = useCallback(
      (chain: IUnifoldSupportedAssetChain) => {
        selectChain(chain);
        if (selection?.asset) {
          trackSourceSelection(selection.asset, chain, 'user');
        }
      },
      [selectChain, selection?.asset, trackSourceSelection],
    );

    const handleSelectSource = useCallback(
      (asset: IUnifoldSupportedAsset, chain: IUnifoldSupportedAssetChain) => {
        selectSource(asset, chain);
        trackSourceSelection(asset, chain, 'user');
      },
      [selectSource, trackSourceSelection],
    );

    useImperativeHandle(ref, () => ({ selectSource: handleSelectSource }), [
      handleSelectSource,
    ]);

    useEffect(() => {
      if (!trackDefaultSourceSelection || !selection) {
        return;
      }
      trackSourceSelection(selection.asset, selection.chain, 'default');
    }, [selection, trackDefaultSourceSelection, trackSourceSelection]);

    useEffect(() => {
      if (!supportedAssets || !selection) {
        return;
      }
      onSourceSelectorReady?.({
        assets: supportedAssets,
        asset: selection.asset,
        chain: selection.chain,
      });
    }, [onSourceSelectorReady, selection, supportedAssets]);

    // Any error closes the mobile initial selector, so the body's error screen
    // or retry banner is visible. A network retry would otherwise run behind
    // the selector overlay, which keeps showing skeletons with no explanation.
    useEffect(() => {
      if (addressState.status === 'error') {
        onSourceSelectorUnavailable?.();
      }
    }, [addressState, onSourceSelectorUnavailable]);

    useEffect(() => {
      if (
        addressState.status === 'error' &&
        addressState.errorType !== 'network'
      ) {
        onSessionEnded?.();
      }
    }, [addressState, onSessionEnded]);

    useEffect(() => {
      if (
        !sourceSelectorResult ||
        !supportedAssets ||
        handledSourceSelectorRequestIdRef.current ===
          sourceSelectorResult.requestId
      ) {
        return;
      }
      const asset = supportedAssets?.find(
        (item) => item.symbol === sourceSelectorResult.assetSymbol,
      );
      const chain =
        sourceSelectorResult.mode === 'chain'
          ? asset?.chains.find(
              (item) =>
                item.chain_type === sourceSelectorResult.chainType &&
                item.chain_id === sourceSelectorResult.chainId,
            )
          : undefined;
      handledSourceSelectorRequestIdRef.current =
        sourceSelectorResult.requestId;
      if (!asset || (sourceSelectorResult.mode === 'chain' && !chain)) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.provider_unavailable,
          }),
          message: intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          }),
        });
        onSourceSelectorResultHandled?.();
        return;
      }
      if (chain) {
        handleSelectSource(asset, chain);
      } else {
        handleSelectToken(asset);
      }
      onSourceSelectorResultHandled?.();
    }, [
      handleSelectSource,
      handleSelectToken,
      intl,
      onSourceSelectorResultHandled,
      sourceSelectorResult,
      supportedAssets,
    ]);

    const pendingSelection = useMemo(() => {
      if (!sourceSelectorResult || !supportedAssets) {
        return null;
      }
      const asset = supportedAssets.find(
        (item) => item.symbol === sourceSelectorResult.assetSymbol,
      );
      if (!asset) {
        return null;
      }
      const chain =
        sourceSelectorResult.mode === 'chain'
          ? asset.chains.find(
              (item) =>
                item.chain_type === sourceSelectorResult.chainType &&
                item.chain_id === sourceSelectorResult.chainId,
            )
          : pickUnifoldChainForAsset(asset, selection?.chain);
      return chain ? { asset, chain } : null;
    }, [selection?.chain, sourceSelectorResult, supportedAssets]);
    const displaySelection = pendingSelection ?? selection;
    const chain = displaySelection?.chain;
    const minimumDepositAmount = `$${chain?.minimum_deposit_amount_usd ?? 3}`;
    const receiveAsset = supportedAssets?.find(
      (asset) =>
        asset.symbol.toUpperCase() ===
        UNIFOLD_ARBITRUM_USDC_SYMBOL.toUpperCase(),
    );
    const receiveNetwork = isHyperCoreDestination
      ? undefined
      : receiveAsset?.chains.find(
          (item) => item.chain_id === UNIFOLD_ARBITRUM_CHAIN_ID,
        );
    const receiveNetworkIconUri = isHyperCoreDestination
      ? HYPERLIQUID_NETWORK_ICON_URI
      : receiveNetwork?.icon_url;
    const receiveNetworkName = isHyperCoreDestination
      ? 'HyperCore'
      : receiveNetwork?.chain_name;
    // Both HyperCore destinations deliver USDC. Until the account mode has
    // picked one, show the plain symbol rather than guess the Perp marker.
    const receiveTokenSymbol = isHyperCoreDestination
      ? ((destination && getUnifoldHyperCoreTokenSymbol(destination)) ??
        UNIFOLD_HYPERCORE_USDC_SPOT_SYMBOL)
      : UNIFOLD_ARBITRUM_USDC_SYMBOL;
    const useCompactLayout = useDialogHeader || useExternalHeader;
    const historyCardEnabled = Boolean(
      onOpenTracker && recipientAddress && isLiveAccountAligned,
    );
    const historyCardVisible =
      historyCardEnabled && historyCardPlacement !== 'hidden';

    useEffect(() => {
      const previousExecutionTerminal = previousExecutionTerminalRef.current;
      const nextExecutionTerminal = new Map<string, boolean>();
      const newlyTerminalExecutionIds: string[] = [];
      sessionExecutions.forEach((item) => {
        if (
          item.terminal &&
          previousExecutionTerminal.get(item.executionId) === false
        ) {
          newlyTerminalExecutionIds.push(item.executionId);
        }
        nextExecutionTerminal.set(item.executionId, item.terminal);
      });
      previousExecutionTerminalRef.current = nextExecutionTerminal;
      if (newlyTerminalExecutionIds.length) {
        const observedAt = Date.now();
        setTerminalObservedAt((current) => {
          const next = new Map(current);
          newlyTerminalExecutionIds.forEach((executionId) => {
            next.set(executionId, observedAt);
          });
          return next;
        });
      }
    }, [sessionExecutions]);

    useEffect(() => {
      previousExecutionTerminalRef.current.clear();
      setTerminalObservedAt(new Map());
    }, [recipientAddress]);

    const { trackedExecutions, nextTerminalExpiryAt } = useMemo(() => {
      if (!historyCardEnabled) {
        return {
          trackedExecutions: [],
          nextTerminalExpiryAt: null,
        };
      }
      const now = Math.max(historyCardNow, Date.now());
      const recentTerminalCutoff = now - RECENT_TERMINAL_WINDOW_MS;
      const seenExecutionIds = new Set<string>();
      let nextExpiryAt: number | null = null;
      const executions = sessionExecutions.filter((item) => {
        if (seenExecutionIds.has(item.executionId)) {
          return false;
        }
        seenExecutionIds.add(item.executionId);
        if (!item.terminal) {
          return true;
        }
        const presentedAt =
          terminalObservedAt.get(item.executionId) ??
          parseUnifoldExecutionCreatedAtMs(item.createdAt);
        if (presentedAt === null || presentedAt < recentTerminalCutoff) {
          return false;
        }
        const expiresAt = presentedAt + RECENT_TERMINAL_WINDOW_MS;
        nextExpiryAt =
          nextExpiryAt === null ? expiresAt : Math.min(nextExpiryAt, expiresAt);
        return true;
      });
      return {
        trackedExecutions: executions,
        nextTerminalExpiryAt: nextExpiryAt,
      };
    }, [
      historyCardEnabled,
      historyCardNow,
      sessionExecutions,
      terminalObservedAt,
    ]);

    useEffect(() => {
      if (nextTerminalExpiryAt === null) {
        return;
      }
      const timer = setTimeout(
        () => setHistoryCardNow(Date.now()),
        Math.max(0, nextTerminalExpiryAt - Date.now() + 1),
      );
      return () => clearTimeout(timer);
    }, [nextTerminalExpiryAt]);

    const trackedExecutionCount = trackedExecutions.length;
    const pendingExecutionCount = trackedExecutions.filter(
      (item) => !item.terminal,
    ).length;

    useEffect(() => {
      if (!historyCardVisible) {
        return;
      }
      trackedExecutions
        .filter((item) => item.status === 'succeeded')
        .forEach(acknowledgePresentedExecution);
    }, [acknowledgePresentedExecution, historyCardVisible, trackedExecutions]);

    const historyCard = onOpenTracker ? (
      <UnifoldDepositHistoryCard
        trackedCount={trackedExecutionCount}
        onPress={onOpenTracker}
      />
    ) : null;
    const inPageFooter = historyCardPlacement === 'pageFooter';
    const historyCardHidden = historyCardPlacement === 'hidden';
    // Reserve the fixed footer before first paint so the centered dialog does
    // not resize after an onLayout measurement. The frame supplies the $3 gap.
    const historyCardReserve =
      historyCard && !inPageFooter && !historyCardHidden
        ? getTokenValue(UNIFOLD_HISTORY_CARD_HEIGHT, 'size') +
          getTokenValue(HISTORY_CARD_BOTTOM_PADDING, 'space')
        : undefined;

    useEffect(() => {
      onPendingExecutionCountChange?.(pendingExecutionCount);
    }, [onPendingExecutionCountChange, pendingExecutionCount]);

    const withContentFrame = (body: React.ReactNode) => (
      <>
        {useDialogHeader ? (
          <Dialog.Header
            title={intl.formatMessage({
              id: ETranslations.perp_unifold_transfer_crypto__title,
            })}
          />
        ) : null}
        <Stack pb={inPageFooter ? undefined : '$3'}>
          <BodyFrame maxHeight={bodyMaxHeight}>
            <Stack pb={historyCardReserve}>{body}</Stack>
          </BodyFrame>
          {!inPageFooter && !historyCardHidden && historyCard ? (
            <Stack
              position="absolute"
              left="$0"
              right="$0"
              bottom="$0"
              pb={HISTORY_CARD_BOTTOM_PADDING}
            >
              {historyCard}
            </Stack>
          ) : null}
        </Stack>
        {inPageFooter && historyCard ? (
          <Page.Footer>
            <Stack px="$4" pb="$6">
              {historyCard}
            </Stack>
          </Page.Footer>
        ) : null}
      </>
    );

    if (
      addressState.status === 'error' &&
      addressState.errorType !== 'network'
    ) {
      return withContentFrame(
        <YStack py="$8">
          <ErrorState
            errorType={addressState.errorType}
            sessionId={sessionId}
          />
        </YStack>,
      );
    }

    return withContentFrame(
      <YStack gap="$3">
        <UnifoldSourceSelector
          assets={supportedAssets}
          selection={displaySelection}
          loading={Boolean(assetsLoading && !selection)}
          onSelectToken={handleSelectToken}
          onSelectChain={handleSelectChain}
          onOpenMobileTokenSelector={onOpenMobileTokenSelector}
          onOpenMobileChainSelector={onOpenMobileChainSelector}
        />

        {addressState.status === 'error' &&
        addressState.errorType === 'network' ? (
          <YStack bg="$bgCriticalSubdued" borderRadius="$3" p="$3" gap="$1.5">
            <XStack alignItems="center" gap="$1.5">
              <Icon name="InfoCircleOutline" size="$4" color="$iconCritical" />
              <SizableText size="$bodySmMedium" color="$textCritical">
                {intl.formatMessage({
                  id: ETranslations.perp_unifold_failed_create_address__title,
                })}
              </SizableText>
            </XStack>
            <XStack alignItems="center" gap="$1.5">
              <Icon
                name="ClockTimeHistoryOutline"
                size="$3"
                color="$iconSubdued"
              />
              <SizableText size="$bodySm" color="$textSubdued">
                {intl.formatMessage(
                  {
                    id: ETranslations.perp_unifold_retry_automatically__desc,
                  },
                  { seconds: 5 },
                )}
              </SizableText>
            </XStack>
          </YStack>
        ) : null}

        {/* The address exists but its eligibility screen has not answered yet,
          so it stays hidden behind the QR skeleton. Says so rather than
          shimmering silently — and never claims the address itself failed. */}
        {(activationRetrying || modeCheckRetrying) &&
        addressState.status !== 'error' ? (
          <YStack bg="$bgCautionSubdued" borderRadius="$3" p="$3" gap="$1.5">
            <XStack alignItems="center" gap="$1.5">
              <Icon name="InfoCircleOutline" size="$4" color="$iconCaution" />
              <SizableText size="$bodySmMedium" color="$textCaution">
                {intl.formatMessage({
                  id: ETranslations.perp_unifold_verifying_eligibility__title,
                })}
              </SizableText>
            </XStack>
            <XStack alignItems="center" gap="$1.5">
              <Icon
                name="ClockTimeHistoryOutline"
                size="$3"
                color="$iconSubdued"
              />
              <SizableText size="$bodySm" color="$textSubdued">
                {intl.formatMessage(
                  {
                    id: ETranslations.perp_unifold_retry_automatically__desc,
                  },
                  { seconds: 5 },
                )}
              </SizableText>
            </XStack>
          </YStack>
        ) : null}

        <UnifoldDepositQRCard
          address={qrAddress}
          chainIconUri={chain?.icon_url}
          sourceTokenSymbol={displaySelection?.asset.symbol}
          sourceTokenIconUri={displaySelection?.asset.icon_url}
          receiveTokenSymbol={receiveTokenSymbol}
          receiveTokenIconUri={receiveAsset?.icon_url}
          receiveNetworkIconUri={receiveNetworkIconUri}
          showConversionRoute={!useCompactLayout}
          addressMinHeight={
            useDialogHeader ? DESKTOP_ADDRESS_MIN_HEIGHT : undefined
          }
          // The QR needs both the address and a chain selection. Scoped to
          // 'ready' so a genuine address failure still shows its terminal
          // message instead of shimmering forever.
          loading={
            Boolean(assetsLoading) ||
            Boolean(sourceSelectorResult) ||
            addressState.status === 'loading' ||
            (addressState.status === 'ready' && !displaySelection)
          }
        />

        {showActivationWarning ? (
          <XStack
            testID="perps-unifold-activation-warning"
            bg="$bgInfoSubdued"
            borderRadius="$3"
            p="$3"
            gap="$2"
            alignItems="center"
          >
            <Icon name="InfoCircleOutline" size="$4" color="$iconInfo" />
            <SizableText size="$bodySm" color="$textInfo" flex={1}>
              {activationFee
                ? intl.formatMessage(
                    {
                      id: ETranslations.perp_unifold_account_activation_fee__desc,
                    },
                    { amount: formatUnifoldUsd(activationFee) },
                  )
                : intl.formatMessage({
                    id: ETranslations.perp_unifold_account_activation_fee_unknown__desc,
                  })}
            </SizableText>
          </XStack>
        ) : null}

        <YStack
          testID="perps-unifold-processing-details"
          bg={useCompactLayout ? undefined : '$bgStrong'}
          borderWidth={useCompactLayout ? '$px' : undefined}
          borderColor={useCompactLayout ? '$borderSubdued' : undefined}
          borderRadius="$3"
          py="$2"
          overflow="hidden"
        >
          <DetailRow
            compact={useCompactLayout}
            label={intl.formatMessage({
              id: ETranslations.perp_unifold_minimum_deposit__title,
            })}
            value={minimumDepositAmount}
            tooltip={intl.formatMessage(
              {
                id: ETranslations.perp_unifold_minimum_deposit_network__desc,
              },
              { amount: minimumDepositAmount },
            )}
          />
          {useCompactLayout && displaySelection?.asset.symbol ? (
            <DepositRouteRow
              sourceTokenSymbol={displaySelection.asset.symbol}
              sourceNetworkName={chain?.chain_name}
              sourceTokenIconUri={displaySelection.asset.icon_url}
              sourceNetworkIconUri={chain?.icon_url}
              receiveTokenSymbol={receiveTokenSymbol}
              receiveNetworkName={receiveNetworkName}
              receiveTokenIconUri={receiveAsset?.icon_url}
              receiveNetworkIconUri={receiveNetworkIconUri}
            />
          ) : null}
          {useDialogHeader && !displaySelection?.asset.symbol ? (
            <XStack
              testID="perps-unifold-deposit-route-loading"
              px="$3"
              py="$1.5"
              alignItems="center"
              justifyContent="space-between"
              gap="$3"
            >
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                paddingBottom="$0.2"
              >
                {intl.formatMessage({
                  id: ETranslations.perp_unifold_conversion_route__title,
                })}
              </SizableText>
              <Skeleton height="$4" width="$32" />
            </XStack>
          ) : null}
          {useCompactLayout ? (
            <DetailRow
              compact
              label={intl.formatMessage({
                id: ETranslations.perp_unifold_third_party_conversion_fee__title,
              })}
              value={THIRD_PARTY_CONVERSION_FEE}
              tooltip={intl.formatMessage(
                {
                  id: ETranslations.perp_unifold_deposit_route__desc,
                },
                { fee: THIRD_PARTY_CONVERSION_FEE },
              )}
            />
          ) : null}
          <DetailRow
            compact={useCompactLayout}
            label={intl.formatMessage({
              id: ETranslations.perp_unifold_processing_time__title,
            })}
            value={formatUnifoldProcessingTime(
              chain?.estimated_processing_time,
              intl,
            )}
          />
          <DetailRow
            compact={useCompactLayout}
            label={intl.formatMessage({
              id: ETranslations.perp_unifold_max_slippage__title,
            })}
            value={`${intl.formatMessage({
              id: ETranslations.global_auto,
            })} • ${(chain?.max_slippage_percent ?? 0.25).toFixed(2)}%`}
          />
        </YStack>
      </YStack>,
    );
  },
);

UnifoldTransferContent.displayName = 'UnifoldTransferContent';
