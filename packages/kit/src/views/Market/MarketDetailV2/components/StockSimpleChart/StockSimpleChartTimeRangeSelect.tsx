import { useCallback, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  Select,
  SizableText,
  YStack,
} from '@onekeyhq/components';
import type { IKeyOfIcons, ISelectItem } from '@onekeyhq/components';
import type { IMarketPriceSource } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EUSMarketSessionKey,
  getUSMarketTradingHours,
} from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type { IMarketStockTradingHours } from '@onekeyhq/shared/types/marketV2';

import { useMarketBasicConfig } from '../../../hooks/useMarketBasicConfig';

import {
  type IStockSimpleChartRange,
  type IStockSimpleChartSelection,
  type IStockSimpleChartSession,
  STOCK_SHARE_SIMPLE_CHART_RANGES,
  STOCK_SHARE_TRADING_DAY_SIMPLE_CHART_RANGES,
  STOCK_SIMPLE_CHART_SESSIONS,
  STOCK_SIMPLE_CHART_TRADING_DAY_SELECTION,
  TOKEN_SIMPLE_CHART_RANGES,
  getStockSimpleChartSessionWindow,
  resolveStockSimpleChartDefaultSelection,
  resolveStockSimpleChartRangeForPriceMode,
} from './stockSimpleChartData';

const SESSION_LABEL_IDS: Record<IStockSimpleChartSession, ETranslations> = {
  overnight: ETranslations.trading_hours_overnight,
  preMarket: ETranslations.trading_hours_pre_market,
  regular: ETranslations.trading_hours_regular_market,
  postMarket: ETranslations.trading_hours_post_market,
  fullHours: ETranslations.market_chart_all_sessions__title,
};

const SESSION_ICONS: Record<IStockSimpleChartSession, IKeyOfIcons> = {
  overnight: 'MoonOutline',
  preMarket: 'SunriseOutline',
  regular: 'SunOutline',
  postMarket: 'SunDownOutline',
  fullHours: 'ClockTimeHistoryOutline',
};

type IStockChartSelectionRef = {
  current?: IStockSimpleChartSelection;
};

type IStockChartEntry = {
  scopeKey?: string;
  enteredAt: number;
  selectionRef?: IStockChartSelectionRef;
  marketSession?: string;
  selection?: IStockSimpleChartSelection;
};

function createStockChartEntry({
  enteredAt = Date.now(),
  scopeKey,
  selectionRef,
  stockId,
  tokenScopeKey,
}: {
  enteredAt?: number;
  scopeKey?: string;
  selectionRef?: IStockChartSelectionRef;
  stockId?: string;
  tokenScopeKey?: string;
}): IStockChartEntry {
  const retained = selectionRef?.current;
  const isRetainedValid =
    Boolean(retained) &&
    (!tokenScopeKey ||
      !retained?.tokenScopeKey ||
      retained.tokenScopeKey === tokenScopeKey ||
      (!retained.isAutoFallback && Boolean(stockId)));
  return {
    scopeKey,
    enteredAt,
    selectionRef,
    selection: isRetainedValid ? retained : undefined,
  };
}

function isStockSimpleChartSession(
  value: string,
): value is IStockSimpleChartSession {
  return (STOCK_SIMPLE_CHART_SESSIONS as readonly string[]).includes(value);
}

/**
 * The range toolbar's one selection, shared by every surface that draws the
 * stock simple chart. Sessions only exist on the share quote, so the token
 * price mode reads the selection as its plain range.
 */
export function useStockSimpleChartSelection(
  priceMode: IMarketPriceSource,
  // The raw backend enum on the quote's market status, e.g. `PRE_MARKET`.
  marketSession?: string,
  // Whether the listing has trading sessions (US listings only so far).
  sessionsSupported = true,
  stockId?: string,
  quoteRequestedAt?: number,
  stockEnteredAt?: number,
  // Scoped to the current page visit so switching Simple <-> Pro keeps
  // a manual pick while leaving and re-entering resets to the entry default.
  chartSelectionRef?: IStockChartSelectionRef,
  // Optional token identity so non-stock token switches reset selection and
  // stock token-variant switches do not inherit another variant's auto-fallback.
  tokenScopeKey?: string,
) {
  const showsSessions = priceMode === 'share' && sessionsSupported;
  const { basicConfig } = useMarketBasicConfig({ enabled: sessionsSupported });
  const tradingHours = basicConfig?.stockTradingHours?.US;
  const entryScopeKey = stockId ?? tokenScopeKey;
  const [storedEntry, setStockEntry] = useState(() =>
    createStockChartEntry({
      enteredAt: stockEnteredAt,
      scopeKey: entryScopeKey,
      selectionRef: chartSelectionRef,
      stockId,
      tokenScopeKey,
    }),
  );
  const entry =
    storedEntry.scopeKey === entryScopeKey &&
    storedEntry.selectionRef === chartSelectionRef
      ? storedEntry
      : createStockChartEntry({
          enteredAt: stockEnteredAt,
          scopeKey: entryScopeKey,
          selectionRef: chartSelectionRef,
          stockId,
          tokenScopeKey,
        });
  let entryMarketSession = entry.marketSession;
  if (entryMarketSession === undefined && sessionsSupported) {
    const schedule = getUSMarketTradingHours(
      new Date(entry.enteredAt),
      tradingHours,
    );
    if (schedule) {
      entryMarketSession =
        schedule.activeRow === EUSMarketSessionKey.Overnight
          ? 'OVERNIGHT'
          : 'CLOSED';
    } else if (
      // Cached stock detail may have been fetched before this entry.
      quoteRequestedAt !== undefined &&
      quoteRequestedAt >= entry.enteredAt
    ) {
      entryMarketSession = marketSession;
    }
  }
  if (entry !== storedEntry || entryMarketSession !== entry.marketSession) {
    setStockEntry({ ...entry, marketSession: entryMarketSession });
  }
  const activeSelection =
    entry.selection?.isAutoFallback &&
    tokenScopeKey &&
    entry.selection.tokenScopeKey !== tokenScopeKey
      ? undefined
      : entry.selection;
  const selection =
    activeSelection ??
    (sessionsSupported
      ? resolveStockSimpleChartDefaultSelection({
          marketSession: entryMarketSession,
        })
      : STOCK_SIMPLE_CHART_TRADING_DAY_SELECTION);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // Token All maps to share 5Y first. Only a range the share chart has no
  // counterpart for (1H) returns to the capsule's session there.
  const modeRange = resolveStockSimpleChartRangeForPriceMode({
    priceMode,
    range: selection.range,
  });
  const isShareWithoutRange =
    showsSessions &&
    !selection.session &&
    !(STOCK_SHARE_SIMPLE_CHART_RANGES as readonly string[]).includes(modeRange);
  const session = showsSessions
    ? (selection.session ??
      (isShareWithoutRange ? selection.lastSession : undefined))
    : undefined;
  const range = isShareWithoutRange ? '1D' : modeRange;
  const pickSelection = useCallback(
    (next: IStockSimpleChartSelection) => {
      setStockEntry((current) =>
        current.scopeKey === entryScopeKey &&
        current.selectionRef === chartSelectionRef
          ? { ...current, selection: next }
          : current,
      );
      if (chartSelectionRef) {
        chartSelectionRef.current = next;
      }
    },
    [chartSelectionRef, entryScopeKey],
  );
  const selectRange = useCallback(
    (next: IStockSimpleChartRange) => {
      pickSelection({
        range: next,
        lastSession: selectionRef.current.lastSession,
        ...(tokenScopeKey ? { tokenScopeKey } : undefined),
      });
    },
    [pickSelection, tokenScopeKey],
  );
  const selectAutoFallbackRange = useCallback(
    (next: IStockSimpleChartRange) => {
      pickSelection({
        range: next,
        lastSession: selectionRef.current.lastSession,
        isAutoFallback: true,
        ...(tokenScopeKey ? { tokenScopeKey } : undefined),
      });
    },
    [pickSelection, tokenScopeKey],
  );
  const selectSession = useCallback(
    (next: IStockSimpleChartSession) => {
      pickSelection({
        range: '1D',
        session: next,
        lastSession: next,
        ...(tokenScopeKey ? { tokenScopeKey } : undefined),
      });
    },
    [pickSelection, tokenScopeKey],
  );
  let chartRanges: readonly IStockSimpleChartRange[] =
    TOKEN_SIMPLE_CHART_RANGES;
  if (priceMode === 'share') {
    chartRanges = showsSessions
      ? STOCK_SHARE_SIMPLE_CHART_RANGES
      : STOCK_SHARE_TRADING_DAY_SIMPLE_CHART_RANGES;
  }
  return {
    range,
    session,
    // True once the user (or an auto-fallback for this token) has chosen a
    // selection for this visit, so Simple -> Pro -> Simple keeps empty picks.
    hasExplicitSelection: Boolean(activeSelection),
    // The capsule and its sessions; ranges only otherwise.
    showsSessions,
    chartRanges,
    tradingHours,
    // What the capsule names, drawn or not.
    capsuleSession: selection.lastSession,
    // The quick range buttons stay unselected while a session is drawn.
    selectedRange: session ? undefined : range,
    selectRange,
    selectAutoFallbackRange,
    selectSession,
  };
}

export function StockSimpleChartTimeRangeSelect({
  activateOnPress = false,
  capsuleSession,
  height,
  session,
  testID,
  tradingHours,
  onSessionChange,
}: {
  // On a touch toolbar the capsule doubles as a range button: a press while a
  // range is drawn returns to its session, and only a press while it is
  // already active opens the list.
  activateOnPress?: boolean;
  // The session the capsule names while a range is drawn.
  capsuleSession: IStockSimpleChartSession;
  height: number;
  session?: IStockSimpleChartSession;
  testID: string;
  tradingHours?: IMarketStockTradingHours;
  onSessionChange: (session: IStockSimpleChartSession) => void;
}) {
  const intl = useIntl();
  const getSessionLabel = useCallback(
    (item: IStockSimpleChartSession) =>
      intl.formatMessage({ id: SESSION_LABEL_IDS[item] }),
    [intl],
  );
  // The ranges sit on the toolbar itself, so the list holds only sessions.
  const items = useMemo<ISelectItem[]>(() => {
    const format = new Intl.DateTimeFormat('en-GB', {
      timeZone: tradingHours?.timeZone ?? 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    return STOCK_SIMPLE_CHART_SESSIONS.map((item) => {
      const label = getSessionLabel(item);
      const window = getStockSimpleChartSessionWindow(tradingHours, item);
      let hours: string | undefined;
      if (window) {
        const range = `${format.format(window.start * 1000)} – ${format.format(
          window.end * 1000,
        )} ET`;
        hours = window.spansPreviousDay
          ? intl.formatMessage(
              { id: ETranslations.market_chart_session_prev_day_time__title },
              { time: range },
            )
          : range;
      }
      return {
        label,
        // The hours ride inside the label so both lines take the sizes this
        // list calls for rather than the Select defaults.
        labelComponent: (
          <YStack>
            <SizableText size="$bodyMdMedium">{label}</SizableText>
            {hours ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {hours}
              </SizableText>
            ) : null}
          </YStack>
        ),
        leading: (
          <Icon name={SESSION_ICONS[item]} size="$5" color="$iconSubdued" />
        ),
        value: item,
      };
    });
  }, [getSessionLabel, intl, tradingHours]);
  const handleChange = useCallback(
    (value: string) => {
      if (isStockSimpleChartSession(value)) {
        onSessionChange(value);
      }
    },
    [onSessionChange],
  );

  // Select opens from its trigger wrapper as well as from the trigger's own
  // press, so the open request itself is what gets redirected.
  const [isOpen, setIsOpen] = useState(false);
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen && activateOnPress && !session) {
        onSessionChange(capsuleSession);
        return;
      }
      setIsOpen(nextOpen);
    },
    [activateOnPress, capsuleSession, onSessionChange, session],
  );

  return (
    <Select
      testID={testID}
      open={isOpen}
      onOpenChange={handleOpenChange}
      title={intl.formatMessage({ id: ETranslations.trading_hours_title })}
      items={items}
      // Nothing is checked while a range is drawn.
      value={session}
      onChange={handleChange}
      // Commit the pick before the list closes, so a range pressed right after
      // cannot be overwritten by a session change that lands later.
      waitForChangeBeforeClose
      placement="top-start"
      renderTrigger={({ onPress }) => (
        <Button
          testID={`${testID}-trigger`}
          height={height}
          m="$0"
          pl="$2.5"
          pr="$2"
          borderWidth={0}
          size="small"
          // With a range picked the capsule drops its fill and reads as
          // unselected, like the quick range buttons beside it.
          variant={session ? 'secondary' : 'tertiary'}
          borderRadius="$full"
          iconAfter="ChevronDownSmallOutline"
          onPress={onPress}
        >
          {getSessionLabel(session ?? capsuleSession)}
        </Button>
      )}
    />
  );
}
