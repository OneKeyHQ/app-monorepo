import { useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Icon,
  NumberSizeableText,
  ScrollView,
  SearchBar,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  XStack,
  YStack,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { formatMarketStockListingLines } from '@onekeyhq/kit/src/utils/marketStockListingLines';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import { StockSelectorPopover } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/StockSelectorPopover';
import { useMarketStockSelectorList } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/useMarketStockSelectorList';
import { useStockDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext';
import { resolveMarketStockId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import { MarketStockAlwaysOpenIcon } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/MarketStockAlwaysOpenIcon';
import { isMarketStockAlwaysOpen } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/utils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapTestIDs } from '../../testIDs';
import { getSwapStockTokenDisplayName } from '../modal/SwapTokenSelectModal.utils';

import { useSwapStockSelection } from './SwapStockMarketProvider';
import { useSwapStockTradeContext } from './SwapStockTradeProvider';

import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

function StockTickerList({ closePopover }: { closePopover: () => void }) {
  const intl = useIntl();
  const { md } = useMedia();
  const { bottom } = useSafeAreaInsets();
  const isSheet = platformEnv.isNative || md;
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 500);
  const { stockId } = useStockDetail();
  const selection = useSwapStockSelection();
  const {
    items,
    isLoading,
    isError,
    canLoadMore,
    isLoadingMore,
    isLoadMoreError,
    isRevalidatingFirstPage,
    loadMore,
    refresh,
  } = useMarketStockSelectorList({ query: debouncedQuery });

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (
        isLoadMoreError ||
        isLoadingMore ||
        (!canLoadMore && !isRevalidatingFirstPage)
      ) {
        return;
      }
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      const distanceFromEnd =
        contentSize.height - contentOffset.y - layoutMeasurement.height;
      if (distanceFromEnd <= layoutMeasurement.height * 0.2) {
        void loadMore();
      }
    },
    [
      canLoadMore,
      isLoadMoreError,
      isLoadingMore,
      isRevalidatingFirstPage,
      loadMore,
    ],
  );

  return (
    <YStack
      testID="swap-stock-ticker-list"
      width={isSheet ? '100%' : 360}
      maxHeight={isSheet ? undefined : 674}
      flex={isSheet ? 1 : undefined}
    >
      <Stack px="$4" pt="$4" pb="$4">
        <SearchBar
          testID="swap-stock-ticker-search"
          autoFocus={!platformEnv.isNative}
          placeholder={intl.formatMessage({
            id: ETranslations.placeholder_stock_search,
          })}
          value={query}
          onChangeText={setQuery}
          containerProps={{ borderRadius: '$3' }}
          allowPaste={!query}
        />
      </Stack>
      <ScrollView
        nestedScrollEnabled
        flex={isSheet ? 1 : undefined}
        maxHeight={isSheet ? undefined : 604}
        contentContainerStyle={
          platformEnv.isNative ? { paddingBottom: bottom } : undefined
        }
        keyboardDismissMode={platformEnv.isNative ? 'on-drag' : 'none'}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <YStack px="$3" pb="$4">
          {isLoading && !items.length ? (
            <Stack h={180} justifyContent="center" alignItems="center">
              <Spinner />
            </Stack>
          ) : null}
          {isError ? (
            <Button
              testID="swap-stock-ticker-retry"
              variant="tertiary"
              onPress={() => void refresh()}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          ) : null}
          {!isLoading && !isError && !items.length && !canLoadMore ? (
            <YStack
              testID="swap-stock-ticker-empty"
              h={174}
              pt="$5"
              alignItems="center"
              justifyContent="flex-start"
              gap="$2"
            >
              <Icon
                name="SearchOutline"
                color="$iconSubdued"
                size="$8"
                mb="$1"
              />
              <SizableText size="$bodyLgMedium">
                {intl.formatMessage({ id: ETranslations.global_no_results })}
              </SizableText>
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                textAlign="center"
                maxWidth={280}
              >
                {intl.formatMessage({
                  id: ETranslations.empty_stock_search_description,
                })}
              </SizableText>
            </YStack>
          ) : (
            items.map((stock) => {
              // Lead with the company name over the ticker, like Market rows.
              const lines = formatMarketStockListingLines({
                name: stock.name,
                ticker: stock.symbol,
              });
              return (
                <XStack
                  key={stock.stockId}
                  testID={`swap-stock-ticker-${stock.stockId}`}
                  h={60}
                  px="$2.5"
                  gap="$2.5"
                  alignItems="center"
                  borderRadius="$3"
                  bg={stock.stockId === stockId ? '$bgActive' : undefined}
                  hoverStyle={{ bg: '$bgHover' }}
                  cursor="pointer"
                  onPress={() => {
                    if (!selection) return;
                    void selection.selectStock(stock, debouncedQuery);
                    closePopover();
                  }}
                >
                  {/*
                   * Token owns a memoized loading placeholder. An inline
                   * placeholder here changes react-native-web's image callback
                   * dependencies on every parent render and restarts an unchanged
                   * logo request, which is visible as a flash after cold start.
                   */}
                  <Token
                    size="lg"
                    tokenImageUri={stock.logoUrl}
                    symbol={stock.symbol}
                  />
                  <YStack flex={1} minWidth={0}>
                    <XStack alignItems="center" gap="$1" minWidth={0}>
                      <SizableText
                        size="$bodyLgMedium"
                        numberOfLines={1}
                        flexShrink={1}
                      >
                        {lines.title}
                      </SizableText>
                      {isMarketStockAlwaysOpen(stock) ? (
                        <MarketStockAlwaysOpenIcon />
                      ) : null}
                    </XStack>
                    <XStack alignItems="center" gap="$1" minWidth={0}>
                      {stock.tags?.filter(Boolean).map((tag) => (
                        <Badge
                          key={tag}
                          badgeType="default"
                          badgeSize="sm"
                          px="$1"
                          py="$0.5"
                          flexShrink={0}
                        >
                          <Badge.Text size="$bodyXs" lineHeight={12}>
                            {tag}
                          </Badge.Text>
                        </Badge>
                      ))}
                      {lines.subtitle ? (
                        <SizableText
                          size="$bodyMd"
                          color="$textSubdued"
                          numberOfLines={1}
                          ellipsizeMode="tail"
                          flexShrink={1}
                        >
                          {lines.subtitle}
                        </SizableText>
                      ) : null}
                    </XStack>
                  </YStack>
                  <YStack alignItems="flex-end">
                    <NumberSizeableText
                      size="$bodyLgMedium"
                      formatter="price"
                      formatterOptions={{ currency: '$' }}
                    >
                      {stock.price ?? '--'}
                    </NumberSizeableText>
                    <PriceChangePercentage size="$bodySm">
                      {stock.priceChange24hPercent ?? '--'}
                    </PriceChangePercentage>
                  </YStack>
                </XStack>
              );
            })
          )}
          {selection?.selecting ? <Spinner size="small" /> : null}
          {selection?.selectionError ? (
            <SizableText color="$textCritical" size="$bodyMd">
              {intl.formatMessage({
                id: ETranslations.global_unknown_error_retry_message,
              })}
            </SizableText>
          ) : null}
          {isLoadingMore ? (
            <Stack alignItems="center" py="$4">
              <Spinner size="small" />
            </Stack>
          ) : null}
          {!isLoadingMore && (canLoadMore || isLoadMoreError) ? (
            <Button
              testID="swap-stock-ticker-load-more"
              size="small"
              variant="tertiary"
              onPress={() => void loadMore()}
            >
              {intl.formatMessage({
                id: isLoadMoreError
                  ? ETranslations.global_retry
                  : ETranslations.global_more,
              })}
            </Button>
          ) : null}
        </YStack>
      </ScrollView>
    </YStack>
  );
}

function PreloadStockTickerList() {
  // Warm the selector list as soon as the Stocks page mounts: the sheet reads
  // its first page from the SWR cache and shows a centered spinner on a miss,
  // and the Market Home list may be older than the cache window. Opening the
  // sheet then renders rows immediately instead of flashing a loading state.
  useMarketStockSelectorList({ query: '' });
  return null;
}

export function SwapStockTickerSelector({
  readOnly = false,
}: {
  readOnly?: boolean;
}) {
  const intl = useIntl();
  const { md } = useMedia();
  const selection = useSwapStockSelection();
  const { stockDetail, stockPreview, stockId, isStockDetailError } =
    useStockDetail();
  const { currentStockToken } = useSwapStockTradeContext();
  const displayStockId = selection ? selection.displayStockId : stockId;
  const pendingPreview =
    selection?.pendingStock?.stockId.toUpperCase() ===
    displayStockId?.toUpperCase()
      ? selection?.pendingStock
      : undefined;
  const stock =
    displayStockId === stockId &&
    (!selection?.stockSelectionPending || !pendingPreview)
      ? (stockDetail ?? stockPreview)
      : undefined;
  const selectedStockPreview = selection?.selectedStockPreview;
  const committedPreview =
    selectedStockPreview?.stockId.toUpperCase() ===
    displayStockId?.toUpperCase()
      ? selectedStockPreview
      : undefined;
  const listPreview = pendingPreview ?? committedPreview;
  // The list item already carries the underlying stock's brand icon. Keep it
  // through the token and stock-detail transition instead of showing the old
  // stock or the issuer token's artwork.
  const stockLogoUri = listPreview?.logoUrl || stock?.logoUrl;
  // Once asset detail or the token's stock identity has failed nothing more
  // will arrive: fall back to the committed token's own stock metadata
  // instead of skeletons forever. Never while a selection is pending, so a
  // switch never shows the old stock.
  const fallbackToken =
    (isStockDetailError || selection?.identityResolutionError) &&
    !selection?.stockSelectionPending &&
    !stock &&
    currentStockToken &&
    (!displayStockId ||
      resolveMarketStockId(currentStockToken) === displayStockId)
      ? currentStockToken
      : undefined;
  const stockSymbol =
    listPreview?.symbol ||
    stock?.symbol ||
    (fallbackToken
      ? fallbackToken.stock?.underlyingAssetTicker ||
        displayStockId ||
        fallbackToken.symbol
      : displayStockId);
  const stockName =
    listPreview?.name ||
    stock?.name ||
    (fallbackToken
      ? getSwapStockTokenDisplayName({
          stock: fallbackToken.stock,
          tokenName: fallbackToken.name,
        })
      : undefined);
  // Lead with the company name over the ticker, like the Market stock rows.
  // Until the stock resolves the name is unknown, so the ticker waits in the
  // second line instead of jumping down once the name arrives.
  const identityResolved = Boolean(listPreview || stock || fallbackToken);
  const titleLines =
    identityResolved && stockSymbol
      ? formatMarketStockListingLines({ name: stockName, ticker: stockSymbol })
      : undefined;
  const subtitleText = titleLines ? titleLines.subtitle : stockSymbol;
  const stockSubtitleSize = md ? '$bodyMd' : '$bodyMdMedium';
  const trigger = (
    // eslint-disable-next-line props-checker/validator -- StockSelectorPopover supplies the trigger handlers.
    <XStack
      testID={SwapTestIDs.stockMarketTokenHeader}
      alignSelf={md || readOnly ? undefined : 'flex-start'}
      alignItems="center"
      gap="$3.5"
      minWidth={0}
      flexShrink={1}
      {...(!readOnly && {
        px: '$2',
        py: '$1',
        mx: '$-2',
        my: '$-1',
        borderRadius: '$full',
        cursor: platformEnv.isNativeAndroid ? undefined : 'pointer',
        hoverStyle: { bg: '$bgHover' },
      })}
    >
      {stockLogoUri || fallbackToken ? (
        // The fallback keeps the default icon rather than issuer artwork.
        <Token size="xl" tokenImageUri={stockLogoUri} symbol={stockSymbol} />
      ) : (
        <Skeleton width="$12" height="$12" borderRadius="$full" />
      )}
      <YStack minWidth={0} flexShrink={1}>
        {titleLines ? (
          <SizableText
            size={md && !readOnly ? '$headingLg' : '$headingXl'}
            numberOfLines={1}
          >
            {titleLines.title}
          </SizableText>
        ) : (
          <Skeleton width="$24" height="$6" mb="$1" />
        )}
        {subtitleText ? (
          <SizableText
            size={readOnly ? '$bodySm' : stockSubtitleSize}
            color="$textSubdued"
            numberOfLines={1}
          >
            {subtitleText}
          </SizableText>
        ) : null}
        {!titleLines && !subtitleText ? (
          <Skeleton width="$20" height="$4" />
        ) : null}
      </YStack>
      {readOnly ? null : (
        <Icon name="ChevronDownSmallOutline" size="$5" color="$iconSubdued" />
      )}
    </XStack>
  );
  if (readOnly) return trigger;
  return (
    // Keep the outer Popover trigger from stretching across the header row.
    <Stack alignSelf="flex-start" maxWidth="100%">
      <PreloadStockTickerList />
      <StockSelectorPopover
        onOpenChange={(open) => {
          if (open) selection?.cancelSelection();
        }}
        title={intl.formatMessage({
          id: ETranslations.placeholder_stock_search,
        })}
        showHeader={false}
        placement="bottom-start"
        floatingPanelProps={{ width: 360, borderRadius: '$4' }}
        sheetProps={{ snapPoints: [86], snapPointsMode: 'percent' }}
        renderContent={StockTickerList}
        renderTrigger={trigger}
      />
    </Stack>
  );
}
