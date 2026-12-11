import { useCallback, useEffect, useMemo, useState } from 'react';

import { groupBy } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Empty,
  IconButton,
  NumberSizeableText,
  Page,
  Pagination,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { INumberSizeableTextProps } from '@onekeyhq/components';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { TxHistorySectionHeader } from '@onekeyhq/kit/src/components/TxHistoryListView/TxHistorySectionHeader';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  SUBSIDY_RECENT_RECORD_LIMIT,
  dateGroupGap,
  desktopRecordHeight,
  getDesktopRecordPages,
  getRecordDay,
  getSubsidyCurrencyUnit,
  getSubsidyPageCount,
  getSubsidyPageSize,
  isSubsidyPagePastEnd,
  pagedDateHeaderHeight,
} from './subsidyRecordUtils';
import {
  useDesktopSubsidyHistory,
  useSubsidyHistoryPage,
  useSubsidyRecordsRefresh,
} from './useSubsidyRecords';

import type { ISubsidyAmount, ISubsidyRecordRow } from './subsidyRecordUtils';
import type { ISubsidyHistoryView, ISubsidyQuery } from './useSubsidyRecords';
import type { LayoutChangeEvent } from 'react-native';

export const subsidyRecordsCopy = {
  title: ETranslations.subsidy_records__title,
  empty: ETranslations.subsidy_records_empty__msg,
  loadFailed: ETranslations.subsidy_records_failed__msg,
  partial: ETranslations.subsidy_records_partial__msg,
};

const mobileRowSize = { height: 64, avatarSize: '$10' } as const;
const desktopRowSize = {
  height: desktopRecordHeight,
  avatarSize: '$8',
} as const;
type IRecordRowSize = typeof mobileRowSize | typeof desktopRowSize;

// An amount the server already converted, with the symbol of the currency it
// answered in. Nothing is converted here: the value is shown as received.
export function SubsidyAmount({
  amount,
  ...textProps
}: { amount: ISubsidyAmount } & Omit<
  INumberSizeableTextProps,
  'children' | 'formatter' | 'formatterOptions'
>) {
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  return (
    <NumberSizeableText
      {...textProps}
      // Amounts under 0.01 read as "< 0.01", never as zero.
      formatter="value"
      formatterOptions={{
        currency: getSubsidyCurrencyUnit({
          currency: amount.currency,
          currencyMap,
          userCurrency: currencyInfo,
        }),
      }}
    >
      {amount.value}
    </NumberSizeableText>
  );
}

function SubsidyRecordRow({
  record,
  rowSize,
}: {
  record: ISubsidyRecordRow;
  rowSize: IRecordRowSize;
}) {
  const intl = useIntl();
  const { height, avatarSize } = rowSize;
  return (
    <XStack
      minHeight={height}
      alignItems="center"
      gap="$3"
      testID="subsidy-record-row"
    >
      <Stack
        width={avatarSize}
        height={avatarSize}
        flexShrink={0}
        alignItems="center"
        justifyContent="center"
      >
        <NetworkAvatar networkId={record.networkId} size={avatarSize} />
      </Stack>
      <YStack flex={1} minWidth={0} gap="$0.5">
        <SizableText size="$headingSm" numberOfLines={1}>
          {intl.formatMessage({ id: record.titleId })}
        </SizableText>
        {record.accountLabel ? (
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {record.accountLabel}
          </SizableText>
        ) : null}
      </YStack>
      {record.amount ? (
        <SubsidyAmount
          amount={record.amount}
          size="$bodyMdMedium"
          color="$textSuccess"
          flexShrink={0}
        />
      ) : (
        <SizableText size="$bodyMdMedium" color="$textSubdued" flexShrink={0}>
          {record.statusId ? intl.formatMessage({ id: record.statusId }) : '—'}
        </SizableText>
      )}
    </XStack>
  );
}

function SubsidyRecordList({
  items,
  rowSize = mobileRowSize,
  dateHeaderHeight = 24,
}: {
  items: ISubsidyRecordRow[];
  rowSize?: IRecordRowSize;
  dateHeaderHeight?: number;
}) {
  const groups = groupBy(items, getRecordDay);
  return (
    <YStack gap={dateGroupGap}>
      {Object.entries(groups).map(([date, records]) => (
        <YStack key={date}>
          <TxHistorySectionHeader
            title={date}
            px="$0"
            minHeight={dateHeaderHeight}
          />
          {records.map((record) => (
            <SubsidyRecordRow
              key={record.id}
              record={record}
              rowSize={rowSize}
            />
          ))}
        </YStack>
      ))}
    </YStack>
  );
}

function SubsidyRecordSkeleton({
  rowSize = mobileRowSize,
  rows = 3,
}: {
  rowSize?: IRecordRowSize;
  rows?: number;
}) {
  const { height, avatarSize } = rowSize;
  return (
    <YStack>
      {Array.from({ length: rows }, (_, index) => (
        <XStack key={index} minHeight={height} alignItems="center" gap="$3">
          <Skeleton width={avatarSize} height={avatarSize} radius="round" />
          <YStack flex={1} gap="$0.5">
            <Skeleton.HeadingSm />
            <Skeleton.BodySm />
          </YStack>
        </XStack>
      ))}
    </YStack>
  );
}

// Why the records on screen are not the whole, current answer.
type ISubsidyRecordsIssue = {
  message: ETranslations;
  testID: string;
};

// The records on screen come from an earlier request and the refresh after
// it failed: a record added since (a claim) is missing, so an empty list is
// not "no records". This outranks a partial result, which describes that
// earlier response. Otherwise a source failed and records may be missing.
// Either way what did load stays on screen and the retry asks again.
function getSubsidyRecordsIssue(
  query: ISubsidyQuery<ISubsidyHistoryView>,
): ISubsidyRecordsIssue | undefined {
  if (query.isRefreshError) {
    return {
      message: subsidyRecordsCopy.loadFailed,
      testID: 'subsidy-records-stale',
    };
  }
  if (query.data?.isPartial) {
    return {
      message: subsidyRecordsCopy.partial,
      testID: 'subsidy-records-partial',
    };
  }
  return undefined;
}

// Layout height of the tertiary retry button of `SubsidyRecordsNotice`: a
// 20px label and 4px paddings inside a 1px border, less its -5px margins.
const recordsNoticeHeight = 20;

// One row that names the issue next to the records that did load.
function SubsidyRecordsNotice({
  issue,
  onRetry,
  isRetrying,
  size = '$bodySm',
}: {
  issue: ISubsidyRecordsIssue;
  onRetry: () => void;
  isRetrying: boolean;
  size?: '$bodySm' | '$bodyMd';
}) {
  const intl = useIntl();
  return (
    <XStack
      alignItems="center"
      justifyContent="center"
      gap="$3"
      testID={issue.testID}
    >
      <SizableText
        size={size}
        color="$textSubdued"
        flexShrink={1}
        numberOfLines={1}
      >
        {intl.formatMessage({ id: issue.message })}
      </SizableText>
      <Button
        size="small"
        variant="tertiary"
        flexShrink={0}
        loading={isRetrying}
        onPress={onRetry}
        testID={`${issue.testID}-retry`}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </XStack>
  );
}

// `isRetrying` is for a state that stays on screen while its retry is in
// flight: the button shows the request and takes no second press.
function SubsidyLoadFailed({
  message,
  onRetry,
  isRetrying = false,
  testID,
}: {
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
  testID: string;
}) {
  const intl = useIntl();
  return (
    <YStack alignItems="center" gap="$3" py="$2" testID={testID}>
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
        {message}
      </SizableText>
      <Button
        size="small"
        loading={isRetrying}
        onPress={onRetry}
        testID={`${testID}-retry`}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </YStack>
  );
}

// Inline retry for the totals, which load separately from the record list:
// the summary fails as a whole whenever one of its sources is unavailable.
// `compact` keeps it to one row so the desktop sidebar does not grow.
function SubsidySummaryLoadFailed({
  onRetry,
  isRetrying,
  compact,
}: {
  onRetry: () => void;
  isRetrying: boolean;
  compact: boolean;
}) {
  const intl = useIntl();
  const message = intl.formatMessage({
    id: ETranslations.subsidy_summary_failed__msg,
  });
  const testID = 'subsidy-summary-error';
  if (!compact) {
    return (
      <SubsidyLoadFailed
        message={message}
        onRetry={onRetry}
        isRetrying={isRetrying}
        testID={testID}
      />
    );
  }
  return (
    <XStack mt="$2" alignItems="center" gap="$3" testID={testID}>
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        flex={1}
        minWidth={0}
        numberOfLines={1}
      >
        {message}
      </SizableText>
      <Button
        size="small"
        variant="tertiary"
        flexShrink={0}
        loading={isRetrying}
        onPress={onRetry}
        testID={`${testID}-retry`}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </XStack>
  );
}

// The retry of the totals, for both ways their request can fail: nothing has
// loaded, or the totals on screen are from an earlier request and could not
// be refreshed (after a claim they do not count it yet). Renders nothing
// while the totals are current.
export function SubsidySummaryIssue({
  query,
  compact = false,
}: {
  query: ISubsidyQuery<unknown>;
  compact?: boolean;
}) {
  if (!query.isError && !query.isRefreshError) {
    return null;
  }
  return (
    <SubsidySummaryLoadFailed
      compact={compact}
      onRetry={query.reload}
      // A failed refresh keeps its notice on screen while the retry runs.
      isRetrying={query.isFetching}
    />
  );
}

// The most recent records on the mobile overview.
export function SubsidyRecentRecords({
  query,
}: {
  query: ISubsidyQuery<ISubsidyHistoryView>;
}) {
  const intl = useIntl();
  const { data, isLoading, isError, isFetching, reload } = query;
  const issue = getSubsidyRecordsIssue(query);
  let content;
  if (isError) {
    content = (
      <SubsidyLoadFailed
        message={intl.formatMessage({ id: subsidyRecordsCopy.loadFailed })}
        onRetry={reload}
        testID="subsidy-records-error"
      />
    );
  } else if (isLoading || !data) {
    content = <SubsidyRecordSkeleton rows={1} />;
  } else if (data.items.length === 0) {
    // An incomplete or outdated result is not "no records": say what
    // happened instead.
    content = (
      <YStack minHeight={mobileRowSize.height} justifyContent="center">
        {issue ? (
          <SubsidyRecordsNotice
            issue={issue}
            size="$bodyMd"
            onRetry={reload}
            isRetrying={isFetching}
          />
        ) : (
          <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
            {intl.formatMessage({ id: subsidyRecordsCopy.empty })}
          </SizableText>
        )}
      </YStack>
    );
  } else {
    content = (
      <>
        <SubsidyRecordList
          items={data.items.slice(0, SUBSIDY_RECENT_RECORD_LIMIT)}
        />
        {issue ? (
          <SubsidyRecordsNotice
            issue={issue}
            onRetry={reload}
            isRetrying={isFetching}
          />
        ) : null}
      </>
    );
  }
  return (
    <YStack gap="$4" testID="subsidy-recent-records">
      {content}
    </YStack>
  );
}

const pagerHeight = 36;
const pagerGap = 12;

// Used until the total number of display pages is known.
function SubsidyPrevNext({
  page,
  hasNext,
  onChange,
}: {
  page: number;
  hasNext: boolean;
  onChange: (page: number) => void;
}) {
  return (
    <XStack alignItems="center" gap="$2" testID="subsidy-history-prev-next">
      <IconButton
        icon="ChevronLeftSmallOutline"
        variant="tertiary"
        size="small"
        disabled={page <= 1}
        onPress={() => onChange(page - 1)}
        testID="subsidy-history-prev"
      />
      <SizableText size="$bodyMdMedium" fontVariant={['tabular-nums']}>
        {page}
      </SizableText>
      <IconButton
        icon="ChevronRightSmallOutline"
        variant="tertiary"
        size="small"
        disabled={!hasNext}
        onPress={() => onChange(page + 1)}
        testID="subsidy-history-next"
      />
    </XStack>
  );
}

function SubsidyPageContent({
  query,
  compact = false,
  pageSize,
}: {
  query: ISubsidyQuery<ISubsidyHistoryView>;
  compact?: boolean;
  pageSize?: number;
}) {
  const rowSize = compact ? desktopRowSize : mobileRowSize;
  const intl = useIntl();
  const { data, isError, isLoading, isPreviousData, isFetching, reload } =
    query;
  const issue = getSubsidyRecordsIssue(query);
  let content;
  if (isError) {
    content = (
      <YStack flex={1} justifyContent="center">
        <SubsidyLoadFailed
          message={intl.formatMessage({ id: subsidyRecordsCopy.loadFailed })}
          onRetry={reload}
          testID="subsidy-records-error"
        />
      </YStack>
    );
  } else if (isLoading || !data) {
    content = <SubsidyRecordSkeleton rowSize={rowSize} rows={pageSize ?? 3} />;
  } else if (data.items.length === 0) {
    content = issue ? (
      <YStack flex={1} justifyContent="center">
        <SubsidyLoadFailed
          message={intl.formatMessage({ id: issue.message })}
          onRetry={reload}
          isRetrying={isFetching}
          testID={issue.testID}
        />
      </YStack>
    ) : (
      <Empty
        flex={1}
        {...(compact
          ? {
              illustration: 'Orders',
              title: intl.formatMessage({ id: subsidyRecordsCopy.empty }),
              titleProps: { size: '$headingMd' },
            }
          : {
              illustration: 'Document',
              illustrationProps: { size: 88, mb: '$1' },
              description: intl.formatMessage({ id: subsidyRecordsCopy.empty }),
              descriptionProps: { size: '$bodyMd' },
            })}
      />
    );
  } else {
    const list = (
      <SubsidyRecordList
        items={data.items}
        rowSize={rowSize}
        dateHeaderHeight={pagedDateHeaderHeight}
      />
    );
    content = compact ? (
      list
    ) : (
      <ScrollView flex={1} opacity={isPreviousData ? 0.5 : 1}>
        {list}
      </ScrollView>
    );
  }
  return content;
}

function DesktopSubsidyRecords({ identity }: { identity: string | undefined }) {
  const [height, setHeight] = useState(0);
  const [page, setPage] = useState(1);
  const query = useDesktopSubsidyHistory(identity);
  const {
    data,
    loadMore,
    restart,
    isFetching,
    isRefreshError,
    needsManualLoad,
    setPageRows,
  } = query;
  const issue = getSubsidyRecordsIssue(query);
  const pages = useMemo(() => {
    if (!data || height <= 0) return [];
    // A single page gets the whole panel, including the space a pager would take.
    if (!data.hasMore && data.items.length * desktopRecordHeight <= height) {
      const full = getDesktopRecordPages(data.items, height);
      if (full.length <= 1) return full;
    }
    return getDesktopRecordPages(data.items, height - pagerHeight - pagerGap);
  }, [data, height]);
  const current = Math.min(page, Math.max(1, pages.length));
  // The poll follows the rows on screen, not the whole buffer.
  const pageRows = pages[current - 1];
  useEffect(() => {
    setPageRows(pageRows);
  }, [pageRows, setPageRows]);
  const reset = useCallback(() => {
    setPage(1);
    restart();
  }, [restart]);
  useSubsidyRecordsRefresh(identity, reset);

  useEffect(() => {
    if (
      height > 0 &&
      current >= pages.length &&
      !needsManualLoad &&
      data?.hasMore &&
      !isFetching &&
      !isRefreshError
    ) {
      loadMore();
    }
  }, [
    current,
    data?.hasMore,
    height,
    isFetching,
    isRefreshError,
    loadMore,
    needsManualLoad,
    pages.length,
  ]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const measured = Math.floor(event.nativeEvent.layout.height);
    if (measured > 0) setHeight(measured);
  }, []);
  // Retry a failed continuation at its cursor. A partial result can include
  // earlier batches, so retry it from the beginning.
  const retryPartial = needsManualLoad ? loadMore : reset;
  const retry = isRefreshError ? query.reload : retryPartial;
  const visible =
    data && height > 0
      ? {
          ...data,
          items: pageRows ?? [],
          isPartial: data.isPartial || needsManualLoad,
        }
      : undefined;
  let pager;
  if (data?.hasMore) {
    pager = (
      <SubsidyPrevNext
        page={current}
        hasNext={current < pages.length || (needsManualLoad && !isFetching)}
        onChange={(nextPage) => {
          if (nextPage > pages.length && nextPage > current) {
            loadMore();
          }
          setPage(pages.length ? nextPage : 1);
        }}
      />
    );
  } else if (pages.length > 1) {
    pager = (
      <Pagination
        current={current}
        total={pages.length}
        siblingCount={0}
        onChange={setPage}
        testID="subsidy-desktop-history-pagination"
      />
    );
  }
  return (
    <YStack flex={1} minHeight={0} gap="$3" testID="subsidy-records-panel">
      <YStack flex={1} minHeight={0} onLayout={handleLayout} gap={pagerGap}>
        <YStack flex={1} minHeight={0}>
          <SubsidyPageContent
            query={{
              ...query,
              data: visible,
              isLoading:
                query.isLoading ||
                Boolean(
                  data?.hasMore &&
                  !data.items.length &&
                  !needsManualLoad &&
                  !isRefreshError,
                ),
              reload: retry,
            }}
            compact
          />
        </YStack>
        {pager ? (
          <XStack
            height={pagerHeight}
            alignItems="center"
            justifyContent="flex-end"
          >
            {pager}
          </XStack>
        ) : null}
      </YStack>
      {issue && visible?.items.length ? (
        <SubsidyRecordsNotice
          issue={issue}
          onRetry={retry}
          isRetrying={isFetching}
        />
      ) : null}
    </YStack>
  );
}

export function SubsidyRecordsPaged({
  identity,
  compact = false,
}: {
  identity: string | undefined;
  compact?: boolean;
}) {
  return compact ? (
    <DesktopSubsidyRecords key={identity} identity={identity} />
  ) : (
    <MobileSubsidyRecords identity={identity} />
  );
}

function MobileSubsidyRecords({ identity }: { identity: string | undefined }) {
  const intl = useIntl();
  const [pageSize, setPageSize] = useState<number>();
  const [page, setPage] = useState(1);
  const query = useSubsidyHistoryPage(identity, { page, pageSize });
  const {
    data,
    isLoading,
    isPreviousData,
    isFetching,
    isRefreshError,
    reload,
  } = query;
  const issue = getSubsidyRecordsIssue(query);

  // A claim or a redemption added a record for this member: the newest page
  // is the one that changed, and it is also the page that carries the new
  // total.
  useSubsidyRecordsRefresh(identity, () => {
    if (page === 1) {
      reload();
    } else {
      setPage(1);
    }
  });

  // Only a first page carries the total; it stands for the later pages.
  const [total, setTotal] = useState<number | null>();
  const pageTotal = isPreviousData ? undefined : data?.total;
  useEffect(() => {
    if (pageTotal !== undefined) {
      setTotal(pageTotal);
    }
  }, [pageTotal]);

  const handleListLayout = useCallback((event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    if (height <= 0) {
      return;
    }
    // Each record can start a date group, with gaps only between groups.
    const next = getSubsidyPageSize(
      height + dateGroupGap,
      mobileRowSize.height + pagedDateHeaderHeight + dateGroupGap,
    );
    setPageSize((prev) => {
      if (prev !== undefined && prev !== next) {
        // Page boundaries moved; the current page number no longer means
        // the same records.
        setPage(1);
      }
      return next;
    });
  }, []);

  const isPastEnd = isSubsidyPagePastEnd({
    page,
    isSettled: !isPreviousData && !isLoading && !isFetching && !isRefreshError,
    itemCount: data?.items.length,
    isPartial: data?.isPartial,
    hasMore: data?.hasMore,
  });
  useEffect(() => {
    if (isPastEnd) {
      setPage(1);
    }
  }, [isPastEnd]);

  const pageCount = getSubsidyPageCount(total, pageSize);

  const list = (
    <YStack flex={1} minHeight={0} gap="$3" testID="subsidy-records-panel">
      <YStack flex={1} minHeight={0} onLayout={handleListLayout}>
        <SubsidyPageContent query={query} pageSize={pageSize} />
      </YStack>
      {/* The row is as tall as the notice even without it: the list area
          above must not change height when the notice comes and goes,
          because its height decides how many records a page holds. */}
      <XStack alignItems="center" gap="$3" minHeight={recordsNoticeHeight}>
        {issue && data && data.items.length > 0 ? (
          <SubsidyRecordsNotice
            issue={issue}
            onRetry={reload}
            isRetrying={isFetching}
          />
        ) : null}
      </XStack>
    </YStack>
  );

  let pager = null;
  if (pageCount !== undefined) {
    if (pageCount > 1) {
      pager = (
        <Pagination
          current={Math.min(page, pageCount)}
          total={pageCount}
          siblingCount={0}
          onChange={setPage}
          testID="subsidy-history-pagination"
        />
      );
    }
  } else if (total === null && (page > 1 || data?.hasMore)) {
    pager = (
      <SubsidyPrevNext
        page={page}
        hasNext={Boolean(data?.hasMore) && !isPreviousData}
        onChange={setPage}
      />
    );
  }
  const pagerRow = (
    <XStack
      height={pagerHeight}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
    >
      {pager}
    </XStack>
  );

  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({ id: subsidyRecordsCopy.title })}
      />
      <Page.Body px="$5" pt="$2">
        {list}
      </Page.Body>
      <Page.Footer>
        <YStack py="$3">{pagerRow}</YStack>
      </Page.Footer>
    </Page>
  );
}
