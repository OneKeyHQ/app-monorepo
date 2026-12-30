import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import type { IColorTokens, IKeyOfIcons } from '@onekeyhq/components';
import { LazyTooltip } from '@onekeyhq/components/src/actions/LazyTooltip';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { useUSMarketStatus } from '@onekeyhq/kit/src/hooks/useUSMarketStatus';
import { useUSMarketTradingHours } from '@onekeyhq/kit/src/hooks/useUSMarketTradingHours';
import { STOCK_TRADING_SESSION_COLORS } from '@onekeyhq/kit/src/utils/stockTradingSessionPresentation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EUSMarketStatusVariant,
  getUSMarketNextOpenCountdown,
  isAlwaysOpenTradingDays,
  resolveStockTokenStatusVariant,
  resolveUSMarketStatusVariant,
} from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type { EUSMarketSessionKey } from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type {
  IMarketStockInfo,
  IMarketStockTokenVariant,
} from '@onekeyhq/shared/types/marketV2';

import { formatStockLastUpdateTime } from '../utils/stockLastUpdate';

import { shouldShowOptionalSegment } from './utils/inlineStatusFit';
import { truncatePerpsSubtitle } from './utils/perpsSubtitle';

// Ordinary list badges do not need the trading-hours panel in the startup graph.
const TradingHoursTrigger = lazy(async () => {
  const { TradingHoursTrigger: Component } =
    await import('@onekeyhq/kit/src/components/TradingHoursPanel');
  return { default: Component };
});

const SubtitleBadge = memo(
  ({ subtitle, noTruncate }: { subtitle: string; noTruncate?: boolean }) => {
    const normalizedSubtitle = truncatePerpsSubtitle(subtitle);
    const isTruncated = normalizedSubtitle !== subtitle;
    const displayText = noTruncate ? subtitle : normalizedSubtitle;

    const badgeElement = useMemo(
      () => (
        <XStack
          borderRadius="$1"
          bg="$bgStrong"
          justifyContent="center"
          alignItems="center"
          px="$1.5"
          minWidth={0}
          {...(!noTruncate && {
            maxWidth: '$24',
            overflow: 'hidden',
          })}
          flexShrink={1}
        >
          <SizableText
            fontSize={10}
            color="$textSubdued"
            lineHeight={16}
            {...(!noTruncate && {
              numberOfLines: 1,
              ellipsizeMode: 'tail',
            })}
          >
            {displayText}
          </SizableText>
        </XStack>
      ),
      [displayText, noTruncate],
    );

    if (platformEnv.isNative || !isTruncated || noTruncate) {
      return badgeElement;
    }

    return (
      <LazyTooltip
        renderTrigger={
          <Stack minWidth={0} flexShrink={1}>
            {badgeElement}
          </Stack>
        }
        renderContent={subtitle}
        placement="top"
      />
    );
  },
);
SubtitleBadge.displayName = 'SubtitleBadge';

const NEXT_OPEN_TICK_MS = 30 * 1000;

/**
 * Localized "opens in …" text for a closed market, re-rendered on a slow tick
 * so the countdown stays honest between the 60s status polls. Returns
 * undefined whenever there is nothing to count down to, which also stops the
 * timer — every list row renders one of these badges, so the clock only runs
 * where the countdown is actually shown.
 */
function useNextOpenCountdownText({
  enabled,
  nextOpenTime,
  nextOpenMinutes,
}: {
  enabled: boolean;
  nextOpenTime?: string;
  nextOpenMinutes?: number;
}) {
  const intl = useIntl();
  const { formatDuration } = useFormatDate();
  const [now, setNow] = useState(() => Date.now());
  // When the current payload landed. The minute count is a snapshot, so it
  // only decays if it is measured from the moment it was read.
  const [observedAt, setObservedAt] = useState(() => Date.now());

  const hasTarget = enabled && Boolean(nextOpenTime ?? nextOpenMinutes);

  useEffect(() => {
    if (!hasTarget) {
      return undefined;
    }
    const startedAt = Date.now();
    setNow(startedAt);
    setObservedAt(startedAt);
    const timer = setInterval(() => setNow(Date.now()), NEXT_OPEN_TICK_MS);
    return () => clearInterval(timer);
  }, [hasTarget, nextOpenTime, nextOpenMinutes]);

  return useMemo(() => {
    if (!hasTarget) {
      return undefined;
    }
    const countdown = getUSMarketNextOpenCountdown({
      nextOpenTime,
      nextOpenMinutes,
      nextOpenMinutesObservedAt: observedAt,
      now,
    });
    if (!countdown) {
      return undefined;
    }
    // Two units at most: "1 day 3 hours" reads better on one line than
    // trailing minutes nobody watches a day out.
    const duration = countdown.days
      ? { days: countdown.days, hours: countdown.hours }
      : { hours: countdown.hours, minutes: countdown.minutes };
    return intl.formatMessage(
      { id: ETranslations.market_opens_in },
      { time: formatDuration(duration) },
    );
  }, [
    formatDuration,
    hasTarget,
    intl,
    nextOpenMinutes,
    nextOpenTime,
    now,
    observedAt,
  ]);
}

// Every chip takes its label from the row the trading-hours panel shows for
// the same state, so the chip and the panel it opens cannot say different
// things ("Closed" over "Market closed"). Keep new entries pointed at the
// panel's own key rather than a market_status.* twin.
const STOCK_MARKET_STATUS_CHIPS: Record<
  EUSMarketStatusVariant,
  {
    icon: IKeyOfIcons;
    bg: IColorTokens;
    color: IColorTokens;
  } & (
    | { titleId: ETranslations; title?: undefined }
    // Language-neutral numeral labels (e.g. "24/7") need no translation key.
    | { title: string; titleId?: undefined }
  )
> = {
  [EUSMarketStatusVariant.PreMarket]: {
    icon: 'SunriseOutline',
    titleId: ETranslations.trading_hours_pre_market,
    // Text colors come from STOCK_TRADING_SESSION_COLORS, shared with the
    // trading-hours panel and the stock chart's hover card.
    bg: '$orange3',
    color: STOCK_TRADING_SESSION_COLORS.preMarket,
  },
  [EUSMarketStatusVariant.Open]: {
    icon: 'SunOutline',
    titleId: ETranslations.trading_hours_regular_market,
    bg: '$bgSuccess',
    color: STOCK_TRADING_SESSION_COLORS.regular,
  },
  [EUSMarketStatusVariant.PostMarket]: {
    icon: 'SunDownOutline',
    titleId: ETranslations.trading_hours_post_market,
    bg: '$bgInfo',
    color: STOCK_TRADING_SESSION_COLORS.postMarket,
  },
  [EUSMarketStatusVariant.Overnight]: {
    icon: 'MoonOutline',
    titleId: ETranslations.trading_hours_overnight,
    bg: '$purple3',
    color: STOCK_TRADING_SESSION_COLORS.overnight,
  },
  [EUSMarketStatusVariant.Closed]: {
    icon: 'ClockSnoozeOutline',
    titleId: ETranslations.trading_hours_market_closed,
    bg: '$bgStrong',
    color: STOCK_TRADING_SESSION_COLORS.closed,
  },
  [EUSMarketStatusVariant.Open247]: {
    icon: 'ClockTimeHistoryOutline',
    title: '24/7',
    bg: '$bgStrong',
    color: '$textSubdued',
  },
  [EUSMarketStatusVariant.AwaitingOpen]: {
    icon: 'StopwatchOutline',
    titleId: ETranslations.label_market_awaiting_open,
    bg: '$bgCaution',
    color: '$textCaution',
  },
  [EUSMarketStatusVariant.Halted]: {
    icon: 'PauseOutline',
    titleId: ETranslations.trading_hours_trading_halts,
    bg: '$bgCritical',
    color: STOCK_TRADING_SESSION_COLORS.halted,
  },
  [EUSMarketStatusVariant.TokenTradable]: {
    icon: 'ChartTrendingOutline',
    titleId: ETranslations.market_token_trading__title,
    bg: '$bgSuccess',
    color: '$textSuccess',
  },
};

export function USStockMarketStatusIcon() {
  const intl = useIntl();
  const status = useUSMarketStatus();
  const { tradingHours: marketTradingHours } = useUSMarketTradingHours();
  if (!marketTradingHours && (!status || status.unavailable)) return null;
  const variant = resolveUSMarketStatusVariant({
    isUSListing: true,
    isOpen: marketTradingHours
      ? marketTradingHours.activeRow !== 'closed'
      : status?.open,
    status,
    marketTradingHours,
  });
  if (!variant) return null;
  const chip = STOCK_MARKET_STATUS_CHIPS[variant];
  return (
    <Icon
      testID="us-stock-market-status-icon"
      name={chip.icon}
      size="$4"
      color={chip.color}
      accessibilityLabel={
        chip.titleId ? intl.formatMessage({ id: chip.titleId }) : chip.title
      }
    />
  );
}

/**
 * The selected token's own trading status, shown in place of the underlying
 * market's while the detail page displays the token price.
 */
export type IStockTokenTradingStatus = {
  tradingHours?: IMarketStockTokenVariant['tradingHours'];
  /** False when the token is paused, disabled or inactive. */
  isTradable: boolean;
  /**
   * The token list failed to refresh and still holds the last response, so
   * the token's open flag and next open describe the past.
   */
  isStale: boolean;
};

type IResolvedStockTokenStatus = {
  variant: EUSMarketStatusVariant | undefined;
  /** Explains the tradable state; the other token states stay inline. */
  description?: string;
  nextOpenTime?: string;
  nextOpenMinutes?: number;
};

function useStockTokenStatus(
  tokenTrading: IStockTokenTradingStatus | undefined,
  stock: IMarketStockInfo | undefined,
): IResolvedStockTokenStatus | undefined {
  const intl = useIntl();
  const rawTradingHours = tokenTrading?.tradingHours;
  const { tradingHours: marketTradingHours } = useUSMarketTradingHours({
    enabled:
      Boolean(rawTradingHours) &&
      !isAlwaysOpenTradingDays(rawTradingHours?.days),
  });
  const isStale = Boolean(tokenTrading?.isStale);
  // A failed refresh keeps the cached token, but not its live fields: the
  // schedule still holds, while the open flag and next open fall back to the
  // US session like a token that never sent them.
  const tradingHours = useMemo(
    () =>
      rawTradingHours && isStale
        ? { days: rawTradingHours.days, isPaused: rawTradingHours.isPaused }
        : rawTradingHours,
    [isStale, rawTradingHours],
  );
  const isTradingDisabled = tokenTrading ? !tokenTrading.isTradable : false;
  // Only a 24/5 token that reports no open flag of its own falls back to the
  // US session.
  const marketStatus = useUSMarketStatus({
    enabled:
      Boolean(tradingHours) &&
      !isTradingDisabled &&
      !isAlwaysOpenTradingDays(tradingHours?.days) &&
      typeof tradingHours?.isMarketOpen !== 'boolean',
  });
  const variant = useMemo(
    () =>
      resolveStockTokenStatusVariant({
        tradingHours,
        isTradingDisabled,
        status: marketStatus,
        marketTradingHours,
      }),
    [isTradingDisabled, marketStatus, tradingHours, marketTradingHours],
  );
  if (!tokenTrading || !tradingHours || !variant) {
    return undefined;
  }
  // Take the next open as one set: the countdown prefers a timestamp, so
  // mixing the token's minutes with the listing's timestamp would show the
  // listing's reopening instead of the token's.
  const hasTokenNextOpen =
    Boolean(tradingHours.nextOpenTime) ||
    typeof tradingHours.nextOpenMinutes === 'number';
  return {
    variant,
    description:
      variant === EUSMarketStatusVariant.TokenTradable
        ? intl.formatMessage({
            id: getStockTokenTradableDescriptionId(tradingHours.days),
          })
        : undefined,
    // A 24/5 token reopens with the US overnight session, which is what the
    // listing's next open reports when the token sends none of its own.
    nextOpenTime: hasTokenNextOpen
      ? tradingHours.nextOpenTime
      : stock?.nextOpenTime,
    nextOpenMinutes: hasTokenNextOpen
      ? tradingHours.nextOpenMinutes
      : stock?.nextOpenMinutes,
  };
}

function getStockTokenTradableDescriptionId(
  days: string | undefined,
): ETranslations {
  return isAlwaysOpenTradingDays(days)
    ? ETranslations.market_token_trading_24_7__desc
    : ETranslations.market_token_trading_24_5__desc;
}

// Matches the inline row's `gap="$1"`.
const INLINE_STATUS_ROW_GAP = 4;

const STOCK_FROZEN_QUOTE_VARIANTS = new Set([
  EUSMarketStatusVariant.Overnight,
  EUSMarketStatusVariant.Closed,
  EUSMarketStatusVariant.Halted,
]);

/**
 * Market status chip for tokenized stocks of every issuer (see OK-58043).
 * The chip describes the underlying market only; it does not determine
 * whether the token can trade (OK-58986).
 * Pass `disableTooltip` when the chip is used as a popover trigger (e.g. the
 * trading-hours panel) — the wrapping trigger owns the press, so the hover
 * tooltip must not compete with it.
 */
const StockIsOpenBadge = memo(
  ({
    stock,
    disableTooltip,
    variant: displayVariant = 'badge',
    inlineSize = 'md',
    showLastUpdate = true,
    timeText,
    availableWidth: containerWidth,
    tokenStatus,
    marketSession,
  }: {
    stock: IMarketStockInfo;
    /** The session of the price beside the chip, when the caller knows it. */
    marketSession?: `${EUSMarketSessionKey}`;
    /** Replaces the underlying market's status with the token's own. */
    tokenStatus?: IResolvedStockTokenStatus;
    disableTooltip?: boolean;
    variant?: 'badge' | 'inline';
    /** Mobile detail headers use the compact `sm` inline row. */
    inlineSize?: 'md' | 'sm';
    /** Off for the token price: that quote trades around the clock, so its
     *  own timestamp is always now. */
    showLastUpdate?: boolean;
    timeText?: string;
    availableWidth?: number;
  }) => {
    const intl = useIntl();
    const { isUSListing, isOpen, isPaused, description } = stock;
    const { tradingHours: marketTradingHours } = useUSMarketTradingHours({
      enabled: !tokenStatus && isUSListing !== false,
    });
    // Keep live status as a fallback while the configured windows are unavailable.
    const marketStatus = useUSMarketStatus({
      enabled: !tokenStatus && isOpen === true && isUSListing !== false,
    });
    // The offline fallback path runs Intl-heavy clock math — don't redo it on
    // unrelated parent re-renders.
    const marketVariant = useMemo(
      () =>
        tokenStatus
          ? undefined
          : resolveUSMarketStatusVariant({
              isUSListing,
              isOpen,
              isPaused,
              status: marketStatus,
              marketTradingHours,
              session: marketSession,
            }),
      [
        isUSListing,
        isOpen,
        isPaused,
        marketStatus,
        tokenStatus,
        marketTradingHours,
        marketSession,
      ],
    );
    const variant = tokenStatus ? tokenStatus.variant : marketVariant;

    // Outside regular trading the share price is frozen, so the inline chip
    // reports when it last moved. While the market trades the quote is live
    // and the timestamp would only add noise.
    const lastUpdateText = useMemo(() => {
      if (
        !showLastUpdate ||
        displayVariant !== 'inline' ||
        !variant ||
        !STOCK_FROZEN_QUOTE_VARIANTS.has(variant)
      ) {
        return undefined;
      }
      // A token's price keeps moving even while a 24/5 token is closed, so
      // only the share price has a meaningful last move to report.
      if (tokenStatus) {
        return undefined;
      }
      const time = formatStockLastUpdateTime(stock.priceUpdatedAt);
      if (!time) {
        return undefined;
      }
      return `${intl.formatMessage({
        id: ETranslations.market_last_updated,
      })} ${time}`;
    }, [
      displayVariant,
      intl,
      showLastUpdate,
      stock.priceUpdatedAt,
      tokenStatus,
      variant,
    ]);

    // Measured so a translation that outgrows the row drops the countdown
    // instead of running under the trade panel beside it. The text stack is
    // only recorded while the countdown renders, so the width it reports is
    // always the full one; the leading icon is measured separately because it
    // sits outside that stack but still takes room from the row.
    const [availableWidth, setAvailableWidth] = useState(0);
    const [iconWidth, setIconWidth] = useState(0);
    const [measurement, setMeasurement] = useState({ key: '', width: 0 });
    const handleRowLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        setAvailableWidth(Math.round(nativeEvent.layout.width));
      },
      [],
    );
    const handleIconLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        setIconWidth(Math.round(nativeEvent.layout.width));
      },
      [],
    );
    const showsOptionalSegmentRef = useRef(true);
    const measurementKeyRef = useRef('');
    const handleContentLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        if (!showsOptionalSegmentRef.current) {
          return;
        }
        const width = Math.round(nativeEvent.layout.width);
        setMeasurement((previous) =>
          previous.key === measurementKeyRef.current && previous.width === width
            ? previous
            : { key: measurementKeyRef.current, width },
        );
      },
      [],
    );

    let nextOpenTime = stock.nextOpenTime;
    if (tokenStatus) nextOpenTime = tokenStatus.nextOpenTime;
    else if (
      marketTradingHours?.activeRow === 'closed' &&
      marketTradingHours.closedEndInstant
    ) {
      nextOpenTime = new Date(
        marketTradingHours.closedEndInstant,
      ).toISOString();
    }

    // Only the inline chip has room for it, and only a closed market has
    // something to count down to.
    const nextOpenText = useNextOpenCountdownText({
      enabled:
        displayVariant === 'inline' &&
        variant === EUSMarketStatusVariant.Closed,
      nextOpenTime,
      nextOpenMinutes: tokenStatus
        ? tokenStatus.nextOpenMinutes
        : stock.nextOpenMinutes,
    });

    // The icon box plus the row's own `$1` gap before the text stack.
    const reservedWidth = iconWidth ? iconWidth + INLINE_STATUS_ROW_GAP : 0;
    // A countdown that ticks down to a shorter string can fit again, so a row
    // that did not fit starts a fresh measurement on every wording change. One
    // that did fit keeps its width: "30 minutes" and "29 minutes" can be equally
    // wide, and an unchanged layout reports nothing to measure again.
    const measurementKey = `${timeText ?? ''}|${lastUpdateText ?? ''}|${nextOpenText ?? ''}`;
    measurementKeyRef.current = measurementKey;
    if (measurement.key !== measurementKey && measurement.width !== 0) {
      const wasShown = shouldShowOptionalSegment({
        availableWidth: containerWidth ?? availableWidth,
        contentWidth: measurement.width,
        reservedWidth,
      });
      setMeasurement({
        key: measurementKey,
        width: wasShown ? measurement.width : 0,
      });
    }
    const contentWidth =
      measurement.key === measurementKey ? measurement.width : 0;
    const hasMeasuredOptionalSegment =
      Boolean(nextOpenText) &&
      measurement.key === measurementKey &&
      measurement.width > 0;

    if (!variant) {
      return null;
    }
    const chip = STOCK_MARKET_STATUS_CHIPS[variant];
    const showNextOpen =
      hasMeasuredOptionalSegment &&
      shouldShowOptionalSegment({
        availableWidth: containerWidth ?? availableWidth,
        contentWidth,
        reservedWidth,
      });
    // Keep the optional segment in the layout while measuring, but hide it
    // until its width has been confirmed. Rendering it visible on the first
    // pass makes a long countdown flash before the row can decide to drop it.
    const measureNextOpen =
      Boolean(nextOpenText) && !hasMeasuredOptionalSegment;
    showsOptionalSegmentRef.current = measureNextOpen || showNextOpen;

    const isCompactInline = inlineSize === 'sm';
    const inlineTextSize = isCompactInline ? '$bodySmMedium' : '$bodyMd';
    const inlineMetaTextSize = isCompactInline ? '$bodySm' : '$bodyMd';
    const badge =
      displayVariant === 'inline' ? (
        // A status row, not text or a link: without an explicit cursor the
        // labels show a text caret and the gaps an arrow, so the cursor
        // flickers while it moves across the row.
        <XStack
          alignItems="center"
          gap="$1"
          cursor="default"
          onLayout={handleRowLayout}
        >
          {/* Figma 26560:24978 pads the icon box by 2px so the glyph is not
              flush against the label's cap height. */}
          <Stack
            px={isCompactInline ? '$0' : '$0.5'}
            onLayout={handleIconLayout}
          >
            <Icon name={chip.icon} size="$4" color={chip.color} />
          </Stack>
          <XStack alignItems="center" gap="$2" onLayout={handleContentLayout}>
            <XStack alignItems="center" gap="$1.5">
              <SizableText size={inlineTextSize} color={chip.color}>
                {chip.titleId !== undefined
                  ? intl.formatMessage({ id: chip.titleId })
                  : chip.title}
              </SizableText>
              {timeText ? (
                <SizableText size={inlineMetaTextSize} color="$textSubdued">
                  {timeText}
                </SizableText>
              ) : null}
            </XStack>
            {lastUpdateText ? (
              <>
                {/* Figma 26560:25110 */}
                <Stack width="$px" height={12} bg="$borderSubdued" />
                <SizableText size={inlineMetaTextSize} color="$textSubdued">
                  {lastUpdateText}
                </SizableText>
              </>
            ) : null}
            {nextOpenText && (measureNextOpen || showNextOpen) ? (
              <XStack
                alignItems="center"
                gap="$2"
                opacity={showNextOpen ? 1 : 0}
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
              >
                <Stack width="$px" height={12} bg="$borderSubdued" />
                <SizableText
                  size={inlineMetaTextSize}
                  color="$textSubdued"
                  flexShrink={0}
                >
                  {nextOpenText}
                </SizableText>
              </XStack>
            ) : null}
          </XStack>
        </XStack>
      ) : (
        <XStack
          borderRadius="$1"
          bg={chip.bg}
          justifyContent="center"
          alignItems="center"
          gap={3}
          px="$1"
        >
          <Icon name={chip.icon} size="$3" color={chip.color} />
          <SizableText fontSize={10} color={chip.color} lineHeight={16}>
            {chip.titleId !== undefined
              ? intl.formatMessage({ id: chip.titleId })
              : chip.title}
          </SizableText>
        </XStack>
      );

    const tooltipDescription = tokenStatus
      ? tokenStatus.description
      : description;
    if (disableTooltip || !tooltipDescription || platformEnv.isNative) {
      return badge;
    }

    return (
      <LazyTooltip
        hovering
        // The inline row starts the header's left edge; align its tooltip
        // there too, like the trading-hours panel the share chip opens.
        placement={displayVariant === 'inline' ? 'bottom-start' : 'bottom'}
        renderContent={tooltipDescription}
        renderTrigger={<Stack cursor="pointer">{badge}</Stack>}
      />
    );
  },
);
StockIsOpenBadge.displayName = 'StockIsOpenBadge';

/**
 * Standard entry composition used by every trading-hours surface: the status
 * chip wired to open the panel (hover popover on desktop, bottom-sheet dialog
 * on native/small screens). Renders nothing for tokens without stock data.
 */
const StockMarketStatusBadge = memo(
  ({
    stock,
    variant,
    inlineSize,
    showLastUpdate,
    timeText,
    label,
    tokenTrading,
    marketSession,
  }: {
    stock?: IMarketStockInfo;
    /** Keeps the chip on the session of the price it sits beside. */
    marketSession?: `${EUSMarketSessionKey}`;
    variant?: 'badge' | 'inline';
    inlineSize?: 'md' | 'sm';
    showLastUpdate?: boolean;
    /** The price's own time, part of the same trigger as the status. */
    timeText?: string;
    /** Shown in place of the live status, opening the same trading hours. */
    label?: ReactElement;
    /** Pass while the token price is shown: the chip follows that token. */
    tokenTrading?: IStockTokenTradingStatus;
  }) => {
    const intl = useIntl();
    const media = useMedia();
    const tokenStatus = useStockTokenStatus(tokenTrading, stock);
    const stockKey =
      stock && stock.isUSListing !== false
        ? `${stock.source ?? ''}:${stock.stockId ?? stock.title ?? stock.subtitle}`
        : undefined;
    const [pendingStockKey, setPendingStockKey] = useState<string>();
    const [availableWidth, setAvailableWidth] = useState(0);
    const handleLayout = useCallback(
      ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => {
        setAvailableWidth(Math.round(nativeEvent.layout.width));
      },
      [],
    );
    useEffect(() => {
      setPendingStockKey(undefined);
    }, [stockKey]);
    const handleDefaultOpenConsumed = useCallback(() => {
      setPendingStockKey(undefined);
    }, []);
    if (!stock) {
      return null;
    }
    const isTokenTradable =
      tokenStatus?.variant === EUSMarketStatusVariant.TokenTradable;
    const useSheetDialog = platformEnv.isNative || media.md;
    const trigger = label ?? (
      <StockIsOpenBadge
        stock={stock}
        tokenStatus={tokenStatus}
        // A tradable token explains itself in a hover tooltip on wide screens.
        disableTooltip={!isTokenTradable || useSheetDialog}
        variant={variant}
        inlineSize={inlineSize}
        showLastUpdate={showLastUpdate}
        timeText={timeText}
        marketSession={marketSession}
        availableWidth={variant === 'inline' ? availableWidth : undefined}
      />
    );
    if (isTokenTradable) {
      const tradableTrigger = useSheetDialog ? (
        <Stack
          cursor="pointer"
          onPress={(event) => {
            event.stopPropagation();
            Dialog.show({
              title: intl.formatMessage({
                id: ETranslations.market_token_trading__title,
              }),
              description: tokenStatus?.description,
              showCancelButton: false,
              onConfirmText: intl.formatMessage({
                id: ETranslations.global_ok,
              }),
            });
          }}
        >
          {trigger}
        </Stack>
      ) : (
        trigger
      );
      return variant === 'inline' ? (
        <Stack onLayout={handleLayout}>
          <Stack alignSelf="flex-start">{tradableTrigger}</Stack>
        </Stack>
      ) : (
        tradableTrigger
      );
    }
    if (tokenStatus) {
      // A closed or halted token says nothing about the listing's sessions,
      // which can be open meanwhile, so it does not open the listing's
      // trading-hours panel; the inline countdown carries the reopening.
      return variant === 'inline' ? (
        <Stack onLayout={handleLayout}>
          <Stack alignSelf="flex-start">{trigger}</Stack>
        </Stack>
      ) : (
        trigger
      );
    }
    if (stock.isUSListing === false) {
      return trigger;
    }
    const interactiveTrigger = (
      <Suspense
        fallback={
          <Stack
            cursor="default"
            onPress={(event) => {
              event.stopPropagation();
              setPendingStockKey(stockKey);
            }}
          >
            {trigger}
          </Stack>
        }
      >
        <TradingHoursTrigger
          stock={stock}
          renderTrigger={trigger}
          defaultOpen={stockKey !== undefined && pendingStockKey === stockKey}
          onDefaultOpenConsumed={handleDefaultOpenConsumed}
        />
      </Suspense>
    );
    // Measure the full row without making its empty space interactive.
    return variant === 'inline' ? (
      <Stack onLayout={handleLayout}>
        <Stack alignSelf="flex-start">{interactiveTrigger}</Stack>
      </Stack>
    ) : (
      interactiveTrigger
    );
  },
);
StockMarketStatusBadge.displayName = 'StockMarketStatusBadge';

const STOCK_SESSION_VARIANTS = {
  preMarket: EUSMarketStatusVariant.PreMarket,
  regular: EUSMarketStatusVariant.Open,
  postMarket: EUSMarketStatusVariant.PostMarket,
  overnight: EUSMarketStatusVariant.Overnight,
} as const;

/**
 * Names a session that is over, for a price that last moved in it. Laid out
 * like the inline status chip, without its session color.
 */
export function StockSessionLabel({
  session,
  inlineSize = 'md',
}: {
  session: keyof typeof STOCK_SESSION_VARIANTS;
  inlineSize?: 'md' | 'sm';
}) {
  const intl = useIntl();
  const chip = STOCK_MARKET_STATUS_CHIPS[STOCK_SESSION_VARIANTS[session]];
  const isCompact = inlineSize === 'sm';
  return (
    <XStack testID="stock-session-label" alignItems="center" gap="$1">
      <Stack px={isCompact ? '$0' : '$0.5'}>
        <Icon name={chip.icon} size="$4" color="$iconSubdued" />
      </Stack>
      <SizableText
        size={isCompact ? '$bodySmMedium' : '$bodyMd'}
        color="$textSubdued"
      >
        {chip.titleId ? intl.formatMessage({ id: chip.titleId }) : chip.title}
      </SizableText>
    </XStack>
  );
}

const StockSourceLogo = memo(
  ({ stock }: { stock: IMarketStockInfo | undefined }) => {
    if (!stock?.sourceLogoUri) {
      return null;
    }

    const image = (
      <Image
        width={14}
        height={14}
        borderRadius="$full"
        source={{ uri: stock.sourceLogoUri }}
      />
    );

    if (stock.title && !platformEnv.isNative) {
      return (
        <LazyTooltip
          hovering
          placement="top"
          renderContent={stock.title}
          renderTrigger={<Stack cursor="pointer">{image}</Stack>}
        />
      );
    }

    return image;
  },
);
StockSourceLogo.displayName = 'StockSourceLogo';

export {
  StockIsOpenBadge,
  StockMarketStatusBadge,
  StockSourceLogo,
  SubtitleBadge,
};

export {
  getSubtitleTextSize,
  LeverageBadge,
  PerpDexBadge,
  SubtitleText,
} from '@onekeyhq/kit/src/components/MarketPerpsTokenListItem/PerpsRowBadges';
