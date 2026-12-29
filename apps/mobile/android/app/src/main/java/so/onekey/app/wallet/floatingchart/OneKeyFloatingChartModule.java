package so.onekey.app.wallet.floatingchart;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.BaseActivityEventListener;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.common.LifecycleState;
import com.facebook.react.module.annotations.ReactModule;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.List;
import java.util.Map;

import so.onekey.app.wallet.MainActivity;

@ReactModule(name = OneKeyFloatingChartModule.NAME)
public final class OneKeyFloatingChartModule extends ReactContextBaseJavaModule {
    static final String NAME = "OneKeyFloatingChart";
    private static final String STATE_EVENT = "OneKeyFloatingChartStateChange";
    private static final String RESTORE_EVENT = "OneKeyFloatingChartRestore";
    private static final int PERMISSION_REQUEST = 0x4643;
    /** Android 8 reports the permission a moment after its page was closed. */
    private static final long PERMISSION_SETTLE_MS = 300;

    private final Handler main = new Handler(Looper.getMainLooper());
    @Nullable private Promise pendingPermission;

    private final FloatingChartWindow.Listener windowListener = new FloatingChartWindow.Listener() {
        @Override
        public void onStateChange(@Nullable String coin) {
            WritableMap state = Arguments.createMap();
            state.putBoolean("isOpen", coin != null);
            if (coin != null) state.putString("coin", coin);
            emit(STATE_EVENT, state);
        }

        @Override
        public void onRestore(String coin) {
            bringAppToFront();
            WritableMap event = Arguments.createMap();
            event.putString("coin", coin);
            emit(RESTORE_EVENT, event);
        }
    };

    OneKeyFloatingChartModule(ReactApplicationContext context) {
        super(context);
        context.addActivityEventListener(new BaseActivityEventListener() {
            @Override
            public void onActivityResult(@NonNull Activity activity, int requestCode, int resultCode,
                                         @Nullable Intent data) {
                if (requestCode == PERMISSION_REQUEST) {
                    main.postDelayed(OneKeyFloatingChartModule.this::settlePermission, PERMISSION_SETTLE_MS);
                }
            }
        });
        context.addLifecycleEventListener(new LifecycleEventListener() {
            @Override
            public void onHostResume() {}

            @Override
            public void onHostPause() {}

            @Override
            public void onHostDestroy() {
                // Leaving the app keeps its task among the recent ones, and the
                // window open. Swiping the task away closes both.
                if (appTasks().isEmpty()) FloatingChartWindow.close(windowListener);
            }
        });
    }

    @NonNull
    @Override
    public String getName() {
        return NAME;
    }

    @Override
    public Map<String, Object> getConstants() {
        return Collections.singletonMap("isSupported", isSupported());
    }

    private boolean isSupported() {
        // Low-memory devices cannot grant the permission since Android 10.
        ActivityManager manager = getReactApplicationContext().getSystemService(ActivityManager.class);
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !manager.isLowRamDevice();
    }

    @Override
    public void invalidate() {
        // Nothing is left to answer the window.
        main.post(() -> FloatingChartWindow.close(windowListener));
        super.invalidate();
    }

    @ReactMethod
    public void hasPermission(Promise promise) {
        promise.resolve(FloatingChartWindow.isPermitted(getReactApplicationContext()));
    }

    /** Opens the system page that grants the permission, and answers once the user is back. */
    @ReactMethod
    public void requestPermission(Promise promise) {
        main.post(() -> {
            ReactApplicationContext context = getReactApplicationContext();
            if (FloatingChartWindow.isPermitted(context)) {
                promise.resolve(true);
                return;
            }
            settlePermission();
            Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.fromParts("package", context.getPackageName(), null));
            Activity activity = context.getCurrentActivity();
            if (activity == null) {
                promise.resolve(false);
                return;
            }
            try {
                activity.startActivityForResult(intent, PERMISSION_REQUEST);
                pendingPermission = promise;
            } catch (RuntimeException error) {
                promise.reject("FLOATING_CHART_PERMISSION_FAILED", "Could not open the permission page", error);
            }
        });
    }

    private void settlePermission() {
        Promise promise = pendingPermission;
        pendingPermission = null;
        if (promise != null) promise.resolve(FloatingChartWindow.isPermitted(getReactApplicationContext()));
    }

    @ReactMethod
    public void open(String json, Promise promise) {
        FloatingChartConfig config;
        try {
            config = FloatingChartConfig.parse(json);
        } catch (JSONException | RuntimeException error) {
            promise.reject("FLOATING_CHART_INVALID", "Invalid floating chart configuration", error);
            return;
        }
        main.post(() -> {
            try {
                FloatingChartWindow.open(getReactApplicationContext(), config, windowListener);
                promise.resolve(null);
            } catch (RuntimeException error) {
                promise.reject("FLOATING_CHART_FAILED", "The floating chart could not be opened", error);
            }
        });
    }

    @ReactMethod
    public void update(String json, Promise promise) {
        FloatingChartConfig.Appearance appearance;
        try {
            appearance = new FloatingChartConfig.Appearance(new JSONObject(json));
        } catch (JSONException | RuntimeException error) {
            promise.reject("FLOATING_CHART_INVALID", "Invalid floating chart appearance", error);
            return;
        }
        main.post(() -> {
            FloatingChartWindow.update(appearance);
            promise.resolve(null);
        });
    }

    @ReactMethod
    public void close(Promise promise) {
        main.post(() -> {
            FloatingChartWindow.close();
            promise.resolve(null);
        });
    }

    // NativeEventEmitter calls these; events are sent whether or not it has.

    @ReactMethod
    public void addListener(String eventName) {}

    @ReactMethod
    public void removeListeners(double count) {}

    private void emit(String event, WritableMap body) {
        ReactApplicationContext context = getReactApplicationContext();
        if (context.hasActiveReactInstance()) {
            context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit(event, body);
        }
    }

    private void bringAppToFront() {
        ReactApplicationContext context = getReactApplicationContext();
        if (context.getLifecycleState() == LifecycleState.RESUMED) return;
        for (ActivityManager.AppTask task : appTasks()) {
            if (isMainTask(task)) {
                task.moveToFront();
                return;
            }
        }
        Intent intent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (intent != null) context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private List<ActivityManager.AppTask> appTasks() {
        return getReactApplicationContext().getSystemService(ActivityManager.class).getAppTasks();
    }

    private static boolean isMainTask(ActivityManager.AppTask task) {
        try {
            ActivityManager.RecentTaskInfo info = task.getTaskInfo();
            return info.topActivity != null && MainActivity.class.getName().equals(info.topActivity.getClassName())
                || info.baseActivity != null && MainActivity.class.getName().equals(info.baseActivity.getClassName());
        } catch (RuntimeException ignored) {
            // The task was removed while it was looked at.
            return false;
        }
    }
}
