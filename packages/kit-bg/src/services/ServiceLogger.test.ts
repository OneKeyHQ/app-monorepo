import 'fake-indexeddb/auto';
import { unzipSync } from 'fflate';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { beginAppResetSummary, saveAppResetSummary } from './appResetState';
import { BrowserLogStore } from './logger/BrowserLogStore';
import ServiceLogger from './ServiceLogger';

import type { IBrowserLogDatabase } from './logger/BrowserLogDatabase';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./logger/logReset', () => ({
  notifyLogReset: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/logger/utils', () => ({
  __esModule: true,
  default: {
    flushPendingRepeat: jest.fn().mockResolvedValue(undefined),
  },
}));

// Loading the archive code on web looks for a request that still hangs.
beforeAll(() => {
  (globalThis as { document?: unknown }).document = {
    querySelector: () => null,
  };
});

afterAll(() => {
  delete (globalThis as { document?: unknown }).document;
});

function createInMemoryLogDatabase(): IBrowserLogDatabase & {
  lines: string[];
  closedWithClear?: boolean;
} {
  const db = {
    lines: [] as string[],
    closedWithClear: undefined as boolean | undefined,
    async append(messages: string[]) {
      db.lines.push(...messages);
    },
    async snapshot() {
      return new Blob([db.lines.join('')], { type: 'text/plain' });
    },
    async close(clear = false) {
      db.closedWithClear = clear;
      if (clear) db.lines = [];
    },
  };
  return db;
}

async function exportText(service: ServiceLogger) {
  const started = await service.beginLogExport({ scope: 'recent' });
  const chunks: Buffer[] = [];
  let offset = 0;
  while (offset < started.sizeBytes) {
    const page = await service.readLogExportPage({ id: started.id, offset });
    chunks.push(Buffer.from(page.data, 'base64'));
    offset = page.nextOffset;
  }
  await service.closeLogExport({ id: started.id });
  const files = unzipSync(new Uint8Array(Buffer.concat(chunks)));
  return Buffer.from(files['OneKeyLogs.txt']).toString('utf8');
}

describe('ServiceLogger export redaction', () => {
  const secret = `0x${'5e'.repeat(32)}`;
  const line = `restore key ${secret} for 0x${'c'.repeat(40)}`;
  const redacted = `restore key [REDACTED] for 0x${'c'.repeat(40)}`;

  it('redacts a normal export', async () => {
    const service = new ServiceLogger({ backgroundApi: {} });
    (service as unknown as { persistentLogs: BrowserLogStore }).persistentLogs =
      new BrowserLogStore(createInMemoryLogDatabase());
    await service.addMsg(`${line}\r\n`);

    const content = await exportText(service);
    expect(content).toContain(redacted);
    expect(content).not.toContain(secret);
  });

  it('redacts the diagnostics exported after a failed reset', async () => {
    const service = new ServiceLogger({ backgroundApi: {} });
    (service as unknown as { persistentLogs: BrowserLogStore }).persistentLogs =
      new BrowserLogStore(createInMemoryLogDatabase());
    await service.stopPersistenceForReset(true);
    await service.addMsg(`${line}\r\n`);
    service.markResetFailed();

    const content = await exportText(service);
    expect(content).toContain(redacted);
    expect(content).not.toContain(secret);
  });

  it('fails the export when the archive code cannot be loaded', async () => {
    const service = new ServiceLogger({ backgroundApi: {} });
    (service as unknown as { persistentLogs: BrowserLogStore }).persistentLogs =
      new BrowserLogStore(createInMemoryLogDatabase());
    await service.addMsg(`${line}\r\n`);

    jest.doMock('./logger/createLogArchive', () => {
      throw new OneKeyLocalError('Loading chunk failed');
    });
    try {
      await expect(service.beginLogExport()).rejects.toThrow(
        'Loading chunk failed',
      );
    } finally {
      jest.dontMock('./logger/createLogArchive');
    }

    expect(await exportText(service)).toContain(redacted);
  });
});

describe('ServiceLogger archive code on web', () => {
  type IArchiveModule = typeof import('./logger/createLogArchive');
  const actual = jest.requireActual<IArchiveModule>(
    './logger/createLogArchive',
  );
  // Each import waits here, like a request without an answer.
  let imports: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const createLogArchive = jest.fn(actual.createLogArchive);

  const createService = async () => {
    const service = new ServiceLogger({ backgroundApi: {} });
    const store = new BrowserLogStore(createInMemoryLogDatabase());
    (service as unknown as { persistentLogs: BrowserLogStore }).persistentLogs =
      store;
    await service.addMsg('a line\r\n');
    return { service, store };
  };
  const importsStarted = async (count: number) => {
    for (let i = 0; i < 50 && imports.length < count; i += 1)
      await jest.advanceTimersByTimeAsync(0);
    expect(imports).toHaveLength(count);
  };

  beforeEach(() => {
    imports = [];
    createLogArchive.mockClear();
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.doMock('./logger/createLogArchive', () => ({
      __esModule: true,
      // Awaited by each import, so that each one can be left without an answer.
      // oxlint-disable-next-line unicorn/no-thenable
      then: (
        resolve: (module: unknown) => void,
        reject: (error: Error) => void,
      ) => {
        imports.push({ resolve: () => resolve({ createLogArchive }), reject });
      },
    }));
  });

  afterEach(() => {
    jest.dontMock('./logger/createLogArchive');
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('fails after 30 seconds, ignores the late load and loads again', async () => {
    const { service, store } = await createService();
    const snapshot = jest.spyOn(store, 'snapshot');
    const failed = jest.fn();
    const first = service.beginLogExport().catch(failed);
    await importsStarted(1);
    await jest.advanceTimersByTimeAsync(29_999);
    expect(failed).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    await first;
    expect(failed.mock.calls[0][0]).toMatchObject({
      name: 'LogArchiveLoadError',
    });

    imports[0].resolve();
    await jest.advanceTimersByTimeAsync(1000);
    expect(snapshot).not.toHaveBeenCalled();
    expect(createLogArchive).not.toHaveBeenCalled();

    const second = service.beginLogExport();
    await importsStarted(2);
    imports[1].resolve();
    expect((await second).sizeBytes).toBeGreaterThan(0);
  });

  it('does not count the time to collect the logs', async () => {
    const { service, store } = await createService();
    let finish: (logs: Blob) => void = () => undefined;
    const snapshot = jest.spyOn(store, 'snapshot').mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const exporting = service.beginLogExport();
    await importsStarted(1);
    imports[0].resolve();
    while (!snapshot.mock.calls.length) await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(60_000);
    finish(new Blob(['a line\r\n']));
    expect((await exporting).sizeBytes).toBeGreaterThan(0);
  });

  it('exports nothing when it is cancelled before the code arrives', async () => {
    const { service } = await createService();
    const exporting = service.beginLogExport().catch((error: Error) => error);
    await importsStarted(1);
    service.beginResetAttempt();
    imports[0].resolve();
    expect(await exporting).toMatchObject({ message: 'Log export cancelled' });
  });

  it('names a failed load', async () => {
    const { service } = await createService();
    const exporting = service.beginLogExport().catch((error: Error) => error);
    await importsStarted(1);
    imports[0].reject(new OneKeyLocalError('Loading chunk 1 failed'));
    expect(await exporting).toMatchObject({
      name: 'LogArchiveLoadError',
      message: 'Loading chunk 1 failed',
    });
  });
});

describe('ServiceLogger reset diagnostic export', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('blocks export during reset and exports post-reset diagnostics and the summary after failure', async () => {
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.replaceProperty(platformEnv, 'isDesktop', false);
    const database = createInMemoryLogDatabase();
    const service = new ServiceLogger({ backgroundApi: {} });
    (service as unknown as { persistentLogs: BrowserLogStore }).persistentLogs =
      new BrowserLogStore(database);

    await service.addMsg('pre-reset secret wallet log\r\n');
    await service.stopPersistenceForReset(true);
    expect(database.closedWithClear).toBe(true);

    await service.addMsg(
      'setting.page.appResetStage stage=otherIndexedDBs event=blocked detail=workbox-expiration\r\n',
    );
    await service.addMsg(
      'setting.page.appResetStage stage=otherIndexedDBs event=timeout\r\n',
    );

    await expect(service.beginLogExport({ scope: 'recent' })).rejects.toThrow(
      'Log export unavailable during app reset',
    );

    const recordSummary = beginAppResetSummary();
    recordSummary('walletDatabase', 'timeout', 15_000);
    await saveAppResetSummary('reset-failed');
    service.markResetFailed();

    const started = await service.beginLogExport({ scope: 'recent' });
    const chunks: Uint8Array[] = [];
    let offset = 0;
    try {
      while (offset < started.sizeBytes) {
        const page = await service.readLogExportPage({
          id: started.id,
          offset,
        });
        const bytes = Buffer.from(page.data, 'base64');
        chunks.push(bytes);
        if (page.nextOffset <= offset) break;
        offset = page.nextOffset;
      }
    } finally {
      await service.closeLogExport({ id: started.id });
    }

    const archive = new Uint8Array(Buffer.concat(chunks));
    const files = unzipSync(archive);
    const content = Buffer.from(files['OneKeyLogs.txt']).toString('utf8');

    expect(content).not.toContain('pre-reset secret wallet log');
    expect(content).toContain('stage=otherIndexedDBs event=blocked');
    expect(content).toContain('stage=otherIndexedDBs event=timeout');
    expect(content).toContain('[Last Reset App summary]');
    expect(content).toContain('"outcome":"reset-failed"');
    expect(content).toContain('"stage":"walletDatabase","result":"timeout"');

    service.beginResetAttempt();
    await expect(service.beginLogExport({ scope: 'recent' })).rejects.toThrow(
      'Log export unavailable during app reset',
    );
  });

  it('blocks new and existing exports immediately on beginResetAttempt and closes active sessions on retry', async () => {
    const database = createInMemoryLogDatabase();
    const service = new ServiceLogger({ backgroundApi: {} });
    (service as unknown as { persistentLogs: BrowserLogStore }).persistentLogs =
      new BrowserLogStore(database);

    await service.addMsg('before-reset\r\n');
    const activeBeforeReset = await service.beginLogExport({ scope: 'recent' });

    service.beginResetAttempt();
    await expect(service.beginLogExport({ scope: 'recent' })).rejects.toThrow(
      'Log export unavailable during app reset',
    );
    await expect(
      service.readLogExportPage({ id: activeBeforeReset.id, offset: 0 }),
    ).rejects.toThrow('Log export expired');

    await service.stopPersistenceForReset(true);
    await service.addMsg('reset failure detail\r\n');
    service.markResetFailed();

    const activeDiagnostic = await service.beginLogExport({ scope: 'recent' });
    service.beginResetAttempt();
    await expect(
      service.readLogExportPage({ id: activeDiagnostic.id, offset: 0 }),
    ).rejects.toThrow('Log export expired');
  });

  it('keeps sibling tabs stopped by broadcast in discard mode even if markResetFailed is called', async () => {
    const database = createInMemoryLogDatabase();
    const service = new ServiceLogger({ backgroundApi: {} });
    (service as unknown as { persistentLogs: BrowserLogStore }).persistentLogs =
      new BrowserLogStore(database);

    await service.stopPersistenceForReset(false);
    await service.addMsg('delayed pre-reset log in sibling tab\r\n');
    service.markResetFailed();

    await expect(service.beginLogExport({ scope: 'recent' })).rejects.toThrow(
      'Log export unavailable during app reset',
    );
  });
});
