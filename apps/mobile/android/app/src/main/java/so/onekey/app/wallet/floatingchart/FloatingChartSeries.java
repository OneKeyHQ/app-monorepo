package so.onekey.app.wallet.floatingchart;

import androidx.annotation.Nullable;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** The requested candles, oldest first, and the ones to draw from them. */
final class FloatingChartSeries {
    /** More than the window can show, so it stays full. */
    static final int VISIBLE_LIMIT = 64;
    private static final long DAY_MS = 86_400_000L;

    private final FloatingChartConfig.Interval interval;
    @Nullable private final FloatingChartConfig.HistoryBoundary historyBoundary;
    private final List<FloatingChartCandle> source = new ArrayList<>();

    FloatingChartSeries(FloatingChartConfig.Interval interval,
                        @Nullable FloatingChartConfig.HistoryBoundary historyBoundary) {
        this.interval = interval;
        this.historyBoundary = historyBoundary;
    }

    int sourceLimit() {
        if (FloatingChartConfig.Interval.WEEK.equals(interval.calendar)) return VISIBLE_LIMIT * 7;
        return FloatingChartConfig.Interval.MONTH.equals(interval.calendar) ? VISIBLE_LIMIT * 31 : VISIBLE_LIMIT;
    }

    void merge(List<FloatingChartCandle> candles) {
        List<FloatingChartCandle> sorted = new ArrayList<>(candles);
        sorted.sort(Comparator.comparingLong(candle -> candle.time));
        for (FloatingChartCandle candle : sorted) apply(candle);
    }

    void apply(FloatingChartCandle received) {
        FloatingChartCandle candle = bounded(received, historyBoundary);
        if (candle == null) return;
        // Nearly always the last candle or the one after it.
        int index = source.size();
        while (index > 0 && source.get(index - 1).time >= candle.time) index--;
        if (index < source.size() && source.get(index).time == candle.time) {
            // A history response can be older than the update it arrives after.
            if (candle.trades >= source.get(index).trades) source.set(index, candle);
        } else {
            source.add(index, candle);
        }
        if (source.size() > sourceLimit()) source.subList(0, source.size() - sourceLimit()).clear();
    }

    /**
     * The candle as the exchange's chart shows it: null when it closed before
     * the boundary, its prices capped when it opened before it.
     */
    @Nullable
    static FloatingChartCandle bounded(FloatingChartCandle candle,
                                       @Nullable FloatingChartConfig.HistoryBoundary boundary) {
        if (boundary == null) return candle;
        if (candle.closeTime < boundary.startTime) return null;
        if (candle.time >= boundary.startTime) return candle;
        double cap = boundary.openingPriceCap;
        boolean isCloseCapped = candle.close > cap;
        // With the decimals the exchange sent, which the price keeps.
        String closeText = isCloseCapped
            ? BigDecimal.valueOf(cap).setScale(FloatingChartFormat.decimals(candle.closeText), RoundingMode.HALF_UP)
                .toPlainString()
            : candle.closeText;
        return new FloatingChartCandle(candle.time, candle.closeTime, Math.min(candle.open, cap),
            Math.min(candle.high, cap), Math.min(candle.low, cap), Math.min(candle.close, cap), closeText,
            candle.trades);
    }

    /** A copy that is safe to hand to another thread. */
    List<FloatingChartCandle> candles() {
        if (interval.calendar.isEmpty()) return new ArrayList<>(source);
        List<FloatingChartCandle> result = new ArrayList<>();
        for (FloatingChartCandle day : source) {
            long start = bucketStart(day.time, interval.calendar);
            FloatingChartCandle last = result.isEmpty() ? null : result.get(result.size() - 1);
            if (last != null && last.time == start) {
                result.set(result.size() - 1, new FloatingChartCandle(start, day.closeTime, last.open,
                    Math.max(last.high, day.high), Math.min(last.low, day.low), day.close, day.closeText, day.trades));
            } else {
                result.add(new FloatingChartCandle(start, day.closeTime, day.open, day.high, day.low, day.close,
                    day.closeText, day.trades));
            }
        }
        // The oldest bucket usually misses its first days.
        if (result.size() > VISIBLE_LIMIT) result.subList(0, result.size() - VISIBLE_LIMIT).clear();
        return result;
    }

    /** Weeks start on Monday and months on the 1st, in UTC, as on the app's chart. */
    static long bucketStart(long time, String calendar) {
        long days = Math.floorDiv(time, DAY_MS);
        if (FloatingChartConfig.Interval.WEEK.equals(calendar)) {
            // 1970-01-01 was a Thursday.
            return (days - Math.floorMod(days + 3, 7L)) * DAY_MS;
        }
        LocalDate date = Instant.ofEpochMilli(time).atZone(ZoneOffset.UTC).toLocalDate();
        return date.withDayOfMonth(1).toEpochDay() * DAY_MS;
    }
}
