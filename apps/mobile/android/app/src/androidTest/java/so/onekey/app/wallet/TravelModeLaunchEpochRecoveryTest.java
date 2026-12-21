package so.onekey.app.wallet;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.tencent.mmkv.MMKV;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

import so.onekey.app.wallet.travelmode.OneKeyTravelModeLaunchEpochModule;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public class TravelModeLaunchEpochRecoveryTest {
    private static final String TRAVEL_MODE_MMKV_ID = "onekey-app-setting";
    private static final String TRAVEL_MODE_CONTROL_KEY = "onekey_travel_mode_control_v1";
    private static final String PREFERENCES_NAME = "onekey_travel_mode_launch_epoch";
    private static final String EPOCH_KEY = "epoch";
    private static final String PENDING_EPOCH_KEY = "pending_epoch";
    private static final String PENDING_PROFILE_KEY = "pending_profile";
    private static final String PENDING_DEADLINE_KEY = "pending_deadline";
    private static final String MAIN_ACK_EPOCH_KEY = "main_ack_epoch";
    private static final String BACKGROUND_ACK_EPOCH_KEY = "background_ack_epoch";
    private static final String COMPLETED_EPOCH_KEY = "completed_epoch";

    private static final String SYNTHETIC_ENABLED_RECORD =
        "{\"enabled\":true,\"verifyString\":\"|VS|synthetic-recovery-enabled\",\"version\":1}";
    private static final String SYNTHETIC_DISABLED_RECORD =
        "{\"enabled\":false,\"verifyString\":\"|VS|synthetic-recovery-disabled\",\"version\":1}";
    private static final byte[] SYNTHETIC_MALFORMED_BYTES =
        "{malformed-travel-mode-record".getBytes(StandardCharsets.UTF_8);

    private Context context;
    private MMKV mmkv;
    private SharedPreferences preferences;
    private boolean originalHadControlKey;
    private byte[] originalControlBytes;
    private Map<String, Object> originalPreferences;

    @Before
    public void setUp() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        MMKV.initialize(context);
        mmkv = MMKV.mmkvWithID(TRAVEL_MODE_MMKV_ID);
        assertNotNull("Travel Mode MMKV must be available", mmkv);

        originalHadControlKey = mmkv.containsKey(TRAVEL_MODE_CONTROL_KEY);
        originalControlBytes = originalHadControlKey
            ? mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY)
            : null;

        preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE);
        originalPreferences = new HashMap<>(preferences.getAll());
    }

    @After
    public void tearDown() {
        if (mmkv != null) {
            if (originalHadControlKey && originalControlBytes != null) {
                mmkv.encode(TRAVEL_MODE_CONTROL_KEY, originalControlBytes);
            } else {
                mmkv.removeValueForKey(TRAVEL_MODE_CONTROL_KEY);
            }
            mmkv.sync();
        }

        if (preferences != null && originalPreferences != null) {
            SharedPreferences.Editor editor = preferences.edit().clear();
            for (Map.Entry<String, Object> entry : originalPreferences.entrySet()) {
                String key = entry.getKey();
                Object value = entry.getValue();
                if (value instanceof Boolean) {
                    editor.putBoolean(key, (Boolean) value);
                } else if (value instanceof Float) {
                    editor.putFloat(key, (Float) value);
                } else if (value instanceof Integer) {
                    editor.putInt(key, (Integer) value);
                } else if (value instanceof Long) {
                    editor.putLong(key, (Long) value);
                } else if (value instanceof String) {
                    editor.putString(key, (String) value);
                } else if (value instanceof Set<?>) {
                    Set<String> stringSet = new HashSet<>();
                    for (Object item : (Set<?>) value) {
                        if (item instanceof String) {
                            stringSet.add((String) item);
                        }
                    }
                    editor.putStringSet(key, stringSet);
                }
            }
            assertTrue("Failed to restore launch epoch preferences", editor.commit());
        }
    }

    @Test
    public void clearPendingPreservesEnabledControlRecordAndLauncherState() {
        assertTrue(mmkv.encode(TRAVEL_MODE_CONTROL_KEY, SYNTHETIC_ENABLED_RECORD));
        mmkv.sync();
        byte[] expectedBytes = mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY);
        assertNotNull(expectedBytes);

        seedAllPendingKeys(7L, 6L, "travel-mode");
        int standardStateBefore = getLauncherComponentState("StandardLauncher");
        int travelStateBefore = getLauncherComponentState("TravelModeLauncher");

        assertTrue(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(context));

        assertPendingKeysRemoved();
        assertEquals(7L, preferences.getLong(EPOCH_KEY, -1L));
        assertEquals(6L, preferences.getLong(COMPLETED_EPOCH_KEY, -1L));
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(SYNTHETIC_ENABLED_RECORD, mmkv.decodeString(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(standardStateBefore, getLauncherComponentState("StandardLauncher"));
        assertEquals(travelStateBefore, getLauncherComponentState("TravelModeLauncher"));

        assertFalse(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(context));
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(7L, preferences.getLong(EPOCH_KEY, -1L));
        assertEquals(6L, preferences.getLong(COMPLETED_EPOCH_KEY, -1L));
    }

    @Test
    public void clearPendingPreservesDisabledControlRecord() {
        assertTrue(mmkv.encode(TRAVEL_MODE_CONTROL_KEY, SYNTHETIC_DISABLED_RECORD));
        mmkv.sync();
        byte[] expectedBytes = mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY);
        assertNotNull(expectedBytes);

        seedAllPendingKeys(9L, 8L, "standard");

        assertTrue(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(context));

        assertPendingKeysRemoved();
        assertEquals(9L, preferences.getLong(EPOCH_KEY, -1L));
        assertEquals(8L, preferences.getLong(COMPLETED_EPOCH_KEY, -1L));
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(SYNTHETIC_DISABLED_RECORD, mmkv.decodeString(TRAVEL_MODE_CONTROL_KEY));

        assertFalse(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(context));
    }

    @Test
    public void clearPendingAndLegacyAliasPreserveMalformedControlRecordBytes() {
        assertTrue(mmkv.encode(TRAVEL_MODE_CONTROL_KEY, SYNTHETIC_MALFORMED_BYTES));
        mmkv.sync();
        byte[] expectedBytes = mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY);
        assertNotNull(expectedBytes);
        assertArrayEquals(SYNTHETIC_MALFORMED_BYTES, expectedBytes);

        seedAllPendingKeys(11L, 10L, "travel-mode");

        assertTrue(OneKeyTravelModeLaunchEpochModule.forceDisableTravelModeForRecovery(context));

        assertPendingKeysRemoved();
        assertEquals(11L, preferences.getLong(EPOCH_KEY, -1L));
        assertEquals(10L, preferences.getLong(COMPLETED_EPOCH_KEY, -1L));
        assertTrue(mmkv.containsKey(TRAVEL_MODE_CONTROL_KEY));
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));

        assertFalse(OneKeyTravelModeLaunchEpochModule.forceDisableTravelModeForRecovery(context));
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));
    }

    @Test
    public void clearPendingDetectsAnySinglePendingKey() {
        assertTrue(
            preferences.edit()
                .clear()
                .putLong(EPOCH_KEY, 15L)
                .putLong(COMPLETED_EPOCH_KEY, 14L)
                .putLong(BACKGROUND_ACK_EPOCH_KEY, 15L)
                .commit()
        );

        assertTrue(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(context));
        assertPendingKeysRemoved();
        assertEquals(15L, preferences.getLong(EPOCH_KEY, -1L));
        assertEquals(14L, preferences.getLong(COMPLETED_EPOCH_KEY, -1L));
        assertFalse(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(context));
    }

    private void seedAllPendingKeys(long epoch, long completedEpoch, String profile) {
        assertTrue(
            preferences.edit()
                .clear()
                .putLong(EPOCH_KEY, epoch)
                .putLong(COMPLETED_EPOCH_KEY, completedEpoch)
                .putLong(PENDING_EPOCH_KEY, epoch)
                .putString(PENDING_PROFILE_KEY, profile)
                .putLong(PENDING_DEADLINE_KEY, 1_700_000_000_000L)
                .putLong(MAIN_ACK_EPOCH_KEY, epoch)
                .putLong(BACKGROUND_ACK_EPOCH_KEY, epoch)
                .commit()
        );
    }

    private void assertPendingKeysRemoved() {
        assertFalse(preferences.contains(PENDING_EPOCH_KEY));
        assertFalse(preferences.contains(PENDING_PROFILE_KEY));
        assertFalse(preferences.contains(PENDING_DEADLINE_KEY));
        assertFalse(preferences.contains(MAIN_ACK_EPOCH_KEY));
        assertFalse(preferences.contains(BACKGROUND_ACK_EPOCH_KEY));
    }

    private int getLauncherComponentState(String aliasSimpleName) {
        PackageManager manager = context.getPackageManager();
        ComponentName component = new ComponentName(
            context.getPackageName(),
            "so.onekey.app.wallet." + aliasSimpleName
        );
        return manager.getComponentEnabledSetting(component);
    }
}
