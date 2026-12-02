package so.onekey.app.wallet.floatingchart;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Plain Java, so it runs on the JVM as well as on a device. */
public final class FloatingChartContractTest {
    private static final long DAY = 86_400_000L;
    /** 2026-11-30, a Monday. */
    private static final long MONDAY = 1_795_996_800_000L;
    private static final FloatingChartConfig.Interval HOUR = new FloatingChartConfig.Interval("1H", "1h", 3600, "");

    private static FloatingChartCandle candle(long time, double open, double high, double low, double close,
                                              long trades) {
        return new FloatingChartCandle(time, open, high, low, close, String.valueOf(close), trades);
    }

    private static FloatingChartCandle candle(long time) {
        return candle(time, 10, 12, 8, 11, 1);
    }

    private static List<Long> times(List<FloatingChartCandle> candles) {
        List<Long> result = new ArrayList<>();
        for (FloatingChartCandle candle : candles) result.add(candle.time);
        return result;
    }

    private static List<String> labels(List<FloatingChartFormat.Tick> ticks) {
        List<String> result = new ArrayList<>();
        for (FloatingChartFormat.Tick tick : ticks) result.add(tick.label);
        return result;
    }

    private static JSONObject config() throws JSONException {
        JSONObject colors = new JSONObject();
        for (String key : Arrays.asList("background", "text", "textSubdued", "badgeBackground", "border", "positive",
            "negative", "candleUp", "candleDown", "wickUp", "wickDown", "priceLineUp", "priceLineDown")) {
            colors.put(key, "#30A46C80");
        }
        return new JSONObject()
            .put("instrument", new JSONObject().put("coin", "BTC").put("title", "BTCUSDC").put("badge", "Perp")
                .put("interval", new JSONObject().put("label", "1H").put("source", "1h").put("sourceSeconds", 3600)))
            .put("appearance", new JSONObject().put("colors", colors)
                .put("fonts", new JSONObject().put("regular", "R").put("medium", "M").put("semibold", "S"))
                .put("labels", new JSONObject().put("price", "Last price").put("close", "Close").put("open", "Open"))
                .put("locale", "en-US"));
    }

    @Test
    public void parsesConfig() throws JSONException {
        FloatingChartConfig parsed = FloatingChartConfig.parse(config().toString());
        assertEquals("BTC", parsed.instrument.coin);
        assertEquals(0, parsed.instrument.historyStart);
        assertTrue(parsed.instrument.interval.sameAs(HOUR));
        assertEquals(0x8030A46C, parsed.appearance.positive);
        assertEquals(Locale.US, parsed.appearance.locale);

        JSONObject broken = config();
        broken.getJSONObject("appearance").getJSONObject("colors").put("text", "green");
        assertThrows(IllegalArgumentException.class, () -> FloatingChartConfig.parse(broken.toString()));
        JSONObject unnamed = config();
        unnamed.getJSONObject("instrument").put("coin", "");
        assertThrows(IllegalArgumentException.class, () -> FloatingChartConfig.parse(unnamed.toString()));
    }

    @Test
    public void parsesColors() {
        assertEquals(0xFFFFFFFF, FloatingChartConfig.parseColor("#FFFFFF"));
        assertEquals(0x00FFFFFF, FloatingChartConfig.parseColor("#FFFFFF00"));
        assertThrows(IllegalArgumentException.class, () -> FloatingChartConfig.parseColor("#FFF"));
    }

    @Test
    public void parsesCandles() throws JSONException {
        JSONObject json = new JSONObject("{\"t\":1796137200000,\"T\":1796140799999,\"s\":\"BTC\",\"i\":\"1h\","
            + "\"o\":\"61070.0\",\"c\":\"60823.0\",\"h\":\"61073.0\",\"l\":\"60419.0\",\"v\":\"1\",\"n\":27692}");
        FloatingChartCandle parsed = FloatingChartCandle.parse(json);
        assertEquals(1_796_137_200_000L, parsed.time);
        assertEquals("60823.0", parsed.closeText);
        assertEquals(27692, parsed.trades);
        assertThrows(JSONException.class, () -> FloatingChartCandle.parse(new JSONObject(json.toString()).put("h", "1")));
        assertThrows(JSONException.class, () -> FloatingChartCandle.parse(new JSONObject(json.toString()).put("o", "x")));
    }

    @Test
    public void keepsTheLatestCandles() {
        FloatingChartSeries series = new FloatingChartSeries(HOUR, 0);
        series.merge(Arrays.asList(candle(2, 10, 12, 8, 9, 5), candle(1), candle(3)));
        assertEquals(Arrays.asList(1L, 2L, 3L), times(series.candles()));
        series.apply(candle(3, 10, 13, 8, 12, 2));
        assertEquals(12, series.candles().get(2).close, 0);
        // An older copy of a candle is ignored.
        series.apply(candle(2, 10, 12, 8, 1, 4));
        assertEquals(9, series.candles().get(1).close, 0);
        for (long time = 4; time <= 200; time++) series.apply(candle(time));
        assertEquals(FloatingChartSeries.VISIBLE_LIMIT, series.candles().size());
        assertEquals(200, series.candles().get(FloatingChartSeries.VISIBLE_LIMIT - 1).time);

        FloatingChartSeries bounded = new FloatingChartSeries(HOUR, 10);
        bounded.merge(Arrays.asList(candle(9), candle(10)));
        assertEquals(Collections.singletonList(10L), times(bounded.candles()));
    }

    @Test
    public void buildsCalendarCandles() {
        assertEquals(MONDAY, FloatingChartSeries.bucketStart(MONDAY + 6 * DAY, "week"));
        assertEquals(MONDAY - 7 * DAY, FloatingChartSeries.bucketStart(MONDAY - 1, "week"));
        assertEquals(MONDAY + DAY, FloatingChartSeries.bucketStart(MONDAY + 6 * DAY, "month"));
        assertEquals(MONDAY - 29 * DAY, FloatingChartSeries.bucketStart(MONDAY, "month"));

        FloatingChartSeries series = new FloatingChartSeries(
            new FloatingChartConfig.Interval("1W", "1d", 86_400, "week"), 0);
        series.merge(Arrays.asList(candle(MONDAY, 10, 15, 9, 12, 1), candle(MONDAY + DAY, 12, 20, 11, 18, 1),
            candle(MONDAY + 2 * DAY, 18, 19, 5, 6, 1), candle(MONDAY + 7 * DAY)));
        List<FloatingChartCandle> candles = series.candles();
        assertEquals(2, candles.size());
        assertEquals(10, candles.get(0).open, 0);
        assertEquals(20, candles.get(0).high, 0);
        assertEquals(5, candles.get(0).low, 0);
        assertEquals("6.0", candles.get(0).closeText);
    }

    @Test
    public void formatsNumbers() {
        FloatingChartFormat english = new FloatingChartFormat(Locale.US);
        assertEquals("61,267.0", english.price("61267.0"));
        assertEquals("0.003535", english.price("0.003535"));
        assertEquals("abc", english.price("abc"));
        assertEquals("61.267,5", new FloatingChartFormat(Locale.GERMANY).price("61267.5"));
        assertEquals("61267", english.level(61267, 1));
        assertEquals("158.7", english.level(158.7, 2));
        assertEquals("+2.78%", english.percent(2.784));
        assertEquals("-0.50%", english.percent(-0.5));
        assertEquals("+0.00%", english.percent(-0.001));
    }

    @Test
    public void picksTimeLabels() {
        long midnight = MONDAY + DAY;
        List<FloatingChartCandle> hours = new ArrayList<>();
        for (int index = 0; index < 37; index++) hours.add(candle(midnight + (index - 13) * 3_600_000L));
        List<FloatingChartFormat.Tick> ticks = FloatingChartFormat.ticks(hours, 3600, 12, ZoneOffset.UTC);
        assertEquals(Arrays.asList("12:00", "12/01", "12:00"), labels(ticks));
        assertEquals(13, ticks.get(1).index);
        // Half-hour offsets never open a candle on the hour.
        assertEquals(Arrays.asList("12/01", "12:30", "12/02"),
            labels(FloatingChartFormat.ticks(hours, 3600, 12, ZoneId.of("Asia/Kolkata"))));
        assertTrue(FloatingChartFormat.ticks(Collections.emptyList(), 60, 12, ZoneOffset.UTC).isEmpty());
    }
}
