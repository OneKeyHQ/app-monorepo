package so.onekey.app.wallet;

import android.content.ComponentName;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.util.Log;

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
import static org.junit.Assert.fail;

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
            try {
                OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(context);
            } catch (RuntimeException e) {
                // Best-effort reset of recovery retry state before restoring preferences.
                Log.w(
                    "TravelModeRecoveryTest",
                    "Failed to reset pending travel mode launch epoch during teardown: "
                        + e.getClass().getSimpleName()
                );
            }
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

    @Test
    public void clearPendingRetriesPersistenceAfterCommitFailureWithoutInMemoryKeys() {
        assertTrue(mmkv.encode(TRAVEL_MODE_CONTROL_KEY, SYNTHETIC_ENABLED_RECORD));
        mmkv.sync();
        byte[] expectedBytes = mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY);
        assertNotNull(expectedBytes);

        int standardStateBefore = getLauncherComponentState("StandardLauncher");
        int travelStateBefore = getLauncherComponentState("TravelModeLauncher");

        FakeSharedPreferences fakePreferences = new FakeSharedPreferences();
        seedAllPendingKeys(fakePreferences, 21L, 20L, "travel-mode");
        fakePreferences.failNextCommits(1);
        Context fakeContext = wrapWithSharedPreferences(fakePreferences);

        try {
            OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(fakeContext);
            fail("Expected commit failure to throw IllegalStateException");
        } catch (IllegalStateException expected) {
            assertEquals("Travel Mode pending launch epoch clear failed", expected.getMessage());
        }

        // Mirrors Android SharedPreferencesImpl: in-memory keys are removed before disk write fails.
        assertEquals(1, fakePreferences.getCommitCount());
        assertPendingKeysRemoved(fakePreferences);
        assertEquals(21L, fakePreferences.getLong(EPOCH_KEY, -1L));
        assertEquals(20L, fakePreferences.getLong(COMPLETED_EPOCH_KEY, -1L));
        assertDiskContainsAllPendingKeys(fakePreferences);
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(standardStateBefore, getLauncherComponentState("StandardLauncher"));
        assertEquals(travelStateBefore, getLauncherComponentState("TravelModeLauncher"));

        // Retry must still persist even though no pending keys remain in memory.
        assertTrue(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(fakeContext));
        assertEquals(2, fakePreferences.getCommitCount());
        assertPendingKeysRemoved(fakePreferences);
        assertDiskPendingKeysRemoved(fakePreferences);
        assertEquals(Long.valueOf(21L), fakePreferences.getDiskSnapshot().get(EPOCH_KEY));
        assertEquals(Long.valueOf(20L), fakePreferences.getDiskSnapshot().get(COMPLETED_EPOCH_KEY));
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(SYNTHETIC_ENABLED_RECORD, mmkv.decodeString(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(standardStateBefore, getLauncherComponentState("StandardLauncher"));
        assertEquals(travelStateBefore, getLauncherComponentState("TravelModeLauncher"));

        // Once persistence succeeds, subsequent cleanups are no-ops.
        assertFalse(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(fakeContext));
        assertEquals(2, fakePreferences.getCommitCount());
    }

    @Test
    public void clearPendingRetriesAcrossRepeatedCommitFailuresAndPreservesMalformedControlBytes() {
        assertTrue(mmkv.encode(TRAVEL_MODE_CONTROL_KEY, SYNTHETIC_MALFORMED_BYTES));
        mmkv.sync();
        byte[] expectedBytes = mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY);
        assertNotNull(expectedBytes);
        assertArrayEquals(SYNTHETIC_MALFORMED_BYTES, expectedBytes);

        int standardStateBefore = getLauncherComponentState("StandardLauncher");
        int travelStateBefore = getLauncherComponentState("TravelModeLauncher");

        FakeSharedPreferences fakePreferences = new FakeSharedPreferences();
        seedAllPendingKeys(fakePreferences, 25L, 24L, "travel-mode");
        fakePreferences.failNextCommits(2);
        Context fakeContext = wrapWithSharedPreferences(fakePreferences);

        for (int attempt = 1; attempt <= 2; attempt++) {
            try {
                OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(fakeContext);
                fail("Expected commit failure on attempt " + attempt);
            } catch (IllegalStateException expected) {
                assertEquals("Travel Mode pending launch epoch clear failed", expected.getMessage());
            }
            assertEquals(attempt, fakePreferences.getCommitCount());
            assertPendingKeysRemoved(fakePreferences);
            assertDiskContainsAllPendingKeys(fakePreferences);
        }

        assertTrue(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(fakeContext));
        assertEquals(3, fakePreferences.getCommitCount());
        assertPendingKeysRemoved(fakePreferences);
        assertDiskPendingKeysRemoved(fakePreferences);
        assertEquals(Long.valueOf(25L), fakePreferences.getDiskSnapshot().get(EPOCH_KEY));
        assertEquals(Long.valueOf(24L), fakePreferences.getDiskSnapshot().get(COMPLETED_EPOCH_KEY));
        assertTrue(mmkv.containsKey(TRAVEL_MODE_CONTROL_KEY));
        assertArrayEquals(expectedBytes, mmkv.decodeBytes(TRAVEL_MODE_CONTROL_KEY));
        assertEquals(standardStateBefore, getLauncherComponentState("StandardLauncher"));
        assertEquals(travelStateBefore, getLauncherComponentState("TravelModeLauncher"));

        assertFalse(OneKeyTravelModeLaunchEpochModule.clearPendingLaunchEpochForRecovery(fakeContext));
        assertEquals(3, fakePreferences.getCommitCount());
    }

    private void seedAllPendingKeys(long epoch, long completedEpoch, String profile) {
        seedAllPendingKeys(preferences, epoch, completedEpoch, profile);
    }

    private void seedAllPendingKeys(
        SharedPreferences targetPreferences,
        long epoch,
        long completedEpoch,
        String profile
    ) {
        assertTrue(
            targetPreferences.edit()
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
        assertPendingKeysRemoved(preferences);
    }

    private void assertPendingKeysRemoved(SharedPreferences targetPreferences) {
        assertFalse(targetPreferences.contains(PENDING_EPOCH_KEY));
        assertFalse(targetPreferences.contains(PENDING_PROFILE_KEY));
        assertFalse(targetPreferences.contains(PENDING_DEADLINE_KEY));
        assertFalse(targetPreferences.contains(MAIN_ACK_EPOCH_KEY));
        assertFalse(targetPreferences.contains(BACKGROUND_ACK_EPOCH_KEY));
    }

    private void assertDiskContainsAllPendingKeys(FakeSharedPreferences fakePreferences) {
        Map<String, Object> disk = fakePreferences.getDiskSnapshot();
        assertTrue(disk.containsKey(PENDING_EPOCH_KEY));
        assertTrue(disk.containsKey(PENDING_PROFILE_KEY));
        assertTrue(disk.containsKey(PENDING_DEADLINE_KEY));
        assertTrue(disk.containsKey(MAIN_ACK_EPOCH_KEY));
        assertTrue(disk.containsKey(BACKGROUND_ACK_EPOCH_KEY));
    }

    private void assertDiskPendingKeysRemoved(FakeSharedPreferences fakePreferences) {
        Map<String, Object> disk = fakePreferences.getDiskSnapshot();
        assertFalse(disk.containsKey(PENDING_EPOCH_KEY));
        assertFalse(disk.containsKey(PENDING_PROFILE_KEY));
        assertFalse(disk.containsKey(PENDING_DEADLINE_KEY));
        assertFalse(disk.containsKey(MAIN_ACK_EPOCH_KEY));
        assertFalse(disk.containsKey(BACKGROUND_ACK_EPOCH_KEY));
    }

    private Context wrapWithSharedPreferences(SharedPreferences fakePreferences) {
        return new ContextWrapper(context) {
            @Override
            public SharedPreferences getSharedPreferences(String name, int mode) {
                if (PREFERENCES_NAME.equals(name)) {
                    return fakePreferences;
                }
                return super.getSharedPreferences(name, mode);
            }
        };
    }

    private static final class FakeSharedPreferences implements SharedPreferences {
        private final Map<String, Object> memoryValues = new HashMap<>();
        private final Map<String, Object> diskValues = new HashMap<>();
        private int remainingCommitFailures = 0;
        private int commitCount = 0;

        void failNextCommits(int count) {
            remainingCommitFailures = count;
            commitCount = 0;
        }

        int getCommitCount() {
            return commitCount;
        }

        Map<String, Object> getDiskSnapshot() {
            return new HashMap<>(diskValues);
        }

        @Override
        public Map<String, ?> getAll() {
            return new HashMap<>(memoryValues);
        }

        @Override
        public String getString(String key, String defValue) {
            Object value = memoryValues.get(key);
            return value instanceof String ? (String) value : defValue;
        }

        @Override
        @SuppressWarnings("unchecked")
        public Set<String> getStringSet(String key, Set<String> defValues) {
            Object value = memoryValues.get(key);
            return value instanceof Set<?> ? new HashSet<>((Set<String>) value) : defValues;
        }

        @Override
        public int getInt(String key, int defValue) {
            Object value = memoryValues.get(key);
            return value instanceof Integer ? (Integer) value : defValue;
        }

        @Override
        public long getLong(String key, long defValue) {
            Object value = memoryValues.get(key);
            return value instanceof Long ? (Long) value : defValue;
        }

        @Override
        public float getFloat(String key, float defValue) {
            Object value = memoryValues.get(key);
            return value instanceof Float ? (Float) value : defValue;
        }

        @Override
        public boolean getBoolean(String key, boolean defValue) {
            Object value = memoryValues.get(key);
            return value instanceof Boolean ? (Boolean) value : defValue;
        }

        @Override
        public boolean contains(String key) {
            return memoryValues.containsKey(key);
        }

        @Override
        public Editor edit() {
            return new FakeEditor();
        }

        @Override
        public void registerOnSharedPreferenceChangeListener(
            OnSharedPreferenceChangeListener listener
        ) {
            // Not needed for recovery persistence tests.
        }

        @Override
        public void unregisterOnSharedPreferenceChangeListener(
            OnSharedPreferenceChangeListener listener
        ) {
            // Not needed for recovery persistence tests.
        }

        private final class FakeEditor implements Editor {
            private final Map<String, Object> stagedPuts = new HashMap<>();
            private final Set<String> stagedRemovals = new HashSet<>();
            private boolean clearRequested = false;

            @Override
            public Editor putString(String key, String value) {
                if (value == null) {
                    return remove(key);
                }
                stagedRemovals.remove(key);
                stagedPuts.put(key, value);
                return this;
            }

            @Override
            public Editor putStringSet(String key, Set<String> values) {
                if (values == null) {
                    return remove(key);
                }
                stagedRemovals.remove(key);
                stagedPuts.put(key, new HashSet<>(values));
                return this;
            }

            @Override
            public Editor putInt(String key, int value) {
                stagedRemovals.remove(key);
                stagedPuts.put(key, value);
                return this;
            }

            @Override
            public Editor putLong(String key, long value) {
                stagedRemovals.remove(key);
                stagedPuts.put(key, value);
                return this;
            }

            @Override
            public Editor putFloat(String key, float value) {
                stagedRemovals.remove(key);
                stagedPuts.put(key, value);
                return this;
            }

            @Override
            public Editor putBoolean(String key, boolean value) {
                stagedRemovals.remove(key);
                stagedPuts.put(key, value);
                return this;
            }

            @Override
            public Editor remove(String key) {
                stagedPuts.remove(key);
                stagedRemovals.add(key);
                return this;
            }

            @Override
            public Editor clear() {
                clearRequested = true;
                stagedPuts.clear();
                stagedRemovals.clear();
                return this;
            }

            @Override
            public boolean commit() {
                commitCount++;
                if (clearRequested) {
                    memoryValues.clear();
                }
                for (String key : stagedRemovals) {
                    memoryValues.remove(key);
                }
                memoryValues.putAll(stagedPuts);
                if (remainingCommitFailures > 0) {
                    remainingCommitFailures--;
                    return false;
                }
                diskValues.clear();
                diskValues.putAll(memoryValues);
                return true;
            }

            @Override
            public void apply() {
                commit();
            }
        }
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
