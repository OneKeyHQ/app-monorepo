package so.onekey.app.wallet.floatingchart;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.NumberFormat;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Numbers and times as the window writes them. */
final class FloatingChartFormat {
    static final class Tick {
        final int index;
        final String label;

        Tick(int index, String label) {
            this.index = index;
            this.label = label;
        }
    }

    private static final int DAY_SECONDS = 86_400;
    private static final int MONTH_SECONDS = 30 * DAY_SECONDS;
    private static final int[] DURATIONS = {
        300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200,
        DAY_SECONDS, 2 * DAY_SECONDS, 3 * DAY_SECONDS, 7 * DAY_SECONDS, 14 * DAY_SECONDS,
    };
    private static final int[] MONTHS = { 1, 2, 3, 6, 12, 24, 60 };

    private final NumberFormat formatter;

    FloatingChartFormat(Locale locale) {
        formatter = NumberFormat.getNumberInstance(locale);
        formatter.setRoundingMode(RoundingMode.HALF_UP);
    }

    /** Groups a price and keeps the decimals the exchange sent. */
    String price(String text) {
        try {
            return number(new BigDecimal(text), decimals(text), decimals(text), true);
        } catch (NumberFormatException ignored) {
            return text;
        }
    }

    /** A price on the chart, without the zeros that say nothing. */
    String level(double value, int decimals) {
        return number(BigDecimal.valueOf(value), 0, decimals, false);
    }

    String percent(double value) {
        // Rounds first, so a tiny loss does not read as minus zero.
        double rounded = Math.round(value * 100) / 100d;
        return (rounded < 0 ? "-" : "+") + number(BigDecimal.valueOf(Math.abs(rounded)), 2, 2, true) + "%";
    }

    private String number(BigDecimal value, int minimumDecimals, int maximumDecimals, boolean grouped) {
        formatter.setGroupingUsed(grouped);
        formatter.setMinimumFractionDigits(minimumDecimals);
        formatter.setMaximumFractionDigits(maximumDecimals);
        return formatter.format(value);
    }

    static int decimals(String text) {
        int point = text.indexOf('.');
        return point < 0 ? 0 : text.length() - point - 1;
    }

    /**
     * Picks the candles whose time is written under the chart.
     *
     * @param minimumGap the candles a label needs to itself
     */
    static List<Tick> ticks(List<FloatingChartCandle> candles, int intervalSeconds, int minimumGap, ZoneId zone) {
        List<Tick> ticks = new ArrayList<>();
        if (candles.isEmpty() || intervalSeconds <= 0 || minimumGap <= 0) return ticks;
        long minimum = (long) intervalSeconds * minimumGap;
        int duration = 0;
        for (int index = 0; index < DURATIONS.length && duration == 0 && intervalSeconds < MONTH_SECONDS / 4; index++) {
            if (DURATIONS[index] >= minimum) duration = DURATIONS[index];
        }
        int monthStep = MONTHS[MONTHS.length - 1];
        for (int index = MONTHS.length - 1; index >= 0; index--) {
            if ((long) MONTHS[index] * MONTH_SECONDS >= minimum) monthStep = MONTHS[index];
        }
        Long previousBucket = null;
        int previousDay = 0;
        for (int index = 0; index < candles.size(); index++) {
            ZonedDateTime time = Instant.ofEpochMilli(candles.get(index).time).atZone(zone);
            long bucket = duration > 0
                ? Math.floorDiv(time.toEpochSecond() + time.getOffset().getTotalSeconds(), (long) duration)
                : (time.getYear() * 12 + time.getMonthValue() - 1) / monthStep;
            boolean opensDay = previousDay != 0 && previousDay != time.getDayOfMonth();
            previousDay = time.getDayOfMonth();
            // Only the first candle of a bucket names it, also where the candles
            // do not open on the hour the bucket starts at.
            boolean opensBucket = previousBucket != null && previousBucket != bucket;
            previousBucket = bucket;
            if (!opensBucket) continue;
            String label;
            if (duration == 0) {
                label = String.format(Locale.ROOT, "%04d/%02d", time.getYear(), time.getMonthValue());
            } else if (duration < DAY_SECONDS && !opensDay) {
                label = String.format(Locale.ROOT, "%02d:%02d", time.getHour(), time.getMinute());
            } else {
                label = String.format(Locale.ROOT, "%02d/%02d", time.getMonthValue(), time.getDayOfMonth());
            }
            ticks.add(new Tick(index, label));
        }
        return ticks;
    }
}
