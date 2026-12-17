package so.onekey.app.wallet.marketwidget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.graphics.Bitmap;
import android.widget.RemoteViews;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Currency;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.LinkedHashMap;
import java.util.Map;

import so.onekey.app.wallet.MainLauncherActivity;
import so.onekey.app.wallet.R;

public class MarketWidgetProvider extends AppWidgetProvider {
    static final String REFRESH = "so.onekey.app.wallet.marketwidget.REFRESH";
    private static final long STALE_AFTER_MS = 60 * 60 * 1000L;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        MarketWidgetLog.event("provider.update", "count", ids.length, "kind", this instanceof MarketSingleWidgetProvider ? "single" : "list");
        for (int id : ids) render(context, id);
        int listWidgetCount = manager.getAppWidgetIds(new ComponentName(context, MarketWatchlistWidgetProvider.class)).length;
        if (ownsPeriodicRefresh(this instanceof MarketWatchlistWidgetProvider, listWidgetCount)) {
            MarketWidgetRefreshService.schedule(context);
        }
    }

    static boolean ownsPeriodicRefresh(boolean listProvider, int listWidgetCount) {
        // Both providers have periodic broadcasts, but only one should fetch their shared assets.
        return listProvider || listWidgetCount == 0;
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        MarketWidgetLog.event("provider.resized", "widgetId", id);
        render(context, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        MarketWidgetLog.initialize(context);
        super.onReceive(context, intent);
        if (REFRESH.equals(intent.getAction())) {
            MarketWidgetLog.event("provider.refresh_broadcast");
            renderAll(context);
            MarketWidgetRefreshService.scheduleManual(context);
        }
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        for (int id : ids) {
            MarketWidgetLog.event("provider.deleted", "widgetId", id);
            MarketWidgetStore.deleteWidget(context, id);
        }
        MarketWidgetRefreshService.cancelIfUnused(context);
    }

    @Override
    public void onDisabled(Context context) {
        MarketWidgetLog.event("provider.disabled", "kind", this instanceof MarketSingleWidgetProvider ? "single" : "list");
        MarketWidgetRefreshService.cancelIfUnused(context);
        // The remaining single widgets take over without waiting for their next periodic broadcast.
        if (this instanceof MarketWatchlistWidgetProvider) MarketWidgetRefreshService.schedule(context);
    }

    @Override
    public void onRestored(Context context, int[] oldIds, int[] newIds) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int index = 0; index < oldIds.length; index++) {
            MarketWidgetLog.event("provider.restored", "oldWidgetId", oldIds[index], "widgetId", newIds[index]);
            MarketWidgetStore.restoreWidget(context, oldIds[index], newIds[index]);
            Bundle options = new Bundle();
            options.putBoolean(AppWidgetManager.OPTION_APPWIDGET_RESTORE_COMPLETED, true);
            manager.updateAppWidgetOptions(newIds[index], options);
        }
        for (int id : newIds) render(context, id);
        MarketWidgetRefreshService.configurationChanged(context);
    }

    static int[] allIds(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] single = manager.getAppWidgetIds(new ComponentName(context, MarketSingleWidgetProvider.class));
        int[] list = manager.getAppWidgetIds(new ComponentName(context, MarketWatchlistWidgetProvider.class));
        int[] result = Arrays.copyOf(single, single.length + list.length);
        System.arraycopy(list, 0, result, single.length, list.length);
        return result;
    }

    static boolean isSingle(Context context, int id) {
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        return info != null && info.provider.equals(new ComponentName(context, MarketSingleWidgetProvider.class));
    }

    static boolean owns(Context context, int id) {
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        return info != null && (info.provider.equals(new ComponentName(context, MarketSingleWidgetProvider.class))
            || info.provider.equals(new ComponentName(context, MarketWatchlistWidgetProvider.class)));
    }

    static void renderAll(Context context) {
        for (int id : allIds(context)) render(context, id);
    }

    static void render(Context context, int id) {
        // Publish under the same lock as privacy/configuration writes so an old render cannot win a race.
        synchronized (MarketWidgetStore.class) {
            renderLocked(context, id);
        }
    }

    static Intent configureIntent(Context context, int id) {
        return new Intent(context, MarketWidgetConfigureActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .setData(Uri.parse("onekey-widget-configure://widget/" + id))
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
            .putExtra(MarketWidgetConfigureActivity.EXTRA_EDIT_EXISTING, true);
    }

    private static void renderLocked(Context context, int id) {
        if (!owns(context, id)) {
            MarketWidgetLog.event("render.skipped", "widgetId", id, "reason", "widget_missing");
            return;
        }
        Context textContext = MarketWidgetStore.localized(context);
        boolean single = isSingle(context, id);
        MarketWidgetData.Configuration configuration = MarketWidgetStore.configuration(context);
        List<MarketWidgetData.Asset> assets = MarketWidgetStore.assets(context, id, single);
        RemoteViews views = new RemoteViews(context.getPackageName(),
            single ? R.layout.market_widget_single : R.layout.market_widget_watchlist);
        // The launcher can reapply updates to the existing view when the layout is unchanged.
        views.setImageViewResource(R.id.market_widget_brand, configuration.privacyMasked
            ? R.mipmap.ic_launcher_travel : R.drawable.market_widget_logo);
        views.setContentDescription(R.id.market_widget_brand, configuration.privacyMasked ? null : "OneKey");
        boolean hot = MarketWidgetStore.HOT.equals(MarketWidgetStore.source(context, id));
        // The single card has no title: its header carries only the brand and edit, like the list.
        if (!single) views.setTextViewText(R.id.market_widget_title, textContext.getString(
            MarketWidgetStore.hasManualSelection(context, id) ? R.string.market_widget_watchlist_title
                : hot ? R.string.market_widget_source_hot : R.string.market_widget_source_watchlist));
        views.setContentDescription(R.id.market_widget_configure, textContext.getString(R.string.market_widget_configure));
        Intent configure = configureIntent(context, id);
        PendingIntent configureIntent = PendingIntent.getActivity(context, id, configure,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.market_widget_configure, configureIntent);
        views.setViewVisibility(R.id.market_widget_refresh, configuration.privacyMasked ? View.GONE : View.VISIBLE);
        views.setContentDescription(R.id.market_widget_refresh, textContext.getString(R.string.market_widget_refresh));
        Intent refresh = new Intent(context, single ? MarketSingleWidgetProvider.class : MarketWatchlistWidgetProvider.class)
            .setAction(REFRESH)
            .setData(Uri.parse("onekey-widget-refresh://widget/" + id));
        PendingIntent refreshIntent = PendingIntent.getBroadcast(context, id, refresh,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.market_widget_refresh, refreshIntent);
        int emptyText = !configuration.valid ? R.string.market_widget_configuration_error
            : configuration.privacyMasked ? R.string.market_widget_private
            : hot ? R.string.market_widget_hot_unavailable : R.string.market_widget_watchlist_empty;
        views.setTextViewText(R.id.market_widget_empty, textContext.getString(emptyText));
        views.setOnClickPendingIntent(R.id.market_widget_empty, configureIntent);
        views.setViewVisibility(R.id.market_widget_empty, assets.isEmpty() ? View.VISIBLE : View.GONE);

        int[] rows = {R.id.market_widget_row_1, R.id.market_widget_row_2, R.id.market_widget_row_3};
        int[] symbols = {R.id.market_widget_symbol_1, R.id.market_widget_symbol_2, R.id.market_widget_symbol_3};
        int[] prices = {R.id.market_widget_price_1, R.id.market_widget_price_2, R.id.market_widget_price_3};
        int[] changes = {R.id.market_widget_change_1, R.id.market_widget_change_2, R.id.market_widget_change_3};
        int[] identities = {R.id.market_widget_identity_1, R.id.market_widget_identity_2, R.id.market_widget_identity_3};
        int[] icons = {R.id.market_widget_icon_1, R.id.market_widget_icon_2, R.id.market_widget_icon_3};
        int[] charts = {R.id.market_widget_chart_1, R.id.market_widget_chart_2, R.id.market_widget_chart_3};
        Locale locale = Locale.forLanguageTag(configuration.locale);
        String status = "";
        long lastRefreshAt = 0;
        for (int index = 0; index < (single ? 1 : 3); index++) {
            views.setViewVisibility(rows[index], index < assets.size() ? View.VISIBLE : View.GONE);
            if (!single && index > 0) views.setViewVisibility(index == 1
                ? R.id.market_widget_separator_2 : R.id.market_widget_separator_3,
                index < assets.size() ? View.VISIBLE : View.GONE);
            if (index >= assets.size()) continue;
            MarketWidgetData.Asset asset = assets.get(index);
            MarketWidgetData.Quote quote = MarketWidgetStore.quote(context, asset);
            String symbol = quote != null && !quote.symbol.isEmpty() ? quote.symbol : asset.label();
            String name = quote != null && !quote.name.isEmpty() ? quote.name : asset.name;
            boolean closed = quote != null && Boolean.TRUE.equals(quote.marketClosed);
            views.setTextViewText(symbols[index], symbol);
            if (!single) views.setTextViewText(identities[index], closed
                ? textContext.getString(R.string.market_widget_market_closed) : name);
            else {
                views.setTextViewText(R.id.market_widget_closed, textContext.getString(R.string.market_widget_market_closed));
                views.setViewVisibility(R.id.market_widget_closed, closed ? View.VISIBLE : View.GONE);
            }
            views.setTextViewText(prices[index], quote == null ? "—" : price(quote.price, locale));
            Bitmap icon = MarketWidgetImages.cached(context, asset);
            if (icon == null) views.setImageViewResource(icons[index], R.drawable.market_widget_token_placeholder);
            else views.setImageViewBitmap(icons[index], icon);
            views.setContentDescription(icons[index], symbol);
            String change = "—";
            int color = textContext.getColor(R.color.market_widget_secondary);
            if (quote != null && quote.change != null) {
                NumberFormat format = NumberFormat.getNumberInstance(locale);
                format.setMinimumFractionDigits(2);
                format.setMaximumFractionDigits(2);
                change = (quote.change.signum() > 0 ? "+" : "") + format.format(quote.change) + "%";
                if (quote.change.signum() != 0) {
                    boolean green = (quote.change.signum() > 0) == configuration.greenUp;
                    color = textContext.getColor(green ? R.color.market_widget_green : R.color.market_widget_red);
                }
            }
            views.setTextViewText(changes[index], change);
            views.setTextColor(changes[index], color);
            if (!single) {
                MarketWidgetData.History history = MarketWidgetStore.history(context, asset);
                if (history != null && System.currentTimeMillis() - history.fetchedAt > STALE_AFTER_MS) history = null;
                if (history != null && !"stock".equals(asset.kind)) history = history.withLivePrice(quote);
                views.setImageViewBitmap(charts[index], MarketWidgetImages.chart(history, color,
                    context.getResources().getDisplayMetrics().density));
                views.setContentDescription(charts[index], textContext.getString("stock".equals(asset.kind)
                    ? R.string.market_widget_stock_chart : history == null
                        ? R.string.market_widget_chart_unavailable : R.string.market_widget_chart));
            }
            if (quote == null) {
                status = textContext.getString(R.string.market_widget_unavailable);
            } else {
                lastRefreshAt = Math.max(lastRefreshAt, quote.fetchedAt);
                boolean stale = MarketWidgetStore.failed(context, asset)
                    || System.currentTimeMillis() - quote.fetchedAt > STALE_AFTER_MS;
                String date = cachedTimeFormat(locale, android.text.format.DateFormat.is24HourFormat(context))
                    .format(new Date("stock".equals(asset.kind) && quote.priceUpdatedAt > 0
                        ? quote.priceUpdatedAt : quote.fetchedAt));
                if (stale) status = textContext.getString(R.string.market_widget_cached_at, date);
                views.setContentDescription(rows[index], textContext.getString(stale
                    ? R.string.market_widget_quote_cached_at : R.string.market_widget_quote_updated_at,
                    symbol, price(quote.price, locale, false), change, date));
                if ("stock".equals(asset.kind)) {
                    views.setContentDescription(rows[index], symbol + ", " + price(quote.price, locale) + ", " + change
                        + (closed ? ", " + textContext.getString(R.string.market_widget_market_closed) : "") + ", " + date);
                }
            }
            Intent open = new Intent(Intent.ACTION_VIEW, asset.deepLink(), context, MainLauncherActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            views.setOnClickPendingIntent(rows[index], PendingIntent.getActivity(context, id * 3 + index, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        // Both cards report when they last refreshed; a closed stock's trade time can be hours old.
        boolean showUpdated = !configuration.privacyMasked && lastRefreshAt > 0;
        views.setTextViewText(R.id.market_widget_updated, showUpdated
            ? refreshTimeFormat(context, locale, single, lastRefreshAt).format(new Date(lastRefreshAt)) : "");
        // On the single card the time also fills the header, so it stays in the layout when hidden.
        views.setViewVisibility(R.id.market_widget_updated, showUpdated ? View.VISIBLE
            : single ? View.INVISIBLE : View.GONE);
        views.setTextViewText(R.id.market_widget_status, status);
        views.setViewVisibility(R.id.market_widget_status, status.isEmpty() ? View.GONE : View.VISIBLE);
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        manager.updateAppWidget(id, single
            ? singleSizedViews(context, views, manager.getAppWidgetOptions(id)) : views);
        MarketWidgetLog.event("render.submitted", "widgetId", id, "kind", single ? "single" : "list",
            "slotCount", assets.size(), "hasStatus", !status.isEmpty(), "privacyMasked", configuration.privacyMasked);
    }

    static SimpleDateFormat refreshTimeFormat(Context context, Locale locale, boolean compact, long at) {
        // Compact month/day and time that follow the locale and the device 12/24-hour setting.
        // The narrow single card shows only the time for today's refreshes and only the date
        // for older ones, so the header fits.
        boolean hour24 = android.text.format.DateFormat.is24HourFormat(context);
        String skeleton = compact
            ? (android.text.format.DateUtils.isToday(at) ? (hour24 ? "Hm" : "hm") : "Md")
            : hour24 ? "MdHm" : "Mdhm";
        return new SimpleDateFormat(android.text.format.DateFormat.getBestDateTimePattern(locale, skeleton), locale);
    }

    // Full date and time for the cached-quote notice, in the locale's order with the device's
    // 12/24-hour setting, like the header time.
    static SimpleDateFormat cachedTimeFormat(Locale locale, boolean hour24) {
        String skeleton = hour24 ? "yMdHm" : "yMdhm";
        return new SimpleDateFormat(android.text.format.DateFormat.getBestDateTimePattern(locale, skeleton), locale);
    }

    static float singleCardHeight(float width, float height) {
        return Math.min(height, width * 8f / 7f);
    }

    /**
     * The symbol's maximum width on a single card of the given width: what is left after the
     * padding and room for the daily change, which grows with the font scale (edit sits in the header).
     * The floor grows with the font scale so the ticker keeps at least one character and the
     * ellipsis; the change then shrinks its text into the rest.
     */
    static float singleSymbolMaxWidth(float cardWidthDp, float fontScale) {
        float scale = Math.max(1f, fontScale);
        // Card padding, then the change's 4dp margin and its minimum text room.
        float content = cardWidthDp - 32f - 4f;
        return Math.max(Math.max(28f, 16f * scale), Math.min(68f, content - 40f * scale));
    }

    private static void applySingleWidth(Context context, RemoteViews views, float cardWidthDp) {
        float density = context.getResources().getDisplayMetrics().density;
        float fontScale = context.getResources().getConfiguration().fontScale;
        views.setInt(R.id.market_widget_symbol_1, "setMaxWidth",
            Math.round(singleSymbolMaxWidth(cardWidthDp, fontScale) * density));
    }

    private static RemoteViews singleSizedViews(Context context, RemoteViews views, Bundle options) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            applySingleWidth(context, views, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 140));
            return views;
        }
        List<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
        if (sizes == null || sizes.isEmpty()) {
            // Older launchers only expose the portrait and landscape bounds.
            sizes = Arrays.asList(
                new SizeF(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 140),
                    options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 160)),
                new SizeF(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 140),
                    options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 160)));
        }
        Map<SizeF, RemoteViews> layouts = new LinkedHashMap<>();
        for (SizeF size : sizes) {
            if (size.getWidth() <= 0 || size.getHeight() <= 0) continue;
            RemoteViews sized = new RemoteViews(views);
            // Launcher rows can be much taller than columns; keep the card's reference proportions.
            sized.setViewLayoutHeight(R.id.market_widget_root,
                singleCardHeight(size.getWidth(), size.getHeight()),
                TypedValue.COMPLEX_UNIT_DIP);
            applySingleWidth(context, sized, size.getWidth());
            layouts.put(size, sized);
            if (layouts.size() == 16) break;
        }
        if (layouts.isEmpty()) applySingleWidth(context, views, 140);
        return layouts.isEmpty() ? views : new RemoteViews(layouts);
    }

    static String price(BigDecimal value, Locale locale) {
        return price(value, locale, true);
    }

    static String price(BigDecimal value, Locale locale, boolean includeCurrency) {
        boolean belowMinimum = value.signum() > 0 && value.compareTo(new BigDecimal("0.000000000001")) < 0;
        BigDecimal displayed = belowMinimum ? new BigDecimal("0.000000000001") : value;
        NumberFormat format = includeCurrency
            ? NumberFormat.getCurrencyInstance(locale) : NumberFormat.getNumberInstance(locale);
        if (includeCurrency) format.setCurrency(Currency.getInstance("USD"));
        // Mirrors the App's `formatPrice`: two fixed decimals from 1 up; below 1, the leading
        // zero decimals plus four significant digits, rounded half up, trailing zeros dropped.
        boolean wholeOrZero = displayed.compareTo(BigDecimal.ONE) >= 0 || displayed.signum() == 0;
        format.setRoundingMode(RoundingMode.HALF_UP);
        format.setMinimumFractionDigits(wholeOrZero ? 2 : 0);
        int decimals = wholeOrZero ? 2
            : Math.min(12, Math.max(2, displayed.scale() - displayed.precision() + 4));
        format.setMaximumFractionDigits(decimals);
        return (belowMinimum ? "<" : "") + format.format(displayed);
    }
}
