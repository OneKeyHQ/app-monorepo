package so.onekey.app.wallet.floatingchart;

import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;

final class FloatingChartTrades {
    private FloatingChartTrades() {}

    /**
     * The price of the coin's latest trade among the exchange's recent ones, as
     * the exchange sent it.
     */
    @Nullable
    static String latestPrice(JSONArray trades, String coin) {
        String price = null;
        long latest = Long.MIN_VALUE;
        for (int index = 0; index < trades.length(); index++) {
            JSONObject trade = trades.optJSONObject(index);
            if (trade == null || !coin.equals(trade.optString("coin")) || !trade.has("time")) continue;
            String text = trade.optString("px");
            double value;
            try {
                value = Double.parseDouble(text);
            } catch (NumberFormatException error) {
                continue;
            }
            long time = trade.optLong("time");
            if (value > 0 && (price == null || time > latest)) {
                latest = time;
                price = text;
            }
        }
        return price;
    }
}
