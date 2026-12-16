import { Fragment, memo, useCallback, useEffect, useMemo, useRef } from 'react';

import BigNumber from 'bignumber.js';
import { AnimatePresence, MotiView } from 'moti';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Button,
  Empty,
  Icon,
  LottieView,
  ScrollView,
  Select,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import {
  useSwapFromTokenAmountAtom,
  useSwapManualSelectQuoteProvidersAtom,
  useSwapProviderSortAtom,
  useSwapQuoteCurrentEventProviderKeysAtom,
  useSwapQuoteCurrentEventReceivedCountAtom,
  useSwapQuoteCurrentSelectAtom,
  useSwapQuoteEventCompletedAtom,
  useSwapQuoteEventTotalCountAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSortedQuoteListAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  SWAP_INCOGNITO_QUOTE_PROVIDER_COUNT_CAP,
  buildSwapManualProviderSelectionIntent,
  buildSwapQuoteProviderKey,
  getSwapQuoteEventProgressTotalCount,
  hasSwapQuoteEventTotalCount,
  hasSwapZeroProviderQuoteEvent,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import {
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapProviderSort } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  ESwapTabSwitchType,
  type IFetchQuoteResult,
} from '@onekeyhq/shared/types/swap/types';

import {
  useSwapQuoteEventFetching,
  useSwapQuoteLoading,
} from '../hooks/useSwapState';
import { getSwapRawInputAmount } from '../utils/swapAmountUtils';
import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../utils/swapDesktopCardShadow';
import {
  getSwapQuoteLimitError,
  isSwapQuoteAvailable,
} from '../utils/swapErrorUtils';

import { SwapPreQuoteIntro } from './SwapPreQuoteIntro';
import SwapProviderListItem from './SwapProviderListItem';
import SwapRefreshButton from './SwapRefreshButton';

interface ISwapProviderListPanelProps {
  refreshAction: (manual?: boolean) => void;
  hasXmrQuoteAddresses: boolean;
  // Sits beside the mobile swap form as a third card: fills the host's height
  // instead of the desktop min/max, and uses the form cards' radius, paddings
  // and label size so the two columns line up.
  compact?: boolean;
}

// No halo in compact mode. On iOS a shadow on a view without a background is
// cast by every child, which blurred the panel's text and cards.
const SWAP_PROVIDER_PANEL_COMPACT_PROPS = {
  flex: 1,
  minHeight: 0,
  maxHeight: undefined,
  borderRadius: '$3',
  backgroundColor: '$bgApp',
} as const;

// CSS property names: the web animation driver writes these keys into the
// CSS transition as they are. The fill is not one of them: Chrome runs a
// background-color transition on the compositor, which can paint its start
// color again for a frame as it ends, a flash. The intro's fill fades through
// a layer's opacity instead.
const PANEL_FRAME_ANIMATE_ONLY = ['border-color', 'box-shadow'];
// The intro sets its own height, so the frame neither holds nor caps it.
const INTRO_FRAME_WEB_STYLE = { boxShadow: 'none', maxHeight: 'none' } as const;

// Animated wrapper for each provider item
const AnimatedProviderItem = memo(
  ({
    children,
    itemKey,
    isNewItem,
  }: {
    children: React.ReactNode;
    itemKey: string;
    isNewItem: boolean;
  }) => (
    <MotiView
      key={itemKey}
      from={
        isNewItem
          ? {
              opacity: 0,
              translateY: 8,
            }
          : undefined
      }
      animate={{
        opacity: 1,
        translateY: 0,
      }}
      transition={
        {
          type: 'timing',
          duration: 200,
        } as any
      }
    >
      {children}
    </MotiView>
  ),
);
AnimatedProviderItem.displayName = 'AnimatedProviderItem';

// Animated skeleton item - matches real card dimensions
const AnimatedSkeletonItem = memo(({ index }: { index: number }) => (
  <MotiView
    from={{
      opacity: 0,
      translateY: 8,
    }}
    animate={{
      opacity: 1,
      translateY: 0,
    }}
    exit={{
      opacity: 0,
      translateY: -8,
    }}
    transition={
      {
        type: 'timing',
        duration: 200,
        delay: index * 80,
      } as any
    }
  >
    <Stack
      borderRadius="$4"
      my="$2"
      overflow="hidden"
      borderCurve="continuous"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
    >
      <Skeleton height={102} radius="square" />
    </Stack>
  </MotiView>
));
AnimatedSkeletonItem.displayName = 'AnimatedSkeletonItem';

const SWAP_PANEL_FEATURES = [
  {
    icon: 'Shield2CheckSolid',
    id: ETranslations.description_sim_swap_mev_protection,
  },
  {
    icon: 'SplitSolid',
    id: ETranslations.description_sim_swap_smart_routing,
  },
  {
    icon: 'HandCoinsSolid',
    id: ETranslations.description_sim_swap_high_liquidity,
  },
] as const;

const SWAP_PANEL_TITLE_IDS = [
  ETranslations.swap_provider_panel_title_line1,
  ETranslations.swap_provider_panel_title_line2,
] as const;

const swapPanelStyles = StyleSheet.create({
  compactTitle: {
    fontSize: 24,
    fontWeight: '900',
    lineHeight: 30,
    letterSpacing: -0.4,
  },
});

const SwapPanelBadge = ({
  highlighted,
  children,
}: {
  highlighted?: boolean;
  children: string;
}) => (
  <XStack
    px="$2.5"
    py="$1"
    borderRadius="$full"
    borderWidth={1}
    borderColor={highlighted ? '$borderSuccessSubdued' : '$borderSubdued'}
    bg={highlighted ? '$bgSuccessSubdued' : undefined}
    alignItems="center"
    gap="$2"
  >
    {highlighted ? (
      <Stack width={8} height={8} borderRadius="$full" bg="$iconSuccess" />
    ) : null}
    <SizableText
      color={highlighted ? '$textSuccess' : '$textSubdued'}
      fontSize={10}
      fontWeight="700"
      textTransform="uppercase"
      letterSpacing={0.8}
    >
      {children}
    </SizableText>
  </XStack>
);

const SwapProviderListPanel = ({
  refreshAction,
  hasXmrQuoteAddresses,
  compact,
}: ISwapProviderListPanelProps) => {
  const intl = useIntl();
  const [swapSortedList] = useSwapSortedQuoteListAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount] = useSwapToTokenAmountAtom();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const rawFromTokenAmount = fromToken
    ? getSwapRawInputAmount(fromTokenAmount.value, fromToken, 'down')
    : fromTokenAmount.value;
  const [toToken] = useSwapSelectToTokenAtom();
  const [manualSelectQuoteProvider, setSwapManualSelect] =
    useSwapManualSelectQuoteProvidersAtom();
  const [providerSort, setProviderSort] = useSwapProviderSortAtom();
  const [settingsPersist] = useSettingsPersistAtom();
  const [{ swapIncognitoMode }] = useSettingsAtom();
  const [currentSelectQuote] = useSwapQuoteCurrentSelectAtom();
  const selectedProviderInfo =
    currentSelectQuote?.info ?? manualSelectQuoteProvider?.info;
  const selectedProviderKey = selectedProviderInfo
    ? `${selectedProviderInfo.provider}-${selectedProviderInfo.providerName}`
    : undefined;
  const quoteLoading = useSwapQuoteLoading();
  const quoteEventFetching = useSwapQuoteEventFetching();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [quoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const [currentEventReceivedCount] =
    useSwapQuoteCurrentEventReceivedCountAtom();
  const [currentEventProviderKeys] = useSwapQuoteCurrentEventProviderKeysAtom();
  const currentEventProviderKeySet = useMemo(
    () => new Set(currentEventProviderKeys),
    [currentEventProviderKeys],
  );
  const quoteListForDisplay = useMemo(
    () =>
      quoteEventTotalCount.count > 0
        ? swapSortedList.filter((item) =>
            currentEventProviderKeySet.has(buildSwapQuoteProviderKey(item)),
          )
        : swapSortedList,
    [currentEventProviderKeySet, quoteEventTotalCount.count, swapSortedList],
  );
  const hasZeroProviderEvent = hasSwapZeroProviderQuoteEvent({
    quoteEventTotalCount,
  });

  // Cache the previous list to show during refresh (prevents flash to empty)
  const cachedListRef = useRef<IFetchQuoteResult[]>([]);
  // Track if this is first load vs refresh
  const hadPreviousQuotesRef = useRef(false);
  // Track quote context changes to reset cache
  const quoteInputAmount =
    fromTokenAmount.isInput || !toTokenAmount.isInput
      ? fromTokenAmount.value
      : toTokenAmount.value;
  const prevQuoteContextKeyRef = useRef('');
  const currentQuoteContextKey = `${swapTypeSwitch}-${
    fromToken?.networkId ?? ''
  }-${fromToken?.contractAddress ?? ''}-${toToken?.networkId ?? ''}-${
    toToken?.contractAddress ?? ''
  }-${quoteInputAmount}`;
  // Track if we're in a refresh cycle (list was cleared but we had data)
  const isRefreshingRef = useRef(false);
  // Track quote event id changes to detect new quote cycles (OK-49718)
  const prevQuoteEventIdRef = useRef(quoteEventTotalCount.eventId);
  // Track if waiting for new quote to prevent flash to empty state (OK-49718)
  const isWaitingForNewQuoteRef = useRef(false);

  // ScrollView ref for auto-scrolling to selected provider (OK-49778)
  const scrollViewRef = useRef<{
    scrollTo: (options: { y: number; animated?: boolean }) => void;
  } | null>(null);
  // Track previous loading state for detecting when loading completes
  const prevIsLoadingRef = useRef(false);

  // Reset cache when tokens, swap type, or the user-entered amount changes.
  if (prevQuoteContextKeyRef.current !== currentQuoteContextKey) {
    prevQuoteContextKeyRef.current = currentQuoteContextKey;
    cachedListRef.current = [];
    hadPreviousQuotesRef.current = false;
    isRefreshingRef.current = false;
    isWaitingForNewQuoteRef.current = true;
  }

  // A new event for the same quote context is usually an auto-refresh; keep the
  // previous list until the new event returns its first provider.
  if (prevQuoteEventIdRef.current !== quoteEventTotalCount.eventId) {
    prevQuoteEventIdRef.current = quoteEventTotalCount.eventId;
    isWaitingForNewQuoteRef.current = true;
  }

  const isLoading = quoteLoading || quoteEventFetching;

  if (!isLoading && quoteEventTotalCount.count === 0) {
    cachedListRef.current = [];
    hadPreviousQuotesRef.current = false;
    isRefreshingRef.current = false;
    isWaitingForNewQuoteRef.current = false;
  }

  // Detect refresh: list becomes empty while we had previous data
  if (
    quoteListForDisplay.length === 0 &&
    hadPreviousQuotesRef.current &&
    cachedListRef.current.length > 0
  ) {
    isRefreshingRef.current = true;
  }

  // Check if we should skip animation before updating the waiting state
  const wasWaitingForNewQuote = isWaitingForNewQuoteRef.current;

  // Update cache when we have new data
  if (quoteListForDisplay.length > 0) {
    cachedListRef.current = quoteListForDisplay;
    hadPreviousQuotesRef.current = true;
    isRefreshingRef.current = false;
    isWaitingForNewQuoteRef.current = false;
  }

  // Use cached list during refresh to prevent flash
  // Show cached data when: loading with empty list but had previous data, OR during refresh
  const displayList =
    !hasZeroProviderEvent &&
    (isLoading || isRefreshingRef.current) &&
    quoteListForDisplay.length === 0 &&
    cachedListRef.current.length > 0
      ? cachedListRef.current
      : quoteListForDisplay;

  // Track previous provider keys to determine which items are new
  const prevProviderKeysRef = useRef<Set<string>>(new Set());
  const currentProviderKeys = useMemo(
    () =>
      new Set(
        displayList.map(
          (item) => `${item.info.provider}-${item.info.providerName}`,
        ),
      ),
    [displayList],
  );

  // Determine if an item is new (wasn't in previous list)
  // Skip animation when transitioning from loading/waiting state (OK-49718)
  const isNewItemRef = useRef<Set<string>>(new Set());
  if (displayList.length > 0) {
    // If we were waiting for new quote, skip animation for the first batch
    if (wasWaitingForNewQuote || prevProviderKeysRef.current.size === 0) {
      isNewItemRef.current = new Set();
    } else {
      const newItems = new Set<string>();
      currentProviderKeys.forEach((key) => {
        if (!prevProviderKeysRef.current.has(key)) {
          newItems.add(key);
        }
      });
      isNewItemRef.current = newItems;
    }
    prevProviderKeysRef.current = currentProviderKeys;
  }

  const onSelectSortChange = useCallback(
    (value: ESwapProviderSort) => {
      setProviderSort(value);
    },
    [setProviderSort],
  );

  const swapProviderSortSelectItems = useMemo(
    () => [
      {
        label: intl.formatMessage({ id: ETranslations.provider_recommend }),
        value: ESwapProviderSort.RECOMMENDED,
      },
      {
        label: intl.formatMessage({ id: ETranslations.provider_sort_item_gas }),
        value: ESwapProviderSort.GAS_FEE,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.provider_sort_item_swap_duration,
        }),
        value: ESwapProviderSort.SWAP_DURATION,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.provider_sort_item_received,
        }),
        value: ESwapProviderSort.RECEIVED,
      },
    ],
    [intl],
  );

  const availableList = useMemo(
    () =>
      displayList.filter((item) =>
        isSwapQuoteAvailable(item, rawFromTokenAmount),
      ),
    [displayList, rawFromTokenAmount],
  );

  const unavailableList = useMemo(
    () =>
      displayList.filter(
        (item) => !isSwapQuoteAvailable(item, rawFromTokenAmount),
      ),
    [displayList, rawFromTokenAmount],
  );

  // Auto-scroll to selected provider when loading completes (OK-49778)
  useEffect(() => {
    const wasLoading = prevIsLoadingRef.current;
    prevIsLoadingRef.current = isLoading;

    // Only scroll when loading just completed (transition from loading to not loading)
    if (
      wasLoading &&
      !isLoading &&
      selectedProviderInfo &&
      availableList.length > 0
    ) {
      const selectedIndex = availableList.findIndex(
        (item) =>
          item.info.provider === selectedProviderInfo.provider &&
          item.info.providerName === selectedProviderInfo.providerName,
      );

      if (selectedIndex > 0 && scrollViewRef.current) {
        // Estimate item height: ~120px per item (including padding and margins)
        const estimatedItemHeight = 120;
        const scrollY = selectedIndex * estimatedItemHeight;
        // Add a small delay to ensure the list is rendered
        setTimeout(() => {
          scrollViewRef.current?.scrollTo({ y: scrollY, animated: true });
        }, 100);
      }
    }
  }, [isLoading, selectedProviderInfo, availableList]);

  const onSelectQuote = useCallback(
    (item: IFetchQuoteResult) => {
      setSwapManualSelect(buildSwapManualProviderSelectionIntent(item));
      defaultLogger.swap.providerChange.providerChange({
        changeFrom: selectedProviderInfo?.provider ?? '-',
        changeTo: item.info.provider,
      });
    },
    [setSwapManualSelect, selectedProviderInfo?.provider],
  );

  const renderItem = useCallback(
    (item: IFetchQuoteResult) => {
      const hasLimitError = !!getSwapQuoteLimitError({
        limit: item.limit,
        fromTokenAmount: rawFromTokenAmount,
      });
      // Preserve the existing Swap interaction for limited providers.
      const disabled =
        !hasLimitError && !isSwapQuoteAvailable(item, rawFromTokenAmount);
      const itemKey = buildSwapQuoteProviderKey(item);
      const isNewItem = isNewItemRef.current.has(itemKey);
      const selected = Boolean(
        item.info.provider === selectedProviderInfo?.provider &&
        item.info.providerName === selectedProviderInfo?.providerName,
      );
      const selectedByManual = Boolean(
        item.info.provider === manualSelectQuoteProvider?.info.provider &&
        item.info.providerName === manualSelectQuoteProvider?.info.providerName,
      );
      const autoOpenRoute = Boolean(selected && item.openRouterInfo);
      const autoOpenRouteTrigger = selectedByManual
        ? manualSelectQuoteProvider
        : selectedProviderKey;
      return (
        <AnimatedProviderItem
          key={itemKey}
          itemKey={itemKey}
          isNewItem={isNewItem}
        >
          <SwapProviderListItem
            onPress={
              !disabled
                ? () => {
                    onSelectQuote(item);
                  }
                : undefined
            }
            selected={selected}
            autoOpenRoute={autoOpenRoute}
            autoOpenRouteTrigger={autoOpenRouteTrigger}
            routeCollapseTrigger={selectedProviderKey}
            fromTokenAmount={fromTokenAmount.value}
            fromToken={fromToken}
            toToken={toToken}
            providerResult={item}
            currencySymbol={settingsPersist.currencyInfo.symbol}
            disabled={disabled}
          />
        </AnimatedProviderItem>
      );
    },
    [
      fromToken,
      fromTokenAmount,
      rawFromTokenAmount,
      onSelectQuote,
      manualSelectQuoteProvider,
      selectedProviderKey,
      selectedProviderInfo?.provider,
      selectedProviderInfo?.providerName,
      settingsPersist.currencyInfo.symbol,
      toToken,
    ],
  );

  const renderEmptyState = useCallback(
    () => (
      <Stack alignItems="center" justifyContent="center" py="$8">
        <Empty
          illustration="QuestionMark"
          title={intl.formatMessage({
            id: ETranslations.global_no_results,
          })}
        />
      </Stack>
    ),
    [intl],
  );

  // Compact only: the desktop panel shows SwapPreQuoteIntro instead.
  const renderInitialState = useCallback(
    () => (
      <XStack
        overflow="hidden"
        px="$5"
        py="$5"
        gap="$4"
        justifyContent="space-between"
      >
        {/* Left Column */}
        <YStack width="45%" gap="$9" mt="$2">
          {/* Title */}
          <YStack>
            {SWAP_PANEL_TITLE_IDS.map((id) => (
              <SizableText
                key={id}
                color="$text"
                style={swapPanelStyles.compactTitle}
                $platform-web={{
                  // @ts-ignore
                  WebkitTextStroke: '0.3px currentColor',
                }}
              >
                {intl.formatMessage({ id })}
              </SizableText>
            ))}
          </YStack>

          {/* Badges */}
          <XStack gap="$1.5" flexWrap="wrap" alignItems="center">
            <SwapPanelBadge highlighted>
              {intl.formatMessage({
                id: ETranslations.swap_provider_panel_badge_dexs,
              })}
            </SwapPanelBadge>
            <SwapPanelBadge>
              {intl.formatMessage({
                id: ETranslations.swap_provider_panel_badge_chains,
              })}
            </SwapPanelBadge>
          </XStack>
        </YStack>

        {/* Right Column - Feature List */}
        <YStack width="50%" justifyContent="center" gap="$6">
          {SWAP_PANEL_FEATURES.map(({ icon, id }, index) => (
            <Fragment key={id}>
              {index > 0 ? (
                <Stack
                  ml="$10"
                  height={0.5}
                  bg="$borderSubdued"
                  opacity={0.5}
                />
              ) : null}
              <XStack alignItems="center" gap="$3">
                <Icon
                  name={icon}
                  size="$7"
                  color="$iconSuccess"
                  flexShrink={0}
                />
                <SizableText flex={1} size="$headingSm" color="$text">
                  {intl.formatMessage({ id })}
                </SizableText>
              </XStack>
            </Fragment>
          ))}
        </YStack>
      </XStack>
    ),
    [intl],
  );

  const hasFromAndToToken = fromToken && toToken;
  const hasFromAmount =
    fromTokenAmount.value &&
    !new BigNumber(fromTokenAmount.value).isZero() &&
    !new BigNumber(fromTokenAmount.value).isNaN();
  const shouldShowContent = hasFromAndToToken && hasFromAmount;

  // Clear cache immediately when content should not be displayed (e.g., amount cleared)
  // This prevents stale list data from persisting during AnimatePresence exit
  if (!shouldShowContent) {
    cachedListRef.current = [];
    hadPreviousQuotesRef.current = false;
    isRefreshingRef.current = false;
  }

  const hasQuotes = displayList.length > 0;
  const quoteEventProgressTotalCount = useMemo(
    () =>
      getSwapQuoteEventProgressTotalCount({
        quoteEventTotalCount,
        maxQuoteCount:
          swapIncognitoMode &&
          swapTypeSwitch !== ESwapTabSwitchType.LIMIT &&
          swapTypeSwitch !== ESwapTabSwitchType.STOCK
            ? SWAP_INCOGNITO_QUOTE_PROVIDER_COUNT_CAP
            : undefined,
      }),
    [quoteEventTotalCount, swapIncognitoMode, swapTypeSwitch],
  );

  // Whether the SSE total event has been received
  const hasReceivedTotal = hasSwapQuoteEventTotalCount({
    quoteEventTotalCount: quoteEventProgressTotalCount,
    quoteEventCompleted,
  });
  const isWaitingForTotal =
    !hasReceivedTotal && (hasXmrQuoteAddresses || isLoading);
  const isZeroProviderFetching = hasZeroProviderEvent && quoteEventFetching;
  // Number of skeleton placeholders for providers not yet received
  const remainingSkeletonCount =
    hasReceivedTotal && quoteEventFetching
      ? Math.max(
          0,
          quoteEventProgressTotalCount.count - currentEventReceivedCount,
        )
      : 0;

  const contentArea = (
    <AnimatePresence>
      {/* Cover quote preparation while the required addresses are available. */}
      {shouldShowContent &&
      !hasQuotes &&
      (isWaitingForTotal || isZeroProviderFetching) ? (
        <MotiView
          key="spinner"
          from={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'timing', duration: 150 } as any}
          exitTransition={{ type: 'timing', duration: 0 } as any}
        >
          <YStack alignItems="center" justifyContent="center" py="$16" gap="$3">
            <LottieView
              source={require('@onekeyhq/kit/assets/animations/swap_loading.json')}
              autoPlay
              loop
              style={{
                width: 48,
                height: 20,
              }}
            />
            <SizableText size="$bodyLgMedium" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.swap_page_button_fetching_quotes,
              })}
            </SizableText>
          </YStack>
        </MotiView>
      ) : null}

      {/* Phase 2+3: Data cards + skeleton placeholders for remaining */}
      {shouldShowContent &&
      (hasQuotes ||
        (hasReceivedTotal && quoteEventFetching && !isZeroProviderFetching)) ? (
        <MotiView
          key="content"
          from={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'timing', duration: 150 } as any}
          exitTransition={{ type: 'timing', duration: 0 } as any}
        >
          <YStack px={compact ? '$3.5' : '$5'} pb={compact ? '$2' : '$5'}>
            {/* Available Providers */}
            {availableList.length > 0 ? (
              <YStack>{availableList.map((item) => renderItem(item))}</YStack>
            ) : null}

            {/* Skeleton placeholders for providers not yet received */}
            {remainingSkeletonCount > 0 ? (
              <YStack>
                {Array.from({ length: remainingSkeletonCount }).map(
                  (_, index) => (
                    <AnimatedSkeletonItem
                      key={`skeleton-${index}`}
                      index={index}
                    />
                  ),
                )}
              </YStack>
            ) : null}

            {/* Unavailable Providers */}
            {unavailableList.length > 0 ? (
              <YStack>
                <MotiView
                  from={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={
                    {
                      type: 'timing',
                      duration: 200,
                    } as any
                  }
                >
                  <SizableText
                    size="$bodySmMedium"
                    color="$textSubdued"
                    px="$1"
                    pt="$3"
                    pb="$1"
                  >
                    {intl.formatMessage({
                      id: ETranslations.provider_unavailable,
                    })}
                  </SizableText>
                </MotiView>
                {unavailableList.map((item) => renderItem(item))}
              </YStack>
            ) : null}
          </YStack>
        </MotiView>
      ) : null}

      {/* Empty state when no provider results or active requests remain. */}
      {shouldShowContent &&
      !hasQuotes &&
      !isWaitingForTotal &&
      !quoteEventFetching
        ? renderEmptyState()
        : null}
    </AnimatePresence>
  );

  // Before a quote the desktop card explains Swap on a plain fill, without the
  // list's border and halo; the frame fades between the two.
  const showIntro = !shouldShowContent && !compact;

  return (
    <YStack
      minHeight={showIntro ? undefined : 480}
      maxHeight={820}
      borderRadius="$6"
      borderWidth={1}
      borderColor={showIntro ? 'transparent' : '$borderSubdued'}
      elevationAndroid="$1"
      $platform-web={{
        ...SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
        // Limit max height to viewport height minus some spacing
        maxHeight: 'calc(100vh - 200px)',
        ...(showIntro ? INTRO_FRAME_WEB_STYLE : undefined),
      }}
      style={
        compact || showIntro ? undefined : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE
      }
      transition={compact ? undefined : 'smooth'}
      animateOnly={compact ? undefined : PANEL_FRAME_ANIMATE_ONLY}
      {...(compact ? SWAP_PROVIDER_PANEL_COMPACT_PROPS : undefined)}
    >
      {compact ? null : (
        // The intro's plain fill. It covers the border too, as the frame's
        // own background would, and the content paints over it.
        <Stack
          position="absolute"
          top={-1}
          right={-1}
          bottom={-1}
          left={-1}
          borderRadius="$6"
          bg="$bgSubdued"
          opacity={showIntro ? 1 : 0}
          transition="smooth"
          animateOnly={ANIMATE_ONLY_OPACITY}
          pointerEvents="none"
          aria-hidden
        />
      )}
      {shouldShowContent ? (
        <XStack
          px={compact ? '$3.5' : '$6'}
          pt={compact ? '$2.5' : '$6'}
          pb={compact ? '$0' : '$3'}
          alignItems="center"
          justifyContent="space-between"
        >
          <SizableText
            size={compact ? '$bodyMd' : '$headingLg'}
            color={compact ? '$textSubdued' : '$text'}
          >
            {intl.formatMessage({ id: ETranslations.Limit_info_provider })}
          </SizableText>
          {quoteLoading ? (
            <Skeleton width={18} height={18} radius="round" />
          ) : (
            <SwapRefreshButton
              refreshAction={refreshAction}
              disabled={!hasQuotes}
            />
          )}
        </XStack>
      ) : null}

      {/* Sort Selector */}
      {shouldShowContent && hasQuotes ? (
        <XStack px={compact ? '$3.5' : '$5'} pt={compact ? '$2' : '$3'}>
          <Select
            testID="swap-select"
            title={intl.formatMessage({
              id: ETranslations.provider_sort_title,
            })}
            items={swapProviderSortSelectItems}
            onChange={onSelectSortChange}
            value={providerSort}
            renderTrigger={({ value, label, placeholder }) => (
              <Button
                testID="swap-btn"
                alignSelf="flex-start"
                variant="tertiary"
                size="small"
                icon="FilterSortSolid"
                iconAfter="ChevronDownSmallOutline"
              >
                <SizableText size="$bodySm">
                  {value ? label : placeholder}
                </SizableText>
              </Button>
            )}
          />
        </XStack>
      ) : null}

      {/* Initial state - no tokens/amount selected - rendered outside ScrollView */}
      {!shouldShowContent && compact ? (
        <Stack flex={1} justifyContent="center">
          {renderInitialState()}
        </Stack>
      ) : null}
      {showIntro ? <SwapPreQuoteIntro /> : null}

      {/* ScrollView only shown when content is available */}
      {shouldShowContent ? (
        <ScrollView
          flex={1}
          ref={scrollViewRef as any}
          nestedScrollEnabled
          // Beside the form on an unfolded phone the keyboard can be open; a
          // tap on a provider must select it, not only dismiss the keyboard.
          keyboardShouldPersistTaps="handled"
        >
          {contentArea}
        </ScrollView>
      ) : null}
    </YStack>
  );
};

export default memo(SwapProviderListPanel);
