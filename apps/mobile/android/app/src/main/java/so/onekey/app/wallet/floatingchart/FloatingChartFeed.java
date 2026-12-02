package so.onekey.app.wallet.floatingchart;

import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * The live candles and 24h change of one instrument, straight from the exchange.
 * The app's JavaScript runtimes stop their timers in the background, so the
 * window cannot depend on them.
 *
 * <p>The fields are only touched on {@link #executor}.
 */
final class FloatingChartFeed {
    interface Listener {
        /** Called on the feed's own thread. */
        void onQuote(Quote quote);
    }

    static final class Quote {
        final List<FloatingChartCandle> candles;
        /**
         * The latest trade's price as the exchange sent it, for a market with
         * no trade in the candles' time. The app's price header shows it too.
         */
        @Nullable final String lastTradePrice;
        /** Null until it is known. */
        @Nullable final Double changePercent;
        /** The prices may have moved on since: nothing has arrived for a while. */
        final boolean isStale;

        Quote(List<FloatingChartCandle> candles, @Nullable String lastTradePrice, @Nullable Double changePercent,
              boolean isStale) {
            this.candles = candles;
            this.lastTradePrice = lastTradePrice;
            this.changePercent = changePercent;
            this.isStale = isStale;
        }
    }

    private static final String INFO_URL = "https://api.hyperliquid.xyz/info";
    private static final String SOCKET_URL = "wss://api.hyperliquid.xyz/ws";
    private static final MediaType JSON = MediaType.get("application/json");
    private static final long CHECK_INTERVAL_MS = 5_000;
    private static final long PING_INTERVAL_MS = 10_000;
    /** The socket answers every ping, so silence means it is gone. */
    private static final long SILENCE_LIMIT_MS = 20_000;
    private static final long RETRY_LIMIT_MS = 30_000;

    private final ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor(
        task -> new Thread(task, "floating-chart-feed"));
    private final OkHttpClient client = new OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build();
    private final Listener listener;

    @Nullable private FloatingChartConfig.Instrument instrument;
    @Nullable private FloatingChartSeries series;
    private double previousDayPrice;
    private double markPrice;
    @Nullable private String lastTradePrice;
    @Nullable private WebSocket socket;
    /** Callbacks of a socket or a history request that was replaced are ignored. */
    private int socketGeneration;
    private int historyGeneration;
    private long startedAt;
    private long lastMessageAt;
    private long lastPingAt;
    private long connectAt;
    private int connectAttempts;
    private int historyAttempts;
    private boolean isSuspended;

    FloatingChartFeed(Listener listener) {
        this.listener = listener;
        run(() -> executor.scheduleWithFixedDelay(
            this::check, CHECK_INTERVAL_MS, CHECK_INTERVAL_MS, TimeUnit.MILLISECONDS));
    }

    void start(FloatingChartConfig.Instrument next) {
        run(() -> {
            historyGeneration++;
            instrument = next;
            series = new FloatingChartSeries(next.interval, next.historyBoundary);
            previousDayPrice = 0;
            markPrice = 0;
            lastTradePrice = null;
            connectAttempts = 0;
            lastMessageAt = 0;
            startedAt = SystemClock.elapsedRealtime();
            if (isSuspended) closeSocket();
            else connect();
            publish();
        });
    }

    /** Nobody looks at the window while the screen is off. */
    void setSuspended(boolean suspended) {
        run(() -> {
            if (isSuspended == suspended) return;
            isSuspended = suspended;
            if (suspended) {
                historyGeneration++;
                closeSocket();
            } else {
                connectAttempts = 0;
                connect();
            }
            publish();
        });
    }

    void stop() {
        run(() -> {
            historyGeneration++;
            closeSocket();
            instrument = null;
            series = null;
            // Here rather than on the caller's main thread: closing a TLS
            // connection writes to the network.
            client.dispatcher().executorService().shutdown();
            client.connectionPool().evictAll();
        });
        // Runs what was queued before, the clean up above included.
        executor.shutdown();
    }

    private void run(Runnable task) {
        try {
            executor.execute(task);
        } catch (RejectedExecutionException ignored) {
            // Stopped: late callbacks have nothing left to update.
        }
    }

    private void publish() {
        if (series == null) return;
        Double change = previousDayPrice > 0 && markPrice > 0
            // Against the mark price, as in the header of the app's chart page.
            ? (markPrice - previousDayPrice) / previousDayPrice * 100 : null;
        listener.onQuote(new Quote(series.candles(), lastTradePrice, change, isStale()));
    }

    private boolean isStale() {
        return SystemClock.elapsedRealtime() - Math.max(lastMessageAt, startedAt) > SILENCE_LIMIT_MS;
    }

    private static long retryDelay(int attempts) {
        return Math.min(1000L << Math.min(attempts, 5), RETRY_LIMIT_MS);
    }

    // Live updates

    private void closeSocket() {
        socketGeneration++;
        if (socket != null) socket.cancel();
        socket = null;
    }

    private void connect() {
        if (instrument == null) return;
        closeSocket();
        connectAttempts++;
        connectAt = SystemClock.elapsedRealtime();
        lastPingAt = connectAt;
        int current = socketGeneration;
        FloatingChartConfig.Instrument target = instrument;
        socket = client.newWebSocket(new Request.Builder().url(SOCKET_URL).build(), new WebSocketListener() {
            @Override
            public void onOpen(@NonNull WebSocket opened, @NonNull Response response) {
                opened.send(subscription("candle", target.coin, target.interval.source));
                opened.send(subscription("activeAssetCtx", target.coin, null));
            }

            @Override
            public void onMessage(@NonNull WebSocket from, @NonNull String text) {
                run(() -> {
                    if (current != socketGeneration) return;
                    lastMessageAt = SystemClock.elapsedRealtime();
                    connectAttempts = 0;
                    handle(text);
                });
            }

            @Override
            public void onFailure(@NonNull WebSocket from, @NonNull Throwable error, @Nullable Response response) {
                onEnded();
            }

            @Override
            public void onClosed(@NonNull WebSocket from, int code, @NonNull String reason) {
                onEnded();
            }

            private void onEnded() {
                run(() -> {
                    // The check reconnects, at a pace that backs off.
                    if (current == socketGeneration) closeSocket();
                });
            }
        });
        // After every connection: the updates it missed are only in the history.
        historyGeneration++;
        historyAttempts = 0;
        fetchHistory(historyGeneration);
    }

    private static String subscription(String type, String coin, @Nullable String interval) {
        try {
            JSONObject subscription = new JSONObject().put("type", type).put("coin", coin);
            if (interval != null) subscription.put("interval", interval);
            return new JSONObject().put("method", "subscribe").put("subscription", subscription).toString();
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private void handle(String text) {
        if (instrument == null || series == null) return;
        try {
            JSONObject message = new JSONObject(text);
            String channel = message.optString("channel");
            if ("candle".equals(channel)) {
                JSONObject data = message.getJSONObject("data");
                if (!instrument.coin.equals(data.optString("s"))
                    || !instrument.interval.source.equals(data.optString("i"))) return;
                series.apply(FloatingChartCandle.parse(data));
                publish();
            } else if ("activeAssetCtx".equals(channel) || "activeSpotAssetCtx".equals(channel)) {
                JSONObject data = message.getJSONObject("data");
                if (!instrument.coin.equals(data.optString("coin"))) return;
                JSONObject context = data.getJSONObject("ctx");
                previousDayPrice = context.optDouble("prevDayPx", previousDayPrice);
                markPrice = context.optDouble("markPx", markPrice);
                publish();
            }
        } catch (JSONException ignored) {
            // One malformed message; the next one replaces it.
        }
    }

    private void check() {
        if (instrument == null || isSuspended) return;
        long now = SystemClock.elapsedRealtime();
        if (socket != null && now - lastPingAt >= PING_INTERVAL_MS) {
            lastPingAt = now;
            socket.send("{\"method\":\"ping\"}");
        }
        // A new connection gets as long as an old one may stay silent.
        boolean silent = now - Math.max(lastMessageAt, connectAt) > SILENCE_LIMIT_MS;
        if ((socket == null || silent) && now - connectAt >= retryDelay(connectAttempts)) connect();
        // Shows that the price stopped being live, with no update to do so.
        if (isStale()) publish();
    }

    // History

    private void fetchHistory(int current) {
        if (instrument == null || series == null || current != historyGeneration) return;
        long now = System.currentTimeMillis();
        long span = (long) series.sourceLimit() * instrument.interval.sourceSeconds * 1000;
        String body;
        try {
            body = new JSONObject().put("type", "candleSnapshot").put("req", new JSONObject()
                .put("coin", instrument.coin).put("interval", instrument.interval.source)
                .put("startTime", now - span).put("endTime", now)).toString();
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
        Request request = new Request.Builder().url(INFO_URL).post(RequestBody.create(body, JSON)).build();
        client.newCall(request).enqueue(new Callback() {
            @Override
            public void onFailure(@NonNull Call call, @NonNull IOException error) {
                run(() -> onHistory(current, null));
            }

            @Override
            public void onResponse(@NonNull Call call, @NonNull Response response) {
                List<FloatingChartCandle> candles = read(response);
                run(() -> onHistory(current, candles));
            }
        });
    }

    @Nullable
    private static List<FloatingChartCandle> read(Response response) {
        try (ResponseBody body = response.body()) {
            if (!response.isSuccessful() || body == null) return null;
            JSONArray items = new JSONArray(body.string());
            List<FloatingChartCandle> candles = new ArrayList<>();
            for (int index = 0; index < items.length(); index++) {
                candles.add(FloatingChartCandle.parse(items.getJSONObject(index)));
            }
            return candles;
        } catch (IOException | JSONException error) {
            return null;
        }
    }

    private void onHistory(int current, @Nullable List<FloatingChartCandle> candles) {
        if (series == null || current != historyGeneration) return;
        if (candles == null) {
            historyAttempts++;
            try {
                executor.schedule(() -> fetchHistory(current), retryDelay(historyAttempts), TimeUnit.MILLISECONDS);
            } catch (RejectedExecutionException ignored) {
                // Stopped.
            }
            return;
        }
        historyAttempts = 0;
        series.merge(candles);
        publish();
        if (series.candles().isEmpty()) fetchLatestTrade(current);
    }

    private void fetchLatestTrade(int current) {
        if (instrument == null) return;
        String coin = instrument.coin;
        String body;
        try {
            body = new JSONObject().put("type", "recentTrades").put("coin", coin).toString();
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
        Request request = new Request.Builder().url(INFO_URL).post(RequestBody.create(body, JSON)).build();
        client.newCall(request).enqueue(new Callback() {
            @Override
            public void onFailure(@NonNull Call call, @NonNull IOException error) {
                // Without it, the next trade arrives as a candle.
            }

            @Override
            public void onResponse(@NonNull Call call, @NonNull Response response) {
                String price = readLatestTradePrice(response, coin);
                if (price != null) run(() -> onLatestTrade(current, price));
            }
        });
    }

    @Nullable
    private static String readLatestTradePrice(Response response, String coin) {
        try (ResponseBody body = response.body()) {
            if (!response.isSuccessful() || body == null) return null;
            return FloatingChartTrades.latestPrice(new JSONArray(body.string()), coin);
        } catch (IOException | JSONException error) {
            return null;
        }
    }

    private void onLatestTrade(int current, String price) {
        if (series == null || current != historyGeneration) return;
        lastTradePrice = price;
        publish();
    }
}
