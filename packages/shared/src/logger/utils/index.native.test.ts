import { NativeLogger } from '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger';
import RNFS from '@onekeyhq/shared/src/modules3rdParty/react-native-fs';
import { zip } from '@onekeyhq/shared/src/modules3rdParty/react-native-zip-archive';

import utils from './index.native';

jest.mock('expo-device', () => ({}));
jest.mock('react-native', () => ({ NativeModules: {} }));
jest.mock('@onekeyhq/shared/src/errors', () => ({ OneKeyLocalError: Error }));
jest.mock('@onekeyhq/shared/src/modules/DualScreenInfo', () => ({
  isDualScreenDevice: () => false,
  isRawSpanning: () => false,
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger',
  () => ({
    LogLevel: { Info: 1 },
    NativeLogger: { getLogDirectory: () => '/native-logs', write: jest.fn() },
  }),
);
jest.mock('@onekeyhq/shared/src/modules3rdParty/react-native-fs', () => ({
  __esModule: true,
  default: {
    CachesDirectoryPath: '/cache',
    TemporaryDirectoryPath: '/tmp',
    exists: jest.fn(),
    mkdir: jest.fn(),
    unlink: jest.fn(),
    moveFile: jest.fn(),
    readDir: jest.fn(),
    stat: jest.fn(),
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/react-native-zip-archive',
  () => ({
    zip: jest.fn(),
  }),
);
jest.mock('../../platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: true, isNativeIOS: false, isDev: false },
}));

type IEntry = { isDirectory: boolean; mtime: Date };
const root = '/cache/logs_zip';
const entries = new Map<string, IEntry>();
const mockNativeLogger = NativeLogger as unknown as {
  write: jest.Mock<void, [number, string]>;
};
const mockFs = RNFS as unknown as {
  exists: jest.Mock;
  mkdir: jest.Mock;
  unlink: jest.Mock;
  moveFile: jest.Mock;
  readDir: jest.Mock;
  stat: jest.Mock;
};

const directory = (path: string, mtime = new Date()) =>
  entries.set(path, { isDirectory: true, mtime });
const file = (path: string, mtime = new Date()) =>
  entries.set(path, { isDirectory: false, mtime });

beforeEach(() => {
  jest.clearAllMocks();
  entries.clear();
  directory(root);
  directory('/native-logs');
  file('/native-logs/raw.log');
  mockFs.exists.mockImplementation(async (path: string) => entries.has(path));
  mockFs.mkdir.mockImplementation(async (path: string) => {
    directory(path);
  });
  mockFs.unlink.mockImplementation(async (path: string) => {
    for (const entry of entries.keys()) {
      if (entry === path || entry.startsWith(`${path}/`)) entries.delete(entry);
    }
  });
  mockFs.stat.mockImplementation(async (path: string) => entries.get(path));
  mockFs.readDir.mockImplementation(async (path: string) =>
    Array.from(entries.entries())
      .filter(([entry]) => {
        const relative = entry.slice(path.length + 1);
        return entry.startsWith(`${path}/`) && !relative.includes('/');
      })
      .map(([entry, info]) => ({
        path: entry,
        name: entry.split('/').pop(),
        mtime: info.mtime,
        isFile: () => !info.isDirectory,
        isDirectory: () => info.isDirectory,
      })),
  );
  jest.mocked(zip).mockImplementation(async (_source, destination) => {
    file(destination);
    return destination;
  });
  mockFs.moveFile.mockImplementation(
    async (source: string, destination: string) => {
      file(destination);
      entries.delete(source);
    },
  );
});

const normalize = (path: string) => path.replace(/^file:\/\//, '');

test('overlapping same-name log exports own distinct archives and cleanup is isolated', async () => {
  const [upload, share] = await Promise.all([
    utils.getLogFilePath('onekey_logs'),
    utils.getLogFilePath('onekey_logs'),
  ]);

  expect(upload).not.toEqual(share);
  expect(upload.endsWith('/onekey_logs.zip')).toBe(true);
  expect(share.endsWith('/onekey_logs.zip')).toBe(true);
  expect(entries.has(normalize(upload))).toBe(true);
  expect(entries.has(normalize(share))).toBe(true);

  await utils.removeLogFilePath(share);

  expect(entries.has(normalize(share))).toBe(false);
  expect(entries.has(normalize(share).split('/').slice(0, -1).join('/'))).toBe(
    false,
  );
  expect(entries.has(normalize(upload))).toBe(true);
});

test('next-launch cleanup removes only old owned archives, including legacy ZIPs', async () => {
  const oldTime = new Date('2000-01-01T00:00:00Z');
  const old = `${root}/log-11111111111141118111111111111111`;
  const unrelated = `${root}/unrelated`;
  directory(old, oldTime);
  file(`${old}/onekey_logs.zip`, oldTime);
  file(`${root}/legacy.zip`, oldTime);
  directory(unrelated, oldTime);
  file(`${unrelated}/keep.zip`, oldTime);
  const fresh = normalize(await utils.getLogFilePath('onekey_logs'));

  await utils.cleanupLogArchives(Date.parse('2001-01-01T00:00:00Z'));

  expect(entries.has(old)).toBe(false);
  expect(entries.has(`${root}/legacy.zip`)).toBe(false);
  expect(entries.has(`${unrelated}/keep.zip`)).toBe(true);
  expect(entries.has(fresh)).toBe(true);
});

test('raw fallback stays available when an individual archive generation fails', async () => {
  jest.mocked(zip).mockRejectedValueOnce(new Error('Synthetic zip failure'));
  const raw = await utils.getLogFilePath('onekey_logs');

  expect(raw).toBe('file:///native-logs/raw.log');
  expect(
    Array.from(entries.keys()).some((path) => path.startsWith(`${root}/log-`)),
  ).toBe(false);
  await utils.removeLogFilePath(raw);
  expect(entries.has('/native-logs/raw.log')).toBe(true);
});

test('cleanup reports a native unlink that resolves without removing the owned archive', async () => {
  const archive = await utils.getLogFilePath('onekey_logs');
  mockFs.unlink.mockResolvedValueOnce(undefined);

  await expect(utils.removeLogFilePath(archive)).rejects.toThrow(
    'Failed to remove native log archive',
  );
  expect(entries.has(normalize(archive))).toBe(true);
});

test('failed ZIP creation reports fallback and any cleanup failure without a source path', async () => {
  jest.mocked(zip).mockRejectedValueOnce(new Error('Synthetic ZIP error'));
  mockFs.unlink.mockResolvedValueOnce(undefined);

  await expect(utils.getLogFilePath('onekey_logs')).resolves.toBe(
    'file:///native-logs/raw.log',
  );

  expect(
    mockNativeLogger.write.mock.calls.map(([, message]) => message),
  ).toEqual([
    '[Log Export] Temporary archive cleanup failed',
    '[Log Export] ZIP creation failed; falling back to latest log file',
  ]);
});
