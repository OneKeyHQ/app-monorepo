import * as FileSystem from 'expo-file-system/legacy';

import Sharing from '../modules3rdParty/sharing';

import csvExporterUtils from './csvExporterUtils';
import { generateUUID } from './miscUtils';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => {}),
  writeAsStringAsync: jest.fn(async () => {}),
  deleteAsync: jest.fn(async () => {}),
}));
jest.mock('../logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));
jest.mock('../modules3rdParty/sharing', () => ({
  __esModule: true,
  default: {
    isAvailableAsync: jest.fn(async () => true),
    shareAsync: jest.fn(async () => {}),
  },
}));
jest.mock('../platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('./miscUtils', () => ({
  generateUUID: jest.fn(() => 'export-id'),
}));

const directory = 'file:///cache/onekey-csv-export-id/';

beforeEach(() => {
  jest.clearAllMocks();
});

it('hands native CSV exports to the platform sharing module and then cleans up', async () => {
  jest.mocked(Sharing.shareAsync).mockImplementationOnce(async () => {
    expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
  });

  await expect(
    csvExporterUtils.exportCSV([{ address: 'test-address' }], 'addresses.csv'),
  ).resolves.toBe(true);
  expect(FileSystem.makeDirectoryAsync).toHaveBeenCalledWith(directory);
  expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
    `${directory}addresses.csv`,
    'address\ntest-address',
  );
  expect(Sharing.shareAsync).toHaveBeenCalledWith(`${directory}addresses.csv`, {
    mimeType: 'text/csv',
    UTI: 'public.comma-separated-values-text',
  });
  expect(FileSystem.deleteAsync).toHaveBeenCalledWith(directory, {
    idempotent: true,
  });
});

it('does not create a temporary CSV when native sharing is unavailable', async () => {
  jest.mocked(Sharing.isAvailableAsync).mockResolvedValueOnce(false);

  await expect(
    csvExporterUtils.exportCSV('address\ntest-address', 'addresses.csv', true),
  ).resolves.toBe(false);
  expect(FileSystem.makeDirectoryAsync).not.toHaveBeenCalled();
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
  expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
});

it('reports a rejected native share handoff as an export failure and cleans up', async () => {
  jest
    .mocked(Sharing.shareAsync)
    .mockRejectedValueOnce(new Error('Share failed'));

  await expect(
    csvExporterUtils.exportCSV('address\ntest-address', 'addresses.csv', true),
  ).resolves.toBe(false);
  expect(FileSystem.deleteAsync).toHaveBeenCalledWith(directory, {
    idempotent: true,
  });
});

it('gives concurrent same-name exports independent temporary directories', async () => {
  jest
    .mocked(generateUUID)
    .mockReturnValueOnce('first-export')
    .mockReturnValueOnce('second-export');

  await expect(
    Promise.all([
      csvExporterUtils.exportCSV('first', 'data.csv', true),
      csvExporterUtils.exportCSV('second', 'data.csv', true),
    ]),
  ).resolves.toEqual([true, true]);
  expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
    'file:///cache/onekey-csv-first-export/data.csv',
    'first',
  );
  expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
    'file:///cache/onekey-csv-second-export/data.csv',
    'second',
  );
  expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
    'file:///cache/onekey-csv-first-export/',
    { idempotent: true },
  );
  expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
    'file:///cache/onekey-csv-second-export/',
    { idempotent: true },
  );
});

it('keeps a server-provided filename inside the owned directory', async () => {
  await expect(
    csvExporterUtils.exportCSV('data', '../wallet name.csv', true),
  ).resolves.toBe(true);
  expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
    `${directory}.._wallet%20name.csv`,
    'data',
  );
});

it('does not delete a directory if creation failed', async () => {
  jest
    .mocked(FileSystem.makeDirectoryAsync)
    .mockRejectedValueOnce(new Error('Failed to create temporary directory'));

  await expect(
    csvExporterUtils.exportCSV('data', 'data.csv', true),
  ).resolves.toBe(false);
  expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
});
