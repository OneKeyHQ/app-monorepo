package so.onekey.app.wallet.floatingchart;

import org.json.JSONException;
import org.json.JSONObject;

final class FloatingChartCandle {
    /** Open time in milliseconds. */
    final long time;
    /** Close time in milliseconds. */
    final long closeTime;
    final double open;
    final double high;
    final double low;
    final double close;
    /** The close as the exchange sent it, whose decimals the price keeps. */
    final String closeText;
    /** Only ever grows for one candle, so it tells which copy is newer. */
    final long trades;

    FloatingChartCandle(long time, long closeTime, double open, double high, double low, double close,
                        String closeText, long trades) {
        this.time = time;
        this.closeTime = closeTime;
        this.open = open;
        this.high = high;
        this.low = low;
        this.close = close;
        this.closeText = closeText;
        this.trades = trades;
    }

    static FloatingChartCandle parse(JSONObject json) throws JSONException {
        double high = price(json, "h");
        double low = price(json, "l");
        if (high < low) throw new JSONException("Invalid range");
        long time = json.getLong("t");
        return new FloatingChartCandle(time, json.optLong("T", time), price(json, "o"), high, low, price(json, "c"),
            json.getString("c"), json.optLong("n", 0));
    }

    private static double price(JSONObject json, String key) throws JSONException {
        try {
            double value = Double.parseDouble(json.getString(key));
            if (!Double.isNaN(value) && !Double.isInfinite(value)) return value;
        } catch (NumberFormatException ignored) {
            // Reported below with the values that parse but are no price.
        }
        throw new JSONException("Invalid price");
    }
}
