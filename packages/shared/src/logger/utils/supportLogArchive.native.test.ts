import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import AdmZip from 'adm-zip';

let mockCacheDir: string;
let mockLogFile: string;
const mockZip = jest.fn<Promise<string>, [string, string]>();

jest.mock('expo-device', () => ({}));
jest.mock('react-native', () => ({ NativeModules: {} }));
jest.mock('@onekeyhq/shared/src/errors', () => ({ OneKeyLocalError: Error }));
jest.mock('@onekeyhq/shared/src/modules/DualScreenInfo', () => ({}));
jest.mock('../../platformEnv', () => ({ __esModule: true, default: {} }));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger',
  () => ({
    NativeLogger: {
      getLogDirectory: () => mockCacheDir,
      getLogFilePaths: async () => [mockLogFile],
    },
  }),
);
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/react-native-zip-archive',
  () => ({
    zip: (source: string, destination: string) => mockZip(source, destination),
  }),
);
jest.mock('@onekeyhq/shared/src/modules3rdParty/react-native-fs', () => {
  const nativeFs =
    jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
  return {
    __esModule: true,
    default: {
      get CachesDirectoryPath() {
        return mockCacheDir;
      },
      exists: async (filePath: string) => {
        try {
          await nativeFs.access(filePath);
          return true;
        } catch {
          return false;
        }
      },
      mkdir: async (filePath: string) =>
        nativeFs.mkdir(filePath, { recursive: true }),
      unlink: async (filePath: string) =>
        nativeFs.rm(filePath, { recursive: true }),
      stat: nativeFs.stat,
      writeFile: nativeFs.writeFile,
      appendFile: nativeFs.appendFile,
      moveFile: nativeFs.rename,
      read: async (filePath: string, length: number, offset: number) => {
        const file = await nativeFs.open(filePath);
        try {
          const buffer = Buffer.alloc(length);
          const { bytesRead } = await file.read(buffer, 0, length, offset);
          return buffer.subarray(0, bytesRead).toString('base64');
        } finally {
          await file.close();
        }
      },
    },
  };
});

beforeAll(async () => {
  mockCacheDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'onekey-support-logs-'),
  );
  mockLogFile = path.join(mockCacheDir, 'app-latest.log');
  await fs.writeFile(
    mockLogFile,
    `12:00:00 | ERROR : hardware => device => info : arbitrary credential\n` +
      `12:00:01 | WARN : customScope => scene => event : ${'payload'.repeat(
        20_000,
      )}\n12:00:02 | INFO : setting => device => info : private text\n`,
  );
});

afterAll(async () => {
  await fs.rm(mockCacheDir, { recursive: true, force: true });
});

it('archives only the filtered native files and never falls back to a raw log', async () => {
  mockZip.mockImplementationOnce(async (source, destination) => {
    const zip = new AdmZip();
    zip.addLocalFolder(source);
    zip.writeZip(destination);
    return destination;
  });
  const { default: loggerUtils } = await import('./index.native');
  const archive = await loggerUtils.getLogFilePath('support', true);
  const zip = new AdmZip(archive);
  expect(zip.getEntries().map((entry) => entry.entryName)).toEqual([
    'events-1.log',
  ]);
  expect(zip.readAsText('events-1.log')).toBe(
    '12:00:00 | ERROR | hardware\n12:00:01 | WARN | app\n12:00:02 | INFO | setting\n',
  );
  mockZip.mockRejectedValueOnce(new Error('archive failed'));
  await expect(
    loggerUtils.getLogFilePath('support-failed', true),
  ).rejects.toThrow('Failed to generate support log archive');
  expect(await fs.readdir(path.dirname(archive))).toEqual(['support.zip']);
});
