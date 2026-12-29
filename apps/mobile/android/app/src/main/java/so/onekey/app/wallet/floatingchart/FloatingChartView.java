package so.onekey.app.wallet.floatingchart;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.View;

import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import java.time.ZoneId;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import so.onekey.app.wallet.R;

/** Draws the floating chart in a window of {@link #WIDTH} by {@link #HEIGHT} dp. */
final class FloatingChartView extends View {
    static final int WIDTH = 170;
    static final int HEIGHT = 260;

    private static final float PADDING = 12;
    private static final float LOGO_TOP = 12;
    private static final float LOGO_SIZE = 14;
    private static final float BRAND_BASELINE = 23.5f;
    private static final float TITLE_BASELINE = 46;
    private static final float BADGE_TOP = 34.5f;
    private static final float BADGE_HEIGHT = 15;
    private static final float PRICE_BASELINE = 71;
    private static final float CHANGE_BASELINE = 89;
    private static final float CHART_TOP = 102;
    private static final float CHART_BOTTOM = 238;
    private static final float TIME_BASELINE = 251;
    /** Room for the labels of the highest and the lowest price. */
    private static final float EXTREMUM_PADDING = 13;
    private static final float CANDLE_STEP = 4;
    private static final float CANDLE_BODY = 3;
    /** Between the last candle and the edge, as on the app's chart. */
    private static final float RIGHT_PADDING = 20;
    private static final float TIME_LABEL_GAP = 48;

    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint text = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final RectF rect = new RectF();
    private final Path line = new Path();
    private final DashPathEffect dash = new DashPathEffect(new float[] { 3, 3 }, 0);
    private final Map<String, Typeface> typefaces = new HashMap<>();
    @Nullable private final Drawable logo;
    @Nullable private FloatingChartFormat format;
    @Nullable private Locale formatLocale;

    private FloatingChartConfig config;
    private List<FloatingChartCandle> candles = Collections.emptyList();
    @Nullable private String lastTradePrice;
    @Nullable private Double changePercent;
    private boolean isStale;

    FloatingChartView(Context context, FloatingChartConfig config) {
        super(context);
        this.config = config;
        logo = ContextCompat.getDrawable(context, R.drawable.market_widget_logo);
        if (logo != null) logo.setBounds(0, 0, 24, 24);
        stroke.setStyle(Paint.Style.STROKE);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void setConfig(FloatingChartConfig next) {
        if (!config.instrument.sameAs(next.instrument)) {
            candles = Collections.emptyList();
            lastTradePrice = null;
            changePercent = null;
            isStale = false;
        }
        config = next;
        invalidate();
    }

    void setQuote(FloatingChartFeed.Quote quote) {
        candles = quote.candles;
        lastTradePrice = quote.lastTradePrice;
        changePercent = quote.changePercent;
        isStale = quote.isStale;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        canvas.scale((float) getWidth() / WIDTH, (float) getHeight() / HEIGHT);
        canvas.drawColor(config.appearance.background);
        drawBrand(canvas);
        drawTitle(canvas);
        drawQuote(canvas);
        fill.setColor(config.appearance.border);
        canvas.drawRect(0, CHART_BOTTOM, WIDTH, CHART_BOTTOM + 0.5f, fill);
        int capacity = (int) ((WIDTH - RIGHT_PADDING - 2) / CANDLE_STEP);
        List<FloatingChartCandle> visible = candles.subList(Math.max(candles.size() - capacity, 0), candles.size());
        drawTimes(canvas, visible);
        drawCandles(canvas, visible);
    }

    private static float x(int index, int count) {
        return WIDTH - RIGHT_PADDING - (count - 1 - index) * CANDLE_STEP - CANDLE_BODY / 2;
    }

    // Header

    private void drawBrand(Canvas canvas) {
        if (logo != null) {
            canvas.save();
            canvas.translate(PADDING, LOGO_TOP);
            canvas.scale(LOGO_SIZE / 24, LOGO_SIZE / 24);
            logo.draw(canvas);
            canvas.restore();
        }
        useFont(config.appearance.semiboldFont, 12, config.appearance.text);
        canvas.drawText("OneKey", PADDING + LOGO_SIZE + 5, BRAND_BASELINE, text);
    }

    private void drawTitle(Canvas canvas) {
        FloatingChartConfig.Appearance appearance = config.appearance;
        String badge = config.instrument.badge;
        String interval = "· " + config.instrument.interval.label;
        useFont(appearance.regularFont, 10, appearance.textSubdued);
        float badgeWidth = text.measureText(badge) + 8;
        useFont(appearance.mediumFont, 12, appearance.text);
        float space = WIDTH - 2 * PADDING - badgeWidth - text.measureText(interval) - 8;

        float x = PADDING;
        x += drawFitted(canvas, config.instrument.title, appearance.semiboldFont, 13, 9, space, appearance.text, x,
            TITLE_BASELINE) + 4;
        fill.setColor(appearance.badgeBackground);
        rect.set(x, BADGE_TOP, x + badgeWidth, BADGE_TOP + BADGE_HEIGHT);
        canvas.drawRoundRect(rect, 3, 3, fill);
        useFont(appearance.regularFont, 10, appearance.textSubdued);
        canvas.drawText(badge, x + 4, BADGE_TOP + 11, text);
        useFont(appearance.mediumFont, 12, appearance.text);
        canvas.drawText(interval, x + badgeWidth + 4, TITLE_BASELINE, text);
    }

    private void drawQuote(Canvas canvas) {
        FloatingChartConfig.Appearance appearance = config.appearance;
        FloatingChartFormat format = format();
        String last = candles.isEmpty() ? lastTradePrice : candles.get(candles.size() - 1).closeText;
        String price = last == null ? "--" : format.price(last);
        drawFitted(canvas, price, appearance.semiboldFont, 22, 12, WIDTH - 2 * PADDING,
            isStale ? appearance.textSubdued : appearance.text, PADDING, PRICE_BASELINE);

        float x = PADDING;
        String label = appearance.priceLabel;
        if (changePercent != null) {
            int color = changePercent < 0 ? appearance.negative : appearance.positive;
            useFont(appearance.mediumFont, 11, isStale ? appearance.textSubdued : color);
            String change = format.percent(changePercent) + " ";
            canvas.drawText(change, x, CHANGE_BASELINE, text);
            x += text.measureText(change);
            label = "· " + label;
        }
        drawFitted(canvas, label, appearance.regularFont, 11, 8, WIDTH - PADDING - x, appearance.textSubdued, x,
            CHANGE_BASELINE);
    }

    // Chart

    private void drawCandles(Canvas canvas, List<FloatingChartCandle> visible) {
        if (visible.isEmpty()) return;
        FloatingChartConfig.Appearance appearance = config.appearance;
        int count = visible.size();
        int highIndex = 0;
        int lowIndex = 0;
        int decimals = 0;
        for (int index = 0; index < count; index++) {
            FloatingChartCandle candle = visible.get(index);
            if (candle.high > visible.get(highIndex).high) highIndex = index;
            if (candle.low < visible.get(lowIndex).low) lowIndex = index;
            decimals = Math.max(decimals, FloatingChartFormat.decimals(candle.closeText));
        }
        double high = visible.get(highIndex).high;
        double low = visible.get(lowIndex).low;
        float top = CHART_TOP + EXTREMUM_PADDING;
        float bottom = CHART_BOTTOM - EXTREMUM_PADDING;
        // A market that has not moved is drawn in the middle.
        double range = high > low ? high - low : Math.max(Math.abs(high), 1) * 0.001;
        double middle = (high + low) / 2;

        // As one picture, so overlapping bodies and wicks do not show through.
        int layer = isStale ? canvas.saveLayerAlpha(0, 0, WIDTH, HEIGHT, 128) : canvas.save();
        FloatingChartCandle last = visible.get(count - 1);
        float lineY = y(last.close, middle, range, top, bottom);
        stroke.setColor(last.close < last.open ? appearance.priceLineDown : appearance.priceLineUp);
        stroke.setStrokeWidth(0.75f);
        stroke.setPathEffect(dash);
        line.reset();
        line.moveTo(0, lineY);
        line.lineTo(WIDTH, lineY);
        canvas.drawPath(line, stroke);
        stroke.setPathEffect(null);

        for (int index = 0; index < count; index++) {
            FloatingChartCandle candle = visible.get(index);
            boolean isDown = candle.close < candle.open;
            float center = x(index, count);
            float wickTop = y(candle.high, middle, range, top, bottom);
            float wickBottom = y(candle.low, middle, range, top, bottom);
            fill.setColor(isDown ? appearance.wickDown : appearance.wickUp);
            canvas.drawRect(center - 0.4f, wickTop, center + 0.4f, Math.max(wickBottom, wickTop + 0.8f), fill);
            float bodyTop = y(Math.max(candle.open, candle.close), middle, range, top, bottom);
            float bodyBottom = y(Math.min(candle.open, candle.close), middle, range, top, bottom);
            fill.setColor(isDown ? appearance.candleDown : appearance.candleUp);
            canvas.drawRect(center - CANDLE_BODY / 2, bodyTop, center + CANDLE_BODY / 2,
                Math.max(bodyBottom, bodyTop + 0.8f), fill);
        }

        FloatingChartFormat format = format();
        drawExtremum(canvas, format.level(high, decimals), x(highIndex, count),
            y(high, middle, range, top, bottom) - 2);
        if (high > low) {
            drawExtremum(canvas, format.level(low, decimals), x(lowIndex, count),
                y(low, middle, range, top, bottom) + 2);
        }
        canvas.restoreToCount(layer);
    }

    private static float y(double price, double middle, double range, float top, float bottom) {
        return (top + bottom) / 2 - (float) ((price - middle) / range) * (bottom - top);
    }

    /** A short line to the candle and the price beside it, on the side with room. */
    private void drawExtremum(Canvas canvas, String label, float x, float y) {
        FloatingChartConfig.Appearance appearance = config.appearance;
        useFont(appearance.regularFont, 10, appearance.text);
        float labelWidth = text.measureText(label);
        boolean isRight = x < WIDTH / 2f;
        float end = x + (isRight ? 8 : -8);
        stroke.setColor(appearance.text);
        stroke.setStrokeWidth(0.75f);
        canvas.drawLine(x, y, end, y, stroke);
        float labelX = isRight ? end + 3 : end - 3 - labelWidth;
        canvas.drawText(label, Math.max(2, Math.min(labelX, WIDTH - labelWidth - 2)), y + 3.5f, text);
    }

    private void drawTimes(Canvas canvas, List<FloatingChartCandle> visible) {
        FloatingChartConfig.Appearance appearance = config.appearance;
        List<FloatingChartFormat.Tick> ticks = FloatingChartFormat.ticks(visible, config.instrument.interval.seconds(),
            (int) Math.ceil(TIME_LABEL_GAP / CANDLE_STEP), ZoneId.systemDefault());
        useFont(appearance.regularFont, 10, appearance.textSubdued);
        float free = 2;
        for (FloatingChartFormat.Tick tick : ticks) {
            float labelWidth = text.measureText(tick.label);
            float left = x(tick.index, visible.size()) - labelWidth / 2;
            if (left < free || left + labelWidth > WIDTH - 2) continue;
            canvas.drawText(tick.label, left, TIME_BASELINE, text);
            free = left + labelWidth + 8;
        }
    }

    // Text

    private FloatingChartFormat format() {
        if (format == null || !config.appearance.locale.equals(formatLocale)) {
            formatLocale = config.appearance.locale;
            format = new FloatingChartFormat(formatLocale);
        }
        return format;
    }

    private void useFont(String name, float size, int color) {
        text.setTypeface(typeface(name));
        text.setTextSize(size);
        text.setColor(color);
    }

    private Typeface typeface(String name) {
        Typeface known = typefaces.get(name);
        if (known != null) return known;
        Typeface typeface;
        try {
            typeface = Typeface.createFromAsset(getContext().getAssets(), "fonts/" + name + ".ttf");
        } catch (RuntimeException ignored) {
            // The brand font is not part of every build.
            typeface = Typeface.create(name.endsWith("Regular") ? "sans-serif" : "sans-serif-medium", Typeface.NORMAL);
        }
        typefaces.put(name, typeface);
        return typeface;
    }

    /** Shrinks the text to the width, and cuts it short only past {@code minimum}. Returns the drawn width. */
    private float drawFitted(Canvas canvas, String value, String font, float size, float minimum, float available,
                             int color, float x, float baseline) {
        useFont(font, size, color);
        float natural = text.measureText(value);
        String shown = value;
        if (natural > available && natural > 0) {
            text.setTextSize(Math.max(minimum, (float) Math.floor(size * available / natural * 2) / 2));
            shown = TextUtils.ellipsize(value, text, available, TextUtils.TruncateAt.END).toString();
        }
        canvas.drawText(shown, x, baseline, text);
        return text.measureText(shown);
    }
}
