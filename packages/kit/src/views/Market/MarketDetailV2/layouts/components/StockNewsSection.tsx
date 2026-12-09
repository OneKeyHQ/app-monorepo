import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Icon,
  Popover,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type {
  IMarketStockNewsItem,
  IMarketStockNewsResponse,
} from '@onekeyhq/shared/types/marketV2';

import { useStockDetail } from '../../hooks/StockDetailContext';
import { STOCK_DETAIL_HORIZONTAL_GUTTER } from '../stockDesktopLayoutConstants';

type IStockNewsRequestState = {
  data?: IMarketStockNewsResponse;
  status: 'pending' | 'success' | 'error';
};

type IStockNewsSectionVariant = 'desktop' | 'mobile';

// Desktop expands in place to everything fetched (twice its collapsed count);
// mobile shows the same set in a dialog.
const NEWS_FETCH_LIMIT = 16;
const NEWS_COLLAPSED_COUNT: Record<IStockNewsSectionVariant, number> = {
  desktop: 8,
  mobile: 4,
};
// Native sizes the list dialog itself (boundedSheetLayout); web has no cap,
// so the list scrolls within this height there.
const NEWS_DIALOG_LIST_WEB_MAX_HEIGHT = 480;
// Caps press-release summaries so the hover preview stays within the page.
const NEWS_PREVIEW_SUMMARY_MAX_LINES = 12;
// Waits for the pointer to settle so scrolling past headlines does not flash
// previews.
const NEWS_PREVIEW_HOVER = { delay: { open: 300 } } as const;
const NEWS_PREVIEW_PANEL_PROPS = { width: 360 } as const;
// A little more breathing room than the default 8px from the headline's end,
// and nudged up so the panel lines up closer to the row's meta line.
const NEWS_PREVIEW_OFFSET = { mainAxis: 16, crossAxis: -8 } as const;
// Older headlines read better as a date than as "3 months ago".
const NEWS_RELATIVE_TIME_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const NEWS_META_DIVIDER_HEIGHT = 10;
// 16pt meta + 4pt gap + two 24pt title lines.
const NEWS_SKELETON_HEIGHT = 68;

function useNewsPublishedTime() {
  const { formatDate, formatDistanceToNowStrict } = useFormatDate();
  return useCallback(
    (publishedAt: string) => {
      const publishedDate = new Date(publishedAt);
      const age = Date.now() - publishedDate.getTime();
      if (
        Number.isFinite(age) &&
        age >= 0 &&
        age < NEWS_RELATIVE_TIME_MAX_AGE_MS
      ) {
        return formatDistanceToNowStrict(publishedDate);
      }
      return formatDate(publishedAt, { hideTimeForever: true });
    },
    [formatDate, formatDistanceToNowStrict],
  );
}

function StockNewsMeta({ source, time }: { source: string; time: string }) {
  return (
    <XStack gap="$2" alignItems="center">
      <SizableText size="$bodySm" color="$textSubdued">
        {source}
      </SizableText>
      <Stack
        width={1}
        height={NEWS_META_DIVIDER_HEIGHT}
        bg="$borderSubdued"
        flexShrink={0}
      />
      <SizableText size="$bodySm" color="$textSubdued">
        {time}
      </SizableText>
    </XStack>
  );
}

function StockNewsDetailDialogContent({
  item,
}: {
  item: IMarketStockNewsItem;
}) {
  const { formatDate } = useFormatDate();
  return (
    <YStack testID="stock-news-detail" gap="$3">
      <StockNewsMeta
        source={item.source}
        time={formatDate(item.publishedAt, { hideSeconds: true })}
      />
      {item.summary ? (
        <SizableText size="$bodyLg" color="$textSubdued">
          {item.summary}
        </SizableText>
      ) : null}
    </YStack>
  );
}

function useShowStockNewsDetail() {
  const intl = useIntl();
  return useCallback(
    (item: IMarketStockNewsItem) => {
      Dialog.show({
        title: item.title,
        renderContent: <StockNewsDetailDialogContent item={item} />,
        // Long press-release summaries can outgrow a phone screen; scroll
        // so the visit-website button stays reachable.
        boundedSheetLayout: true,
        showCancelButton: false,
        onConfirmText: intl.formatMessage({
          id: ETranslations.global_visit_website,
        }),
        // Keep the dialog open so the reader lands back on it after the browser.
        onConfirm: ({ preventClose }) => {
          preventClose();
          openUrlExternal(item.url);
        },
      });
    },
    [intl],
  );
}

function StockNewsPreviewContent({ item }: { item: IMarketStockNewsItem }) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  return (
    <YStack testID="stock-news-preview" p="$4" gap="$2">
      <StockNewsMeta
        source={item.source}
        time={formatDate(item.publishedAt, { hideSeconds: true })}
      />
      {item.summary ? (
        <SizableText
          size="$bodyMd"
          numberOfLines={NEWS_PREVIEW_SUMMARY_MAX_LINES}
        >
          {item.summary}
        </SizableText>
      ) : null}
      <XStack
        gap="$1"
        alignItems="center"
        alignSelf="flex-start"
        cursor="pointer"
        hoverStyle={{ opacity: 0.8 }}
        onPress={() => openUrlExternal(item.url)}
      >
        <SizableText size="$bodySmMedium" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_visit_website })}
        </SizableText>
        <Icon name="OpenOutline" size="$4" color="$iconSubdued" />
      </XStack>
    </YStack>
  );
}

function StockNewsItem({
  item,
  withPreview,
  onPress,
}: {
  item: IMarketStockNewsItem;
  withPreview: boolean;
  onPress: (item: IMarketStockNewsItem) => void;
}) {
  const formatPublishedTime = useNewsPublishedTime();
  const row = (
    <YStack
      testID={`stock-news-item-${item.id}`}
      maxWidth="100%"
      gap="$1"
      py="$2"
      cursor="pointer"
      hoverStyle={{ opacity: 0.8 }}
      pressStyle={{ opacity: 0.8 }}
      onPress={() => {
        onPress(item);
        // Returning false keeps the popover trigger from toggling the preview.
        return false;
      }}
    >
      <StockNewsMeta
        source={item.source}
        time={formatPublishedTime(item.publishedAt)}
      />
      <SizableText size="$bodyLgMedium">{item.title}</SizableText>
    </YStack>
  );
  if (!withPreview) {
    return row;
  }
  return (
    <Popover
      title={item.title}
      showHeader={false}
      usingSheet={false}
      hoverable={NEWS_PREVIEW_HOVER}
      placement="right-start"
      offset={NEWS_PREVIEW_OFFSET}
      floatingPanelProps={NEWS_PREVIEW_PANEL_PROPS}
      renderTrigger={row}
      renderContent={<StockNewsPreviewContent item={item} />}
    />
  );
}

function StockNewsList({
  items,
  withPreview = false,
  onPress,
}: {
  items: IMarketStockNewsItem[];
  withPreview?: boolean;
  onPress: (item: IMarketStockNewsItem) => void;
}) {
  return (
    // With previews, rows hug their headline so the popover opens right next
    // to the text instead of at the far edge of the column.
    <YStack gap="$2" alignItems={withPreview ? 'flex-start' : undefined}>
      {items.map((item) => (
        <StockNewsItem
          key={item.id}
          item={item}
          withPreview={withPreview}
          onPress={onPress}
        />
      ))}
    </YStack>
  );
}

export function StockNewsSection({
  variant = 'desktop',
}: {
  variant?: IStockNewsSectionVariant;
} = {}) {
  const { stockId } = useStockDetail();
  const intl = useIntl();
  const showDetail = useShowStockNewsDetail();
  const openNewsUrl = useCallback(
    (item: IMarketStockNewsItem) => openUrlExternal(item.url),
    [],
  );
  const collapsedCount = NEWS_COLLAPSED_COUNT[variant];
  const [isExpanded, setIsExpanded] = useState(false);
  useEffect(() => {
    setIsExpanded(false);
  }, [stockId]);
  const {
    result,
    isLoading,
    run: retry,
  } = usePromiseResult<IStockNewsRequestState>(
    async () => {
      if (!stockId) return { status: 'success' };
      try {
        const data =
          await backgroundApiProxy.serviceMarketV2.fetchMarketStockNews({
            stockId,
            limit: NEWS_FETCH_LIMIT,
          });
        return { data, status: 'success' };
      } catch (_error) {
        return { status: 'error' };
      }
    },
    [stockId],
    {
      initResult: { status: 'pending' },
      watchLoading: true,
      checkIsFocused: false,
    },
  );
  const newsResponse = result.data;
  const allNews = useMemo(() => {
    if (!newsResponse || newsResponse.stockId.toUpperCase() !== stockId) {
      return [];
    }
    return newsResponse.items;
  }, [newsResponse, stockId]);
  const isMobile = variant === 'mobile';
  const news = useMemo(
    () =>
      isExpanded && !isMobile ? allNews : allNews.slice(0, collapsedCount),
    [allNews, collapsedCount, isExpanded, isMobile],
  );

  let showMoreIcon:
    | 'ChevronTopSmallOutline'
    | 'ChevronDownSmallOutline'
    | undefined;
  if (!isMobile) {
    showMoreIcon = isExpanded
      ? 'ChevronTopSmallOutline'
      : 'ChevronDownSmallOutline';
  }

  const handleShowMore = useCallback(() => {
    if (!isMobile) {
      setIsExpanded((prev) => !prev);
      return;
    }
    // Mobile keeps the full list out of the page: headlines only, and a tap
    // goes straight to the source.
    Dialog.show({
      title: intl.formatMessage({ id: ETranslations.market_stock_news }),
      renderContent: platformEnv.isNative ? (
        <YStack testID="stock-news-dialog-list">
          <StockNewsList items={allNews} onPress={openNewsUrl} />
        </YStack>
      ) : (
        <Dialog.ScrollView
          testID="stock-news-dialog-list"
          maxHeight={NEWS_DIALOG_LIST_WEB_MAX_HEIGHT}
        >
          <StockNewsList items={allNews} onPress={openNewsUrl} />
        </Dialog.ScrollView>
      ),
      showFooter: false,
      disableDrag: true,
      boundedSheetLayout: true,
    });
  }, [allNews, intl, isMobile, openNewsUrl]);

  // A stock with no headlines hides the section; a failed request keeps it so
  // the reader can retry.
  if (!isLoading && result.status === 'success' && allNews.length === 0) {
    return null;
  }

  return (
    <YStack testID="stock-detail-news" px={STOCK_DETAIL_HORIZONTAL_GUTTER}>
      <YStack py="$8" gap="$4">
        <SizableText size="$headingXl">
          {intl.formatMessage({ id: ETranslations.market_stock_news })}
        </SizableText>
        {isLoading && news.length === 0 ? (
          <StockNewsSkeleton count={collapsedCount} />
        ) : null}
        {!isLoading && result.status === 'error' ? (
          <YStack
            height={336}
            alignItems="center"
            justifyContent="center"
            gap="$2"
          >
            <SizableText color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.global_unknown_error_retry_message,
              })}
            </SizableText>
            <Button
              testID="stock-news-retry"
              size="small"
              variant="tertiary"
              onPress={() => void retry()}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          </YStack>
        ) : null}
        {news.length > 0 ? (
          <StockNewsList
            items={news}
            // Desktop previews the summary on hover, so a click goes straight
            // to the source; mobile has no hover and opens the detail dialog.
            withPreview={!isMobile}
            onPress={isMobile ? showDetail : openNewsUrl}
          />
        ) : null}
        {allNews.length > collapsedCount ? (
          <Button
            testID="stock-news-more"
            size="small"
            variant="tertiary"
            alignSelf="flex-start"
            iconAfter={showMoreIcon}
            onPress={handleShowMore}
          >
            {intl.formatMessage({
              id:
                isExpanded && !isMobile
                  ? ETranslations.global_show_less
                  : ETranslations.global_show_more,
            })}
          </Button>
        ) : null}
      </YStack>
    </YStack>
  );
}

function StockNewsSkeleton({ count }: { count: number }) {
  return (
    <YStack gap="$2">
      {Array.from({ length: count }).map((_, index) => (
        <Skeleton key={index} width="100%" height={NEWS_SKELETON_HEIGHT} />
      ))}
    </YStack>
  );
}
