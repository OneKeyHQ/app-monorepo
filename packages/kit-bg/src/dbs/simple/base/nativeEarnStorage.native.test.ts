import { createMMKV, existsMMKV } from 'react-native-mmkv';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { callNativeStorage } from '@onekeyhq/shared/src/storage/nativeStorageBridge';
import { syncNativeStorageMMKV } from '@onekeyhq/shared/src/storage/nativeStorageMigrationModule';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  getNativeEarnStorage,
  resetNativeEarnStorageForAppReset,
} from './nativeEarnStorage.native';
import { getSimpleDbEntityKey } from './simpleDbFacadeCompatibility';

const mockShared = new Map<string, string | number>();
const mockPreview = new Map<string, string | number>();
let mockPreviewExists = false;
let mockMasked = false;
let mockNativeBackground = true;
let mockSplitRuntime = true;

jest.mock('react-native-mmkv', () => ({
  createMMKV: jest.fn(() => ({
    getString: (key: string) => {
      const value = mockPreview.get(key);
      return typeof value === 'string' ? value : undefined;
    },
    contains: (key: string) => mockPreview.has(key),
    clearAll: () => mockPreview.clear(),
    getAllKeys: () => [...mockPreview.keys()],
  })),
  existsMMKV: jest.fn(() => mockPreviewExists),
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
    setItem: jest.fn(async (key: string, value: string) => {
      mockShared.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockShared.delete(key);
    }),
    multiSet: jest.fn(async (entries: [string, string][]) => {
      entries.forEach(([key, value]) => mockShared.set(key, value));
    }),
    multiGet: jest.fn(async (keys: string[]) =>
      keys.map((key) => [key, mockShared.get(key) ?? null]),
    ),
  },
}));

jest.mock('@onekeyhq/shared/src/storage/nativeStorageMigrationModule', () => ({
  syncNativeStorageMMKV: jest.fn(async () => {}),
}));

jest.mock('@onekeyhq/shared/src/storage/nativeStorageBridge', () => ({
  callNativeStorage: jest.fn(
    async ({ key, strictString }: { key: string; strictString?: boolean }) => {
      const value = mockShared.get(key);
      if (typeof value === 'number' && strictString) {
        throw new OneKeyLocalError('AppStorage value is unreadable');
      }
      return value ?? null;
    },
  ),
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
const fundingKey = getSimpleDbEntityKey('earnFunding');
const source = JSON.stringify({ data: { riskDisclaimerAccepted: true } });
const nativeEarnStorage = getNativeEarnStorage();
if (!nativeEarnStorage) {
  throw new OneKeyLocalError('Missing split Native Earn storage');
}

function installPreview(storageKey = key, phase = 'complete', value = source) {
  mockPreviewExists = true;
  mockPreview.set(`migration:${storageKey}`, phase);
  mockPreview.set(storageKey, value);
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockShared.clear();
  mockPreview.clear();
  mockPreviewExists = false;
  mockNativeBackground = true;
  mockMasked = false;
  mockSplitRuntime = true;
  resetUtils.startResetting();
  await resetNativeEarnStorageForAppReset();
  resetUtils.endResetting();
  jest.clearAllMocks();
});

afterEach(() => {
  if (resetUtils.getIsResetting()) resetUtils.endResetting();
});

it('keeps the original four keys readable and writable by a rollback bundle', async () => {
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
  await nativeEarnStorage.setItem(fundingKey, 'persisted recovery');
  expect(mockShared.get(fundingKey)).toBe('persisted recovery');
  await nativeEarnStorage.removeItem(key);
  expect(mockShared.has(key)).toBe(false);
  expect(mockShared.get(unrelated)).toBe('unrelated');
  expect(createMMKV).not.toHaveBeenCalled();
  expect(syncNativeStorageMMKV).not.toHaveBeenCalled();
});

it('keeps persisted unreadable funding distinct from an absent key', async () => {
  await expect(nativeEarnStorage.getItem(fundingKey)).resolves.toBeNull();
  mockShared.set(fundingKey, 2);
  await expect(nativeEarnStorage.getItem(fundingKey)).rejects.toThrow(
    'AppStorage value is unreadable',
  );
  expect(mockShared.get(fundingKey)).toBe(2);
});

it('moves preview-only data back in one durable batch and retains canonical data', async () => {
  installPreview(key, 'copied');
  const fundingSource = '{"data":{"test":"funding"}}';
  installPreview(fundingKey, 'complete', fundingSource);
  const settings = getSimpleDbEntityKey('earnData');
  mockShared.set(settings, 'existing value');

  await expect(
    Promise.all([
      nativeEarnStorage.getItem(key),
      nativeEarnStorage.getItem(fundingKey),
    ]),
  ).resolves.toEqual([source, fundingSource]);
  expect(appStorage.multiSet).toHaveBeenCalledTimes(1);
  expect(syncNativeStorageMMKV).toHaveBeenCalledWith('onekey-earn-storage-v1');
  expect(
    jest.mocked(appStorage.multiSet).mock.invocationCallOrder[0],
  ).toBeLessThan(
    jest.mocked(syncNativeStorageMMKV).mock.invocationCallOrder[0],
  );
  expect(mockShared.get(settings)).toBe('existing value');
  expect(mockPreview.size).toBe(0);
});

it('retains the preview if a durable write fails and retries from the same source', async () => {
  installPreview();
  jest
    .mocked(appStorage.multiSet)
    .mockRejectedValueOnce(new Error('flush interrupted'));
  await expect(nativeEarnStorage.getItem(key)).rejects.toThrow(
    'flush interrupted',
  );
  expect(syncNativeStorageMMKV).not.toHaveBeenCalled();
  expect(mockPreview.get(key)).toBe(source);
  await expect(nativeEarnStorage.getItem(key)).resolves.toBe(source);
});

it('retries preview retirement without recopying after the shared batch commits', async () => {
  installPreview();
  jest
    .mocked(syncNativeStorageMMKV)
    .mockRejectedValueOnce(new Error('retirement interrupted'));
  await expect(nativeEarnStorage.getItem(key)).rejects.toThrow(
    'retirement interrupted',
  );
  expect(mockShared.get(key)).toBe(source);
  await expect(nativeEarnStorage.getItem(key)).resolves.toBe(source);
  expect(appStorage.multiSet).toHaveBeenCalledTimes(1);
  expect(syncNativeStorageMMKV).toHaveBeenCalledTimes(2);
});

it('cannot resurrect retired records after an older bundle clears AppStorage', async () => {
  installPreview();
  await expect(nativeEarnStorage.getItem(key)).resolves.toBe(source);
  mockShared.clear();
  await jest.isolateModulesAsync(async () => {
    const storage = await import('./nativeEarnStorage.native');
    await expect(
      storage.getNativeEarnStorage()?.getItem(key),
    ).resolves.toBeNull();
  });
  expect(mockShared.size).toBe(0);
  expect(appStorage.multiSet).toHaveBeenCalledTimes(1);
});

it('preserves both copies on disagreement instead of overwriting recovery data', async () => {
  installPreview(fundingKey);
  mockShared.set(fundingKey, 'different record');
  await expect(nativeEarnStorage.getItem(fundingKey)).rejects.toThrow(
    'Earn preview storage data mismatch',
  );
  expect(appStorage.multiSet).not.toHaveBeenCalled();
  expect(syncNativeStorageMMKV).not.toHaveBeenCalled();
  expect(mockShared.get(fundingKey)).toBe('different record');
  expect(mockPreview.get(fundingKey)).toBe(source);
});

it('does not open the retired file for masked or standalone runtime access', async () => {
  installPreview();
  mockMasked = true;
  await expect(nativeEarnStorage.getItem(key)).resolves.toBeNull();
  await nativeEarnStorage.setItem(key, 'hidden');
  await nativeEarnStorage.removeItem(key);
  expect(existsMMKV).not.toHaveBeenCalled();
  expect(callNativeStorage).not.toHaveBeenCalled();

  mockMasked = false;
  mockNativeBackground = false;
  await expect(nativeEarnStorage.getItem(key)).rejects.toThrow(
    'Earn storage requires Native background',
  );
  mockSplitRuntime = false;
  expect(getNativeEarnStorage()).toBeUndefined();
  await expect(resetNativeEarnStorageForAppReset()).resolves.toBeUndefined();
  expect(mockPreview.get(key)).toBe(source);
});

it('erases retired data during App Reset without importing it', async () => {
  installPreview();
  await expect(resetNativeEarnStorageForAppReset()).rejects.toThrow(
    'Earn storage reset requires App Reset',
  );
  mockMasked = true;
  resetUtils.startResetting();
  await resetNativeEarnStorageForAppReset();
  expect(appStorage.multiSet).not.toHaveBeenCalled();
  expect(mockPreview.size).toBe(0);
  expect(syncNativeStorageMMKV).toHaveBeenCalledWith('onekey-earn-storage-v1');
  mockMasked = false;
  await expect(nativeEarnStorage.setItem(key, 'race')).rejects.toThrow(
    'Cannot perform operation while resetting',
  );
  resetUtils.endResetting();
  await expect(nativeEarnStorage.getItem(key)).resolves.toBeNull();
});
