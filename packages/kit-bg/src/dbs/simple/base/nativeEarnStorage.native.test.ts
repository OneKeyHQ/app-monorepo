import { createMMKV } from 'react-native-mmkv';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { syncNativeStorageMMKV } from '@onekeyhq/shared/src/storage/nativeStorageMigrationModule';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  getNativeEarnStorage,
  resetNativeEarnStorageForAppReset,
} from './nativeEarnStorage.native';
import { getSimpleDbEntityKey } from './simpleDbFacadeCompatibility';

const mockShared = new Map<string, string>();
const mockEarn = new Map<string, string | number>();
let mockMasked = false;
let mockNativeBackground = true;
let mockSplitRuntime = true;

jest.mock('react-native-mmkv', () => ({
  createMMKV: jest.fn(() => ({
    getString: (key: string) => {
      const value = mockEarn.get(key);
      return typeof value === 'string' ? value : undefined;
    },
    contains: (key: string) => mockEarn.has(key),
    set: (key: string, value: string) => mockEarn.set(key, value),
    remove: (key: string) => mockEarn.delete(key),
    clearAll: () => mockEarn.clear(),
    getAllKeys: () => [...mockEarn.keys()],
  })),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeBackgroundThread() {
      return mockNativeBackground;
    },
    get enableNativeBackgroundThread() {
      return mockSplitRuntime;
    },
  },
}));

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockShared.get(key) ?? null),
    removeItem: jest.fn(async (key: string) => {
      mockShared.delete(key);
    }),
  },
}));

jest.mock('@onekeyhq/shared/src/storage/nativeStorageMigrationModule', () => ({
  syncNativeStorageMMKV: jest.fn(async () => {}),
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    async getRuntimeEnvironment() {
      return {
        persistence: {
          run: ({
            operation,
            onBlocked,
          }: {
            operation: () => unknown;
            onBlocked: () => unknown;
          }) => (mockMasked ? onBlocked() : operation()),
        },
      };
    },
  },
}));

const key = getSimpleDbEntityKey('earnOrders');
const source = JSON.stringify({ data: { riskDisclaimerAccepted: true } });
const nativeEarnStorage = getNativeEarnStorage();
if (!nativeEarnStorage) {
  throw new OneKeyLocalError('Missing split Native Earn storage');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockShared.clear();
  mockEarn.clear();
  mockNativeBackground = true;
  mockMasked = false;
  mockSplitRuntime = true;
});

afterEach(() => {
  if (resetUtils.getIsResetting()) resetUtils.endResetting();
});

it('migrates the four allowlisted keys once and leaves unrelated shared data alone', async () => {
  const keys = ['earnData', 'earnExtraData', 'earnOrders', 'earnFunding'].map(
    getSimpleDbEntityKey,
  );
  const unrelated = getSimpleDbEntityKey('appStatus');
  mockShared.set(unrelated, 'unrelated');
  keys.forEach((storageKey) => mockShared.set(storageKey, source));
  await expect(
    Promise.all(
      keys.map((storageKey) => nativeEarnStorage.getItem(storageKey)),
    ),
  ).resolves.toEqual(keys.map(() => source));
  expect([...mockShared]).toEqual([[unrelated, 'unrelated']]);
  expect(createMMKV).toHaveBeenCalledWith({ id: 'onekey-earn-storage-v1' });
  await nativeEarnStorage.setItem(key, 'new data');
  await expect(nativeEarnStorage.getItem(key)).resolves.toBe('new data');
  expect(appStorage.getItem).toHaveBeenCalledTimes(keys.length * 2);
  await expect(nativeEarnStorage.getItem(unrelated)).rejects.toThrow(
    'Invalid Earn storage key',
  );
});

it('keeps the old value until the copied data and checkpoint flush successfully', async () => {
  mockShared.set(key, source);
  jest
    .mocked(syncNativeStorageMMKV)
    .mockRejectedValueOnce(new Error('flush interrupted'));
  await expect(nativeEarnStorage.getItem(key)).rejects.toThrow(
    'flush interrupted',
  );
  expect(mockShared.get(key)).toBe(source);
  expect(appStorage.removeItem).not.toHaveBeenCalled();
  await expect(nativeEarnStorage.getItem(key)).resolves.toBe(source);
  expect(mockShared.has(key)).toBe(false);
});

it('recovers after the old key was removed and the final checkpoint failed to flush', async () => {
  mockShared.set(key, source);
  jest
    .mocked(syncNativeStorageMMKV)
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('checkpoint interrupted'));
  await expect(nativeEarnStorage.getItem(key)).rejects.toThrow(
    'checkpoint interrupted',
  );
  expect(mockShared.has(key)).toBe(false);
  expect(mockEarn.get(key)).toBe(source);
  await expect(nativeEarnStorage.getItem(key)).resolves.toBe(source);
  expect(appStorage.removeItem).toHaveBeenCalledTimes(1);
});

it('can resume a partial copy with an intact old key and rejects unreadable migrated values', async () => {
  mockShared.set(key, source);
  mockEarn.set(`migration:${key}`, 'copied');
  await expect(nativeEarnStorage.getItem(key)).resolves.toBe(source);
  mockEarn.set(key, 2);
  await expect(nativeEarnStorage.getItem(key)).rejects.toThrow(
    'Earn storage value is unreadable',
  );
});

it('requires the Native background runtime and keeps Travel Mode reads and writes masked', async () => {
  mockShared.set(key, source);
  mockMasked = true;
  await expect(nativeEarnStorage.getItem(key)).resolves.toBeNull();
  await nativeEarnStorage.setItem(key, 'hidden');
  await nativeEarnStorage.removeItem(key);
  expect(appStorage.getItem).not.toHaveBeenCalled();
  expect(syncNativeStorageMMKV).not.toHaveBeenCalled();
  expect(mockEarn.size).toBe(0);
  mockMasked = false;
  mockNativeBackground = false;
  await expect(nativeEarnStorage.getItem(key)).rejects.toThrow(
    'Earn storage requires Native background',
  );
  expect(mockShared.get(key)).toBe(source);
});

it('preserves the existing SimpleDB backend for standalone Native hosts', async () => {
  mockSplitRuntime = false;
  mockNativeBackground = false;
  expect(getNativeEarnStorage()).toBeUndefined();
  await expect(resetNativeEarnStorageForAppReset()).resolves.toBeUndefined();
  expect(syncNativeStorageMMKV).not.toHaveBeenCalled();
  expect(appStorage.getItem).not.toHaveBeenCalled();
});

it('clears isolated values and migration state during App Reset even while reads are masked', async () => {
  mockShared.set(key, source);
  await nativeEarnStorage.getItem(key);
  await expect(resetNativeEarnStorageForAppReset()).rejects.toThrow(
    'Earn storage reset requires App Reset',
  );
  mockMasked = true;
  resetUtils.startResetting();
  await resetNativeEarnStorageForAppReset();
  expect(mockEarn.size).toBe(0);
  mockMasked = false;
  await expect(nativeEarnStorage.setItem(key, 'race')).rejects.toThrow(
    'Cannot perform operation while resetting',
  );
  resetUtils.endResetting();
  await expect(nativeEarnStorage.getItem(key)).resolves.toBeNull();
});
