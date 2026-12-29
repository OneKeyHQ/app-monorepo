package so.onekey.app.wallet.floatingchart;

import androidx.annotation.Nullable;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Locale;

/**
 * What the window shows. JavaScript owns every choice in here: the window looks
 * nothing up in the app's settings, wallet or storage.
 */
final class FloatingChartConfig {
    static final class Interval {
        static final String WEEK = "week";
        static final String MONTH = "month";

        /** As the chart's interval row names it, e.g. {@code 1H}. */
        final String label;
        /** The exchange interval to request, e.g. {@code 1h}. */
        final String source;
        final int sourceSeconds;
        /**
         * Builds weekly or monthly candles from the requested daily ones, or
         * empty. The exchange's own weeks start on Thursdays.
         */
        final String calendar;

        Interval(String label, String source, int sourceSeconds, String calendar) {
            if (sourceSeconds <= 0) throw new IllegalArgumentException("Invalid interval");
            if (!calendar.isEmpty() && !WEEK.equals(calendar) && !MONTH.equals(calendar)) {
                throw new IllegalArgumentException("Invalid calendar");
            }
            this.label = label;
            this.source = source;
            this.sourceSeconds = sourceSeconds;
            this.calendar = calendar;
        }

        int seconds() {
            if (WEEK.equals(calendar)) return 7 * 86_400;
            return MONTH.equals(calendar) ? 30 * 86_400 : sourceSeconds;
        }

        boolean sameAs(Interval other) {
            return label.equals(other.label) && source.equals(other.source)
                && sourceSeconds == other.sourceSeconds && calendar.equals(other.calendar);
        }
    }

    /**
     * Where the exchange's own chart starts an instrument whose earlier data it
     * does not show. The app's chart follows the same rule.
     */
    static final class HistoryBoundary {
        /** Candles that closed before this time, in milliseconds, are left out. */
        final long startTime;
        /** Caps the prices of the candle open at {@link #startTime}. */
        final double openingPriceCap;

        HistoryBoundary(long startTime, double openingPriceCap) {
            this.startTime = startTime;
            this.openingPriceCap = openingPriceCap;
        }

        static boolean same(@Nullable HistoryBoundary first, @Nullable HistoryBoundary second) {
            if (first == null || second == null) return first == second;
            return first.startTime == second.startTime && first.openingPriceCap == second.openingPriceCap;
        }
    }

    static final class Instrument {
        /** Hyperliquid coin id, e.g. {@code BTC}, {@code xyz:NVDA} or {@code @107}. */
        final String coin;
        final String title;
        final String badge;
        final Interval interval;
        @Nullable final HistoryBoundary historyBoundary;

        Instrument(JSONObject json) throws JSONException {
            coin = json.getString("coin");
            if (coin.isEmpty()) throw new IllegalArgumentException("Invalid coin");
            title = json.getString("title");
            badge = json.getString("badge");
            JSONObject value = json.getJSONObject("interval");
            interval = new Interval(value.getString("label"), value.getString("source"),
                value.getInt("sourceSeconds"), value.optString("calendar", ""));
            JSONObject boundary = json.optJSONObject("historyBoundary");
            historyBoundary = boundary == null ? null
                : new HistoryBoundary(boundary.getLong("startTime"), boundary.getDouble("openingPriceCap"));
        }

        boolean sameAs(Instrument other) {
            return coin.equals(other.coin) && title.equals(other.title) && badge.equals(other.badge)
                && interval.sameAs(other.interval) && HistoryBoundary.same(historyBoundary, other.historyBoundary);
        }
    }

    static final class Appearance {
        final int background;
        final int text;
        final int textSubdued;
        final int badgeBackground;
        final int border;
        final int positive;
        final int negative;
        final int candleUp;
        final int candleDown;
        final int wickUp;
        final int wickDown;
        final int priceLineUp;
        final int priceLineDown;
        final String regularFont;
        final String mediumFont;
        final String semiboldFont;
        final String priceLabel;
        final String closeLabel;
        final String openLabel;
        final Locale locale;

        Appearance(JSONObject json) throws JSONException {
            JSONObject colors = json.getJSONObject("colors");
            background = color(colors, "background");
            text = color(colors, "text");
            textSubdued = color(colors, "textSubdued");
            badgeBackground = color(colors, "badgeBackground");
            border = color(colors, "border");
            positive = color(colors, "positive");
            negative = color(colors, "negative");
            candleUp = color(colors, "candleUp");
            candleDown = color(colors, "candleDown");
            wickUp = color(colors, "wickUp");
            wickDown = color(colors, "wickDown");
            priceLineUp = color(colors, "priceLineUp");
            priceLineDown = color(colors, "priceLineDown");
            JSONObject fonts = json.getJSONObject("fonts");
            regularFont = fonts.getString("regular");
            mediumFont = fonts.getString("medium");
            semiboldFont = fonts.getString("semibold");
            JSONObject labels = json.getJSONObject("labels");
            priceLabel = labels.getString("price");
            closeLabel = labels.getString("close");
            openLabel = labels.getString("open");
            locale = Locale.forLanguageTag(json.getString("locale"));
        }

        private static int color(JSONObject colors, String key) throws JSONException {
            return parseColor(colors.getString(key));
        }
    }

    final Instrument instrument;
    final Appearance appearance;

    FloatingChartConfig(Instrument instrument, Appearance appearance) {
        this.instrument = instrument;
        this.appearance = appearance;
    }

    static FloatingChartConfig parse(String json) throws JSONException {
        JSONObject value = new JSONObject(json);
        return new FloatingChartConfig(new Instrument(value.getJSONObject("instrument")),
            new Appearance(value.getJSONObject("appearance")));
    }

    /** {@code #RRGGBB} or {@code #RRGGBBAA}, the only spellings JavaScript sends, as ARGB. */
    static int parseColor(String hex) {
        if (!hex.matches("#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?")) throw new IllegalArgumentException("Invalid color");
        long value = Long.parseLong(hex.substring(1), 16);
        if (hex.length() == 7) return (int) (0xff000000L | value);
        return (int) (((value & 0xff) << 24) | (value >> 8));
    }
}
