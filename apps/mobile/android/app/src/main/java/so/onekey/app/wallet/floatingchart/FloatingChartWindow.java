package so.onekey.app.wallet.floatingchart;

import android.annotation.SuppressLint;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.provider.Settings;
import android.view.Display;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowMetrics;
import android.widget.FrameLayout;
import android.widget.ImageView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import so.onekey.app.wallet.R;

/**
 * The one system overlay window the floating chart is shown in. It stays above
 * the app's own pages and above other apps until it is closed or the process
 * ends.
 *
 * <p>Main thread only.
 */
final class FloatingChartWindow {
    interface Listener {
        /** The coin the window shows, or null once it has closed. */
        void onStateChange(@Nullable String coin);

        /** The user asked to return to the app from the window. */
        void onRestore(String coin);
    }

    private static final String PREFERENCES = "onekey_floating_chart";
    private static final String KEY_X = "x";
    private static final String KEY_Y = "y";
    /** Around the card, for its shadow. */
    private static final int SHADOW_MARGIN = 8;
    private static final int EDGE_MARGIN = 8;
    /** Above a tab bar and a chart page's trade buttons. */
    private static final int DEFAULT_BOTTOM = 88;
    private static final int CORNER_RADIUS = 12;

    @Nullable private static FloatingChartWindow current;

    private final Context context;
    private final WindowManager windowManager;
    private final WindowManager.LayoutParams params;
    private final SharedPreferences preferences;
    private final float density;
    private final RootView root;
    private final FrameLayout card;
    private final FloatingChartView chart;
    private final ImageView openButton;
    private final ImageView closeButton;
    private final FloatingChartFeed feed;
    private final BroadcastReceiver screenReceiver;
    private final Listener listener;
    private FloatingChartConfig config;

    static boolean isPermitted(Context context) {
        return Settings.canDrawOverlays(context);
    }

    /** Throws when the window may not be shown. */
    static void open(Context context, FloatingChartConfig config, Listener listener) {
        if (current != null && current.listener == listener) {
            current.setConfig(config);
        } else {
            close();
            FloatingChartWindow window = new FloatingChartWindow(context, config, listener);
            try {
                window.attach();
            } catch (RuntimeException error) {
                window.feed.stop();
                throw error;
            }
            current = window;
        }
        listener.onStateChange(config.instrument.coin);
    }

    static void update(FloatingChartConfig.Appearance appearance) {
        if (current != null) current.setConfig(new FloatingChartConfig(current.config.instrument, appearance));
    }

    static void close() {
        FloatingChartWindow window = current;
        if (window == null) return;
        current = null;
        window.detach();
        window.listener.onStateChange(null);
    }

    static void close(Listener listener) {
        if (current != null && current.listener == listener) close();
    }

    private FloatingChartWindow(Context appContext, FloatingChartConfig config, Listener listener) {
        this.config = config;
        this.listener = listener;
        context = windowContext(appContext.getApplicationContext());
        windowManager = context.getSystemService(WindowManager.class);
        preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        density = context.getResources().getDisplayMetrics().density;
        chart = new FloatingChartView(context, config);
        card = new FrameLayout(context);
        openButton = button(R.drawable.floating_chart_open, () -> {
            // Before it closes: the system lets an app with a window on screen
            // come to the front.
            listener.onRestore(this.config.instrument.coin);
            close(listener);
        });
        closeButton = button(R.drawable.floating_chart_close, FloatingChartWindow::close);
        root = new RootView(context);
        build();
        applyAppearance();

        params = new WindowManager.LayoutParams(
            dp(FloatingChartView.WIDTH + 2 * SHADOW_MARGIN), dp(FloatingChartView.HEIGHT + 2 * SHADOW_MARGIN),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            // Touches and keys beside the window belong to what lies below it.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.LEFT;
        params.setTitle("OneKeyFloatingChart");
        params.windowAnimations = android.R.style.Animation_Toast;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) params.setFitInsetsTypes(0);

        feed = new FloatingChartFeed(quote -> root.post(() -> chart.setQuote(quote)));
        screenReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context from, Intent intent) {
                feed.setSuspended(Intent.ACTION_SCREEN_OFF.equals(intent.getAction()));
            }
        };
    }

    private static Context windowContext(Context appContext) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return appContext;
        Display display = appContext.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
        return appContext.createDisplayContext(display)
            .createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null);
    }

    private void attach() {
        Rect bounds = cardBounds();
        // The bottom right corner at first, as other exchanges place theirs.
        place(preferences.getInt(KEY_X, bounds.right - dp(EDGE_MARGIN)),
            preferences.getInt(KEY_Y, bounds.bottom - dp(DEFAULT_BOTTOM)));
        windowManager.addView(root, params);
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        try {
            ContextCompat.registerReceiver(context, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        } catch (RuntimeException error) {
            // Nothing would be left to close a window that stayed on screen.
            windowManager.removeView(root);
            throw error;
        }
        feed.start(config.instrument);
    }

    private void detach() {
        feed.stop();
        context.unregisterReceiver(screenReceiver);
        windowManager.removeView(root);
    }

    private void setConfig(FloatingChartConfig next) {
        boolean isSameInstrument = config.instrument.sameAs(next.instrument);
        config = next;
        chart.setConfig(next);
        applyAppearance();
        if (!isSameInstrument) feed.start(next.instrument);
    }

    // Views

    private void build() {
        card.setElevation(dp(6));
        card.setClipToOutline(true);
        card.addView(chart, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        card.addView(openButton, buttonLayout(110));
        card.addView(closeButton, buttonLayout(138));
        FrameLayout.LayoutParams layout = new FrameLayout.LayoutParams(
            dp(FloatingChartView.WIDTH), dp(FloatingChartView.HEIGHT));
        layout.setMargins(dp(SHADOW_MARGIN), dp(SHADOW_MARGIN), dp(SHADOW_MARGIN), dp(SHADOW_MARGIN));
        root.addView(card, layout);
    }

    private ImageView button(int icon, Runnable action) {
        ImageView button = new ImageView(context);
        button.setImageResource(icon);
        button.setPadding(dp(6), dp(6), dp(6), dp(6));
        button.setOnClickListener(view -> action.run());
        return button;
    }

    private FrameLayout.LayoutParams buttonLayout(int left) {
        FrameLayout.LayoutParams layout = new FrameLayout.LayoutParams(dp(28), dp(28));
        layout.gravity = Gravity.TOP | Gravity.LEFT;
        layout.leftMargin = dp(left);
        layout.topMargin = dp(5);
        return layout;
    }

    private void applyAppearance() {
        FloatingChartConfig.Appearance appearance = config.appearance;
        GradientDrawable background = new GradientDrawable();
        background.setColor(appearance.background);
        background.setCornerRadius(dp(CORNER_RADIUS));
        card.setBackground(background);
        GradientDrawable border = new GradientDrawable();
        border.setCornerRadius(dp(CORNER_RADIUS));
        border.setStroke(Math.max(dp(1) / 2, 1), appearance.border);
        card.setForeground(border);
        openButton.setColorFilter(appearance.textSubdued);
        openButton.setContentDescription(appearance.openLabel);
        closeButton.setColorFilter(appearance.textSubdued);
        closeButton.setContentDescription(appearance.closeLabel);
    }

    private int dp(float value) {
        return Math.round(value * density);
    }

    // Position

    /** Where the card's top left corner may be. */
    @SuppressWarnings("deprecation")
    private Rect cardBounds() {
        Rect screen;
        int top;
        int bottom;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowMetrics metrics = windowManager.getMaximumWindowMetrics();
            screen = metrics.getBounds();
            Insets insets = metrics.getWindowInsets().getInsetsIgnoringVisibility(
                WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            top = insets.top;
            bottom = insets.bottom;
        } else {
            Point size = new Point();
            windowManager.getDefaultDisplay().getRealSize(size);
            screen = new Rect(0, 0, size.x, size.y);
            top = dp(24);
            bottom = dp(48);
        }
        int right = screen.width() - dp(FloatingChartView.WIDTH);
        int lowest = screen.height() - bottom - dp(FloatingChartView.HEIGHT);
        return new Rect(0, top, Math.max(right, 0), Math.max(lowest, top));
    }

    /** Puts the card's top left corner at a point, or as near as the screen allows. */
    private void place(int x, int y) {
        Rect bounds = cardBounds();
        params.x = Math.max(bounds.left, Math.min(x, bounds.right)) - dp(SHADOW_MARGIN);
        params.y = Math.max(bounds.top, Math.min(y, bounds.bottom)) - dp(SHADOW_MARGIN);
    }

    private void move(int x, int y) {
        place(x, y);
        windowManager.updateViewLayout(root, params);
    }

    private int cardX() {
        return params.x + dp(SHADOW_MARGIN);
    }

    private int cardY() {
        return params.y + dp(SHADOW_MARGIN);
    }

    private final class RootView extends FrameLayout {
        private final int touchSlop;
        private float downX;
        private float downY;
        private int startX;
        private int startY;
        private boolean isDragging;

        RootView(Context context) {
            super(context);
            touchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
        }

        @Override
        public boolean onInterceptTouchEvent(MotionEvent event) {
            // A press on a button that turns into a drag moves the window.
            return track(event);
        }

        @SuppressLint("ClickableViewAccessibility")
        @Override
        public boolean onTouchEvent(MotionEvent event) {
            track(event);
            return true;
        }

        private boolean track(MotionEvent event) {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downX = event.getRawX();
                    downY = event.getRawY();
                    startX = cardX();
                    startY = cardY();
                    isDragging = false;
                    break;
                case MotionEvent.ACTION_MOVE:
                    float movedX = event.getRawX() - downX;
                    float movedY = event.getRawY() - downY;
                    if (!isDragging) isDragging = Math.hypot(movedX, movedY) > touchSlop;
                    if (isDragging) move(startX + Math.round(movedX), startY + Math.round(movedY));
                    break;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    if (isDragging) preferences.edit().putInt(KEY_X, cardX()).putInt(KEY_Y, cardY()).apply();
                    isDragging = false;
                    break;
                default:
                    break;
            }
            return isDragging;
        }

        @Override
        protected void onConfigurationChanged(@NonNull Configuration newConfig) {
            super.onConfigurationChanged(newConfig);
            // The screen turned, folded or was resized under the window.
            if (isAttachedToWindow()) move(cardX(), cardY());
        }
    }
}
