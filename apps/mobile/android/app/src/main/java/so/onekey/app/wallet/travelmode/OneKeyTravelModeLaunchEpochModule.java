package so.onekey.app.wallet.travelmode;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.module.annotations.ReactModule;

import java.util.Arrays;
import java.util.List;

@ReactModule(name = OneKeyTravelModeLaunchEpochModule.NAME)
public final class OneKeyTravelModeLaunchEpochModule extends ReactContextBaseJavaModule {
    public static final String NAME = "OneKeyTravelModeLaunchEpoch";

    private static final String PREFERENCES_NAME = "onekey_travel_mode_launch_epoch";
    private static final String EPOCH_KEY = "epoch";
    private static final String PENDING_EPOCH_KEY = "pending_epoch";
    private static final String PENDING_PROFILE_KEY = "pending_profile";
    private static final String PENDING_DEADLINE_KEY = "pending_deadline";
    private static final String MAIN_ACK_EPOCH_KEY = "main_ack_epoch";
    private static final String BACKGROUND_ACK_EPOCH_KEY = "background_ack_epoch";
    private static final String COMPLETED_EPOCH_KEY = "completed_epoch";
    private static final long ACKNOWLEDGEMENT_TIMEOUT_MS = 10_000L;
    private static final Object LOCK = new Object();
    // Tracks when a pending-launch-epoch removal mutated in-memory SharedPreferences
    // without a confirmed disk commit, so the next recovery cleanup retries commit()
    // even if the five pending keys are already absent from memory.
    private static boolean pendingRecoveryClearPersistenceDirty = false;
    private static final List<String> VALID_PROFILES = Arrays.asList(
        "standard",
        "travel-mode"
    );
    private static final List<String> VALID_RUNTIMES = Arrays.asList(
        "main",
        "background"
    );

    public OneKeyTravelModeLaunchEpochModule(ReactApplicationContext reactContext) {
        super(reactContext);
    }

    @NonNull
    @Override
    public String getName() {
        return NAME;
    }

    @ReactMethod
    public void prepareRestart(String profile, Promise promise) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getReactApplicationContext().runOnUiQueueThread(() -> prepareRestartWithSplashScreen(profile, promise));
        } else {
            prepareRestartWithSplashScreen(profile, promise);
        }
    }

    private void prepareRestartWithSplashScreen(String profile, Promise promise) {
        synchronized (LOCK) {
            try {
                requireSupported(VALID_PROFILES.contains(profile), "Unsupported profile");
                SharedPreferences preferences = getPreferences();
                long epoch = preferences.getLong(EPOCH_KEY, 0L) + 1L;
                boolean committed = preferences.edit()
                    .putLong(EPOCH_KEY, epoch)
                    .putLong(PENDING_EPOCH_KEY, epoch)
                    .putString(PENDING_PROFILE_KEY, profile)
                    .remove(PENDING_DEADLINE_KEY)
                    .remove(MAIN_ACK_EPOCH_KEY)
                    .remove(BACKGROUND_ACK_EPOCH_KEY)
                    .commit();
                if (!committed) {
                    throw new IllegalStateException("Launch epoch commit failed");
                }
                pendingRecoveryClearPersistenceDirty = false;
                // Appearance updates must not reject a committed restart.
                OneKeyTravelModeSplashScreen.synchronizeBestEffort(
                    getReactApplicationContext().getCurrentActivity(), "travel-mode".equals(profile)
                );
                OneKeyTravelModeAppIcon.synchronizeBestEffort(
                    getReactApplicationContext(), "travel-mode".equals(profile)
                );
                promise.resolve((double) epoch);
            } catch (Exception error) {
                promise.reject("TRAVEL_MODE_LAUNCH_PREPARE_FAILED", error.getMessage(), error);
            }
        }
    }

    @ReactMethod
    public void clearPendingForRecovery(Promise promise) {
        try {
            boolean didClearPending = clearPendingLaunchEpochForRecovery(
                getReactApplicationContext()
            );
            promise.resolve(didClearPending);
        } catch (Exception error) {
            promise.reject("TRAVEL_MODE_RECOVERY_FAILED", error.getMessage(), error);
        }
    }

    // Legacy OTA bridge method name preserved as a safe alias for compatibility.
    // Recovery clears only pending launch-epoch metadata and never mutates the
    // persisted Travel Mode control record, app icon, or splash screen.
    @ReactMethod
    public void forceDisableForRecovery(Promise promise) {
        clearPendingForRecovery(promise);
    }

    public static boolean clearPendingLaunchEpochForRecovery(Context context) {
        synchronized (LOCK) {
            SharedPreferences preferences = context.getSharedPreferences(
                PREFERENCES_NAME,
                Context.MODE_PRIVATE
            );
            boolean hasPending = hasPendingLaunchEpochLocked(preferences);
            if (!hasPending && !pendingRecoveryClearPersistenceDirty) {
                return false;
            }
            pendingRecoveryClearPersistenceDirty = true;
            boolean committed = preferences.edit()
                .remove(PENDING_EPOCH_KEY)
                .remove(PENDING_PROFILE_KEY)
                .remove(PENDING_DEADLINE_KEY)
                .remove(MAIN_ACK_EPOCH_KEY)
                .remove(BACKGROUND_ACK_EPOCH_KEY)
                .commit();
            if (!committed || hasPendingLaunchEpochLocked(preferences)) {
                throw new IllegalStateException("Travel Mode pending launch epoch clear failed");
            }
            pendingRecoveryClearPersistenceDirty = false;
            return true;
        }
    }

    // Safe alias kept for compatibility with callers referencing the previous name.
    public static boolean forceDisableTravelModeForRecovery(Context context) {
        return clearPendingLaunchEpochForRecovery(context);
    }

    private static boolean hasPendingLaunchEpochLocked(SharedPreferences preferences) {
        return preferences.contains(PENDING_EPOCH_KEY) ||
            preferences.contains(PENDING_PROFILE_KEY) ||
            preferences.contains(PENDING_DEADLINE_KEY) ||
            preferences.contains(MAIN_ACK_EPOCH_KEY) ||
            preferences.contains(BACKGROUND_ACK_EPOCH_KEY);
    }

    @ReactMethod
    public void acknowledgeRuntimeLaunch(String runtime, String profile, Promise promise) {
        synchronized (LOCK) {
            try {
                requireSupported(VALID_RUNTIMES.contains(runtime), "Unsupported runtime");
                requireSupported(VALID_PROFILES.contains(profile), "Unsupported profile");
                SharedPreferences preferences = getPreferences();
                long pendingEpoch = preferences.getLong(PENDING_EPOCH_KEY, 0L);
                if (pendingEpoch <= 0L) {
                    promise.resolve(buildStatus(
                        "idle",
                        preferences.getLong(COMPLETED_EPOCH_KEY, 0L),
                        0L
                    ));
                    return;
                }
                String expectedProfile = preferences.getString(PENDING_PROFILE_KEY, "");
                if (!profile.equals(expectedProfile)) {
                    promise.resolve(buildStatus("mismatch", pendingEpoch, 0L));
                    return;
                }

                long now = System.currentTimeMillis();
                long deadlineAt = preferences.getLong(PENDING_DEADLINE_KEY, 0L);
                if (deadlineAt > 0L && now >= deadlineAt) {
                    promise.resolve(buildStatus("timed-out", pendingEpoch, deadlineAt));
                    return;
                }
                String acknowledgementKey = "main".equals(runtime)
                    ? MAIN_ACK_EPOCH_KEY
                    : BACKGROUND_ACK_EPOCH_KEY;
                SharedPreferences.Editor editor = preferences.edit()
                    .putLong(acknowledgementKey, pendingEpoch);
                if (deadlineAt <= 0L) {
                    deadlineAt = now + ACKNOWLEDGEMENT_TIMEOUT_MS;
                    editor.putLong(PENDING_DEADLINE_KEY, deadlineAt);
                }
                if (!editor.commit()) {
                    throw new IllegalStateException("Runtime acknowledgement commit failed");
                }
                pendingRecoveryClearPersistenceDirty = false;
                promise.resolve(readStatus(preferences, pendingEpoch));
            } catch (Exception error) {
                promise.reject("TRAVEL_MODE_LAUNCH_ACK_FAILED", error.getMessage(), error);
            }
        }
    }

    @ReactMethod
    public void getLaunchStatus(double requestedEpochValue, Promise promise) {
        synchronized (LOCK) {
            try {
                long requestedEpoch = requireEpoch(requestedEpochValue);
                promise.resolve(readStatus(getPreferences(), requestedEpoch));
            } catch (Exception error) {
                promise.reject("TRAVEL_MODE_LAUNCH_STATUS_FAILED", error.getMessage(), error);
            }
        }
    }

    private WritableMap readStatus(SharedPreferences preferences, long requestedEpoch) {
        long completedEpoch = preferences.getLong(COMPLETED_EPOCH_KEY, 0L);
        if (completedEpoch == requestedEpoch) {
            return buildStatus("complete", requestedEpoch, 0L);
        }
        long pendingEpoch = preferences.getLong(PENDING_EPOCH_KEY, 0L);
        if (pendingEpoch != requestedEpoch) {
            return buildStatus("superseded", requestedEpoch, 0L);
        }
        long deadlineAt = preferences.getLong(PENDING_DEADLINE_KEY, 0L);
        if (deadlineAt > 0L && System.currentTimeMillis() >= deadlineAt) {
            return buildStatus("timed-out", requestedEpoch, deadlineAt);
        }
        boolean mainAcknowledged =
            preferences.getLong(MAIN_ACK_EPOCH_KEY, 0L) == requestedEpoch;
        boolean backgroundAcknowledged =
            preferences.getLong(BACKGROUND_ACK_EPOCH_KEY, 0L) == requestedEpoch;
        if (!mainAcknowledged || !backgroundAcknowledged) {
            return buildStatus("pending", requestedEpoch, deadlineAt);
        }
        boolean committed = preferences.edit()
            .putLong(COMPLETED_EPOCH_KEY, requestedEpoch)
            .remove(PENDING_EPOCH_KEY)
            .remove(PENDING_PROFILE_KEY)
            .remove(PENDING_DEADLINE_KEY)
            .remove(MAIN_ACK_EPOCH_KEY)
            .remove(BACKGROUND_ACK_EPOCH_KEY)
            .commit();
        if (!committed) {
            pendingRecoveryClearPersistenceDirty = true;
            throw new IllegalStateException("Launch completion commit failed");
        }
        pendingRecoveryClearPersistenceDirty = false;
        return buildStatus("complete", requestedEpoch, 0L);
    }

    private SharedPreferences getPreferences() {
        return getReactApplicationContext().getSharedPreferences(
            PREFERENCES_NAME,
            Context.MODE_PRIVATE
        );
    }

    private static WritableMap buildStatus(String status, long epoch, long deadlineAt) {
        WritableMap result = Arguments.createMap();
        result.putString("status", status);
        result.putDouble("epoch", (double) epoch);
        if (deadlineAt > 0L) {
            result.putDouble("deadlineAt", (double) deadlineAt);
        }
        return result;
    }

    private static long requireEpoch(double value) {
        long epoch = (long) value;
        if (epoch <= 0L || value != (double) epoch) {
            throw new IllegalArgumentException("Invalid launch epoch");
        }
        return epoch;
    }

    private static void requireSupported(boolean condition, String message) {
        if (!condition) {
            throw new IllegalArgumentException(message);
        }
    }
}
