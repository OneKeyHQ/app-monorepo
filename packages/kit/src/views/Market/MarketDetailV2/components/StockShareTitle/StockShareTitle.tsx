import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketStockInfo } from '@onekeyhq/shared/types/marketV2';

import { BaseMarketTokenPrice } from '../../../components/MarketTokenPrice';
import {
  StockMarketStatusBadge,
  StockSessionLabel,
} from '../../../components/PerpsBadges';
import { formatStockTradeTime } from '../../../utils/stockLastUpdate';

import { StockPriceChangeFigures } from './StockPriceChangeFigures';
import { useStockShareTitleSize } from './useStockShareTitleSize';

import type {
  IStockShareTitlePrice,
  IStockShareTitleQuote,
} from '../../utils/stockShareTitleQuote';
import type { LayoutChangeEvent } from 'react-native';

type IStockShareTitleProps = {
  quote: IStockShareTitleQuote;
  stock?: IMarketStockInfo;
};

/**
 * A closed market shows its last close alone: every price is resting, and a
 * second one would read as a session that is still trading.
 */
function getVisibleLatest(quote: IStockShareTitleQuote) {
  return quote.isClosed ? undefined : quote.latest;
}

function isLatestLoading(quote: IStockShareTitleQuote) {
  return !quote.latest && quote.isLatestPending && !quote.isClosed;
}

/**
 * The session, or a halt, is named beside the price it belongs to. It only
 * takes a row of its own while there is no such price.
 */
function needsStatusRow(quote: IStockShareTitleQuote) {
  return (
    quote.isClosed ||
    (!quote.isRegular && !quote.latest && !isLatestLoading(quote))
  );
}

/** Takes the room of figures that are still loading, under a skeleton. */
function PendingFigures({
  testID,
  height,
  children,
}: {
  testID: string;
  height: number;
  children: ReactNode;
}) {
  return (
    <Stack testID={testID}>
      {/* Stand-in figures only measure the room, so nothing reads them out. */}
      <Stack
        opacity={0}
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {children}
      </Stack>
      <Stack
        position="absolute"
        top={0}
        right={0}
        bottom={0}
        left={0}
        justifyContent="center"
      >
        <Skeleton width="100%" height={height} />
      </Stack>
    </Stack>
  );
}

/**
 * `main` is only the quote's last price so far, and the daily closes may still
 * replace it with the real close.
 */
function isMainPriceLoading(quote: IStockShareTitleQuote) {
  return quote.isMainPending && !quote.isCloseConfirmed;
}

function isMainChangeLoading(quote: IStockShareTitleQuote) {
  const { main, isMainPending } = quote;
  return (
    isMainPriceLoading(quote) ||
    (isMainPending &&
      main.priceChangeValue === undefined &&
      main.priceChangePercent === undefined)
  );
}

/**
 * The close with a move to measure the room from while its own one loads. One
 * percent of the price has as many digits as most daily moves.
 */
function getMainWithRoom(quote: IStockShareTitleQuote): IStockShareTitlePrice {
  const { main } = quote;
  return isMainChangeLoading(quote)
    ? {
        price: main.price,
        priceChangeValue: String(Number(main.price) / 100),
        priceChangePercent: '1',
      }
    : main;
}

function hasClosedAt({
  main,
  isMainPending,
  isRegular,
}: IStockShareTitleQuote) {
  return !isRegular && (main.time !== undefined || isMainPending);
}

/**
 * When the regular session closed. Every time is as long as any other, so one
 * still loading is measured from a fixed one. The mobile title leaves the UTC
 * offset out: every time is the viewer's own.
 */
function StockClosedAt({
  quote,
  isMobile,
}: {
  quote: IStockShareTitleQuote;
  isMobile?: boolean;
}) {
  const intl = useIntl();
  const { time } = quote.main;
  if (!hasClosedAt(quote)) {
    return null;
  }
  const isPending = time === undefined;
  const text = (
    <SizableText
      testID={isPending ? undefined : 'stock-share-closed-at'}
      size={isMobile ? '$bodySm' : '$bodyMd'}
      color="$textSubdued"
    >
      {intl.formatMessage(
        { id: ETranslations.market_stock_closed_at__desc },
        { time: formatStockTradeTime(time ?? 0, { hideTimeZone: isMobile }) },
      )}
    </SizableText>
  );
  return isPending ? (
    <PendingFigures testID="stock-share-closed-at-pending" height={12}>
      {text}
    </PendingFigures>
  ) : (
    text
  );
}

/**
 * Says what the time beside a price that is not live stands for: the last
 * moment it moved. The close already says so in its own words. Desktop only:
 * on mobile the words push the time onto a second line in most languages.
 */
function useLastUpdatedText() {
  const intl = useIntl();
  return useCallback(
    (time: string) =>
      `${intl.formatMessage({ id: ETranslations.market_last_updated })} ${time}`,
    [intl],
  );
}

/**
 * Names the session of the newest trade and opens the trading hours. Once that
 * session is over it reads as a muted record of when the price last moved.
 */
function StockLatestTradeSession({
  latest,
  isHalted,
  stock,
  timeText,
  inlineSize,
}: {
  latest: NonNullable<IStockShareTitleQuote['latest']>;
  isHalted: boolean;
  stock?: IMarketStockInfo;
  timeText?: string;
  inlineSize: 'md' | 'sm';
}) {
  if (latest.isCurrent || isHalted) {
    return (
      <StockMarketStatusBadge
        stock={stock}
        variant="inline"
        inlineSize={inlineSize}
        showLastUpdate={false}
        timeText={timeText}
        // The price is from this session, whatever a status polled apart says.
        marketSession={latest.isCurrent ? latest.session : undefined}
      />
    );
  }
  const pastSession = (
    <XStack alignItems="center" gap="$1.5" cursor="default">
      <StockSessionLabel session={latest.session} inlineSize={inlineSize} />
      {timeText ? (
        <SizableText
          size={inlineSize === 'sm' ? '$bodySm' : '$bodyMd'}
          color="$textSubdued"
        >
          {timeText}
        </SizableText>
      ) : null}
    </XStack>
  );
  return (
    <StockMarketStatusBadge
      stock={stock}
      variant="inline"
      label={pastSession}
    />
  );
}

/** The market's own state, when no price line already names it. */
function StockShareTitleStatus({
  quote,
  stock,
  inlineSize,
}: {
  quote: IStockShareTitleQuote;
  stock?: IMarketStockInfo;
  inlineSize: 'md' | 'sm';
}) {
  if (!needsStatusRow(quote)) {
    return null;
  }
  return (
    <StockMarketStatusBadge
      stock={stock}
      variant="inline"
      inlineSize={inlineSize}
      showLastUpdate={false}
    />
  );
}

function StockRegularStatus({
  quote,
  stock,
  inlineSize,
}: {
  quote: IStockShareTitleQuote;
  stock?: IMarketStockInfo;
  inlineSize: 'md' | 'sm';
}) {
  const { time } = quote.main;
  const getLastUpdatedText = useLastUpdatedText();
  let timeText: string | undefined;
  if (time !== undefined) {
    timeText = formatStockTradeTime(time, {
      hideDate: !quote.isHalted,
      hideTimeZone: inlineSize === 'sm',
    });
    // A live price needs no such note: its time is now. The mobile line has
    // no room for it.
    if (quote.isHalted && inlineSize === 'md') {
      timeText = getLastUpdatedText(timeText);
    }
  }
  return (
    <StockMarketStatusBadge
      stock={stock}
      variant="inline"
      inlineSize={inlineSize}
      showLastUpdate={false}
      timeText={timeText}
    />
  );
}

/**
 * The newest trade on one line. The time wraps below when a long figure or
 * translation leaves no room for it.
 */
function StockLatestTradeRow({
  latest,
  isHalted,
  stock,
}: {
  latest: NonNullable<IStockShareTitleQuote['latest']>;
  isHalted: boolean;
  stock?: IMarketStockInfo;
}) {
  return (
    <XStack
      testID="stock-share-latest-row"
      alignItems="center"
      flexWrap="wrap"
      columnGap="$2"
      rowGap="$0.5"
    >
      <StockLatestTradeSession
        latest={latest}
        isHalted={isHalted}
        stock={stock}
        inlineSize="sm"
      />
      <BaseMarketTokenPrice
        testID="stock-share-latest-price"
        size="$bodySmMedium"
        price={latest.price}
      />
      <StockPriceChangeFigures
        testID="stock-share-latest-price-change"
        size="$bodySmMedium"
        price={latest.price}
        priceChangeValue={latest.priceChangeValue}
        priceChangePercent={latest.priceChangePercent}
      />
      <SizableText
        testID="stock-share-latest-time"
        size="$bodySm"
        color="$textSubdued"
      >
        {formatStockTradeTime(latest.time, {
          hideDate: latest.isCurrent,
          hideTimeZone: true,
        })}
      </SizableText>
    </XStack>
  );
}

const DESKTOP_COLUMN_GAPS = { full: 40, compact: 20 };

// Changes only when a figure gains or loses a character, not on every tick.
function getPriceTextKey(value: IStockShareTitlePrice) {
  return [value.price, value.priceChangeValue, value.priceChangePercent]
    .map((text) => (text === undefined ? '' : Number(text).toFixed(2).length))
    .join();
}

function DesktopPriceColumn({
  value,
  priceTestID,
  isSolePrice,
  isCompact,
  isPending,
  isChangePending,
  onLayout,
  onElement,
  renderPrice,
  children,
}: {
  value: IStockShareTitlePrice;
  priceTestID: string;
  // Regular trading shows one price, which keeps the larger title.
  isSolePrice?: boolean;
  isCompact: boolean;
  /** Holds the room `value` takes without showing it. */
  isPending?: boolean;
  /** Shows the price, and holds the room of its move. */
  isChangePending?: boolean;
  onLayout: (event: LayoutChangeEvent) => void;
  onElement: (element: unknown) => void;
  renderPrice?: (price: ReactNode) => ReactNode;
  children?: ReactNode;
}) {
  let priceSize: ISizableTextProps['size'] = '$heading3xl';
  if (isSolePrice) {
    priceSize = '$heading4xl';
  } else if (isCompact) {
    priceSize = '$heading2xl';
  }
  const price = (
    <BaseMarketTokenPrice
      testID={priceTestID}
      size={priceSize}
      price={value.price}
    />
  );
  const change = (
    <StockPriceChangeFigures
      testID={isChangePending ? undefined : `${priceTestID}-change`}
      size={isCompact ? '$bodyMdMedium' : '$bodyLgMedium'}
      price={value.price}
      priceChangeValue={value.priceChangeValue}
      priceChangePercent={value.priceChangePercent}
    />
  );
  return (
    <YStack
      ref={onElement}
      gap={isSolePrice ? '$2' : '$1.5'}
      onLayout={onLayout}
    >
      <Stack>
        <XStack
          alignItems="baseline"
          flexWrap="wrap"
          columnGap={isCompact ? '$2' : '$3.5'}
          opacity={isPending ? 0 : 1}
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
        >
          {renderPrice ? renderPrice(price) : price}
          {isChangePending ? (
            <PendingFigures
              testID={`${priceTestID}-change-pending`}
              height={isCompact ? 14 : 16}
            >
              {change}
            </PendingFigures>
          ) : (
            change
          )}
        </XStack>
        {isPending ? (
          <Stack
            position="absolute"
            top={0}
            bottom={0}
            left={0}
            justifyContent="center"
          >
            {/* As tall as the figures beside it, not their line box. */}
            <Skeleton width={160} height={isCompact ? 18 : 20} />
          </Stack>
        ) : null}
      </Stack>
      {children}
    </YStack>
  );
}

export function StockShareTitleDesktop({
  quote,
  stock,
  renderMainPrice,
}: IStockShareTitleProps & {
  renderMainPrice: (price: ReactNode) => ReactNode;
}) {
  const isClosedAtShown = hasClosedAt(quote);
  const main = getMainWithRoom(quote);
  const isMainLoading = isMainPriceLoading(quote);
  const latest = getVisibleLatest(quote);
  // While the newest trade loads, the close stands in for its width, so the
  // title keeps its size and height once the trade arrives.
  const isPending = isLatestLoading(quote);
  const second = latest ?? (isPending ? main : undefined);
  const {
    size: twoPriceSize,
    handleLayout,
    setElement,
  } = useStockShareTitleSize({
    textKey: `${getPriceTextKey(main)}|${second ? getPriceTextKey(second) : ''}`,
    columnGaps: DESKTOP_COLUMN_GAPS,
  });
  const getLastUpdatedText = useLastUpdatedText();
  // One price always has room for the full size.
  const size = second ? twoPriceSize : 'full';
  const isCompact = size === 'compact';
  const hasStatusRow = needsStatusRow(quote);
  return (
    <YStack
      gap="$2"
      // Takes the row's width without asking for any, so the full-size prices
      // never push the price source toggle onto its own line.
      ref={(element: unknown) => setElement('container', element)}
      width={0}
      minWidth="100%"
      onLayout={(event) => handleLayout('container', event)}
    >
      {size === 'inline' ? (
        // The mobile title and its spacing, for a window too narrow for two
        // prices.
        <YStack gap="$3">
          <YStack gap="$0.5">
            <XStack>
              {renderMainPrice(<StockShareTitleMobilePrice quote={quote} />)}
            </XStack>
            <StockShareTitleMobileChange quote={quote} />
          </YStack>
          <StockShareTitleMobileStatus quote={quote} stock={stock} />
        </YStack>
      ) : (
        <>
          <XStack
            columnGap={
              isCompact ? DESKTOP_COLUMN_GAPS.compact : DESKTOP_COLUMN_GAPS.full
            }
          >
            <DesktopPriceColumn
              value={main}
              priceTestID={
                isMainLoading
                  ? 'stock-share-main-price-pending'
                  : 'stock-share-main-price'
              }
              isPending={isMainLoading}
              isSolePrice={quote.isRegular || quote.isClosed}
              isCompact={isCompact}
              isChangePending={!isMainLoading && isMainChangeLoading(quote)}
              onLayout={(event) => handleLayout('main', event)}
              onElement={(element) => setElement('main', element)}
              renderPrice={isMainLoading ? undefined : renderMainPrice}
            >
              {quote.isRegular ? (
                <StockRegularStatus
                  quote={quote}
                  stock={stock}
                  inlineSize="md"
                />
              ) : null}
              {hasStatusRow ? null : <StockClosedAt quote={quote} />}
            </DesktopPriceColumn>
            {second ? (
              <DesktopPriceColumn
                value={second}
                priceTestID={
                  isPending
                    ? 'stock-share-latest-price-pending'
                    : 'stock-share-latest-price'
                }
                isCompact={isCompact}
                isPending={isPending}
                onLayout={(event) => handleLayout('latest', event)}
                onElement={(element) => setElement('latest', element)}
              >
                {latest ? (
                  <StockLatestTradeSession
                    latest={latest}
                    isHalted={quote.isHalted}
                    stock={stock}
                    inlineSize="md"
                    timeText={getLastUpdatedText(
                      formatStockTradeTime(latest.time, {
                        hideDate: latest.isCurrent,
                      }),
                    )}
                  />
                ) : (
                  <Stack height={20} justifyContent="center">
                    <Skeleton width={120} height={12} />
                  </Stack>
                )}
              </DesktopPriceColumn>
            ) : null}
          </XStack>
          {hasStatusRow ? (
            <XStack alignItems="center" gap="$2">
              {isClosedAtShown ? (
                <>
                  <StockClosedAt quote={quote} />
                  <Stack width="$px" height={12} bg="$borderSubdued" />
                </>
              ) : null}
              {/* The status drops its countdown when the row has no room, so
                  it is given the rest of the row instead of its own width. */}
              <Stack flex={1} minWidth={0}>
                <StockShareTitleStatus
                  quote={quote}
                  stock={stock}
                  inlineSize="md"
                />
              </Stack>
            </XStack>
          ) : null}
        </>
      )}
    </YStack>
  );
}

/** The close, or the live price in regular trading, at the mobile title size. */
export function StockShareTitleMobilePrice({
  quote,
}: {
  quote: IStockShareTitleQuote;
}) {
  const isPending = isMainPriceLoading(quote);
  const price = (
    <BaseMarketTokenPrice
      testID={isPending ? undefined : 'stock-share-main-price'}
      size="$heading3xl"
      price={quote.main.price}
    />
  );
  return isPending ? (
    // The row keeps the skeleton as wide as the price.
    <XStack>
      <PendingFigures testID="stock-share-main-price-pending" height={24}>
        {price}
      </PendingFigures>
    </XStack>
  ) : (
    price
  );
}

/** The close's own move and time, under the mobile title price. */
export function StockShareTitleMobileChange({
  quote,
}: {
  quote: IStockShareTitleQuote;
}) {
  const main = getMainWithRoom(quote);
  const isPending = isMainChangeLoading(quote);
  const change = (
    <StockPriceChangeFigures
      testID={isPending ? undefined : 'stock-share-main-price-change'}
      size="$bodyMdMedium"
      price={main.price}
      priceChangeValue={main.priceChangeValue}
      priceChangePercent={main.priceChangePercent}
    />
  );
  return (
    <XStack minHeight={20} alignItems="baseline" columnGap="$2" flexWrap="wrap">
      {isPending ? (
        <PendingFigures
          testID="stock-share-main-price-change-pending"
          height={14}
        >
          {change}
        </PendingFigures>
      ) : (
        change
      )}
      <StockClosedAt quote={quote} isMobile />
    </XStack>
  );
}

/**
 * The newest trade on one line in the status row's own text size, so the
 * header keeps its height. The time wraps below when a long figure or
 * translation leaves no room for it.
 */
export function StockShareTitleMobileStatus({
  quote,
  stock,
}: IStockShareTitleProps) {
  const latest = getVisibleLatest(quote);
  if (quote.isRegular) {
    return <StockRegularStatus quote={quote} stock={stock} inlineSize="sm" />;
  }
  return (
    <YStack gap="$2">
      {latest ? (
        <StockLatestTradeRow
          latest={latest}
          isHalted={quote.isHalted}
          stock={stock}
        />
      ) : null}
      {isLatestLoading(quote) ? (
        <Stack
          testID="stock-share-latest-row-pending"
          height={16}
          justifyContent="center"
        >
          <Skeleton width={200} height={12} />
        </Stack>
      ) : null}
      <StockShareTitleStatus quote={quote} stock={stock} inlineSize="sm" />
    </YStack>
  );
}
