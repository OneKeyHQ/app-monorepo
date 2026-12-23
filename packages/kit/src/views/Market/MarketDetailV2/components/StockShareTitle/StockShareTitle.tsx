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
  tokenName: string;
  tokenSymbol: string;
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

// The mobile title leaves the UTC offset out: every time is the viewer's own.
function useClosedAtText(
  quote: IStockShareTitleQuote,
  options: { hideTimeZone?: boolean } = {},
) {
  const intl = useIntl();
  const { time } = quote.main;
  return quote.isRegular || time === undefined
    ? undefined
    : intl.formatMessage(
        { id: ETranslations.market_stock_closed_at__desc },
        { time: formatStockTradeTime(time, options) },
      );
}

function StockSharePriceText({
  price,
  size,
  testID,
  tokenName,
  tokenSymbol,
}: {
  price: string;
  size: ISizableTextProps['size'];
  testID: string;
  tokenName: string;
  tokenSymbol: string;
}) {
  return (
    <BaseMarketTokenPrice
      testID={testID}
      size={size}
      price={price}
      tokenName={tokenName}
      tokenSymbol={tokenSymbol}
    />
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
  return (
    <StockMarketStatusBadge
      stock={stock}
      variant="inline"
      inlineSize={inlineSize}
      showLastUpdate={false}
      timeText={
        time === undefined
          ? undefined
          : formatStockTradeTime(time, {
              hideDate: !quote.isHalted,
              hideTimeZone: inlineSize === 'sm',
            })
      }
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
  ...token
}: {
  latest: NonNullable<IStockShareTitleQuote['latest']>;
  isHalted: boolean;
  stock?: IMarketStockInfo;
  tokenName: string;
  tokenSymbol: string;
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
      <StockSharePriceText
        testID="stock-share-latest-price"
        size="$bodySmMedium"
        price={latest.price}
        {...token}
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
  onLayout,
  onElement,
  renderPrice,
  children,
  tokenName,
  tokenSymbol,
}: {
  value: IStockShareTitlePrice;
  priceTestID: string;
  // Regular trading shows one price, which keeps the larger title.
  isSolePrice?: boolean;
  isCompact: boolean;
  /** Holds the room `value` takes without showing it. */
  isPending?: boolean;
  onLayout: (event: LayoutChangeEvent) => void;
  onElement: (element: unknown) => void;
  renderPrice?: (price: ReactNode) => ReactNode;
  children?: ReactNode;
  tokenName: string;
  tokenSymbol: string;
}) {
  let priceSize: ISizableTextProps['size'] = '$heading3xl';
  if (isSolePrice) {
    priceSize = '$heading4xl';
  } else if (isCompact) {
    priceSize = '$heading2xl';
  }
  const price = (
    <StockSharePriceText
      testID={priceTestID}
      size={priceSize}
      price={value.price}
      tokenName={tokenName}
      tokenSymbol={tokenSymbol}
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
        >
          {renderPrice ? renderPrice(price) : price}
          <StockPriceChangeFigures
            testID={`${priceTestID}-change`}
            size={isCompact ? '$bodyMdMedium' : '$bodyLgMedium'}
            price={value.price}
            priceChangeValue={value.priceChangeValue}
            priceChangePercent={value.priceChangePercent}
          />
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
  ...token
}: IStockShareTitleProps & {
  renderMainPrice: (price: ReactNode) => ReactNode;
}) {
  const closedAt = useClosedAtText(quote);
  const { main } = quote;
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
              {renderMainPrice(
                <StockSharePriceText
                  testID="stock-share-main-price"
                  size="$heading3xl"
                  price={main.price}
                  {...token}
                />,
              )}
            </XStack>
            <StockShareTitleMobileChange quote={quote} />
          </YStack>
          <StockShareTitleMobileStatus quote={quote} stock={stock} {...token} />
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
              priceTestID="stock-share-main-price"
              isSolePrice={quote.isRegular || quote.isClosed}
              isCompact={isCompact}
              onLayout={(event) => handleLayout('main', event)}
              onElement={(element) => setElement('main', element)}
              renderPrice={renderMainPrice}
              {...token}
            >
              {quote.isRegular ? (
                <StockRegularStatus
                  quote={quote}
                  stock={stock}
                  inlineSize="md"
                />
              ) : null}
              {closedAt && !hasStatusRow ? (
                <SizableText
                  testID="stock-share-closed-at"
                  size="$bodyMd"
                  color="$textSubdued"
                >
                  {closedAt}
                </SizableText>
              ) : null}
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
                {...token}
              >
                {latest ? (
                  <StockLatestTradeSession
                    latest={latest}
                    isHalted={quote.isHalted}
                    stock={stock}
                    inlineSize="md"
                    timeText={formatStockTradeTime(latest.time, {
                      hideDate: latest.isCurrent,
                    })}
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
              {closedAt ? (
                <>
                  <SizableText
                    testID="stock-share-closed-at"
                    size="$bodyMd"
                    color="$textSubdued"
                  >
                    {closedAt}
                  </SizableText>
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

/** The close's own move and time, under the mobile title price. */
export function StockShareTitleMobileChange({
  quote,
}: {
  quote: IStockShareTitleQuote;
}) {
  const closedAt = useClosedAtText(quote, { hideTimeZone: true });
  return (
    <XStack minHeight={20} alignItems="baseline" columnGap="$2" flexWrap="wrap">
      <StockPriceChangeFigures
        testID="stock-share-main-price-change"
        size="$bodyMdMedium"
        price={quote.main.price}
        priceChangeValue={quote.main.priceChangeValue}
        priceChangePercent={quote.main.priceChangePercent}
      />
      {closedAt ? (
        <SizableText
          testID="stock-share-closed-at"
          size="$bodySm"
          color="$textSubdued"
        >
          {closedAt}
        </SizableText>
      ) : null}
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
  ...token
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
          {...token}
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
