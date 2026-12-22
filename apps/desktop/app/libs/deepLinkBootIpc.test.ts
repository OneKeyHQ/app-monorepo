import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { ipcMessageKeys } from '../config';

import { registerDeepLinkBootIpc } from './deepLinkBootIpc';
import { createDeepLinkHandler } from './deepLinkHandler';
import {
  createMainWindowSenderTrustPredicate,
  createShellDocumentTrustState,
  installMainWindowShellNavigationHandlers,
} from './mainWindowShellTrust';

import type { ILogDeepLinkDiagnostic } from './deepLinkBootIpc';
import type { IDesktopDeepLinkDelivery } from './deepLinkHandler';
import type { BrowserWindow, WebContents } from 'electron';

const shellUrl = 'file:///opt/onekey/index.html';
const link = 'onekey-wallet://test';

function setup(logDiagnostic?: ILogDeepLinkDiagnostic) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const ipc = Object.assign(new EventEmitter(), {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  });
  const sendToFrame = jest.fn<void, unknown[]>();
  const senderFrame = { url: shellUrl, send: sendToFrame };
  const send = jest.fn<void, [string, IDesktopDeepLinkDelivery]>();
  let destroyed = false;
  const contents = Object.assign(new EventEmitter(), {
    id: 1,
    ipc,
    mainFrame: senderFrame,
    send,
    isDestroyed: () => destroyed,
  });
  const window = { webContents: contents };
  let currentWindow: typeof window | undefined = window;
  const state = createShellDocumentTrustState();
  state.selectedShellDocumentCommitted = true;
  const isTrusted = createMainWindowSenderTrustPredicate({
    state,
    getSafelyMainWindow: () =>
      currentWindow as unknown as BrowserWindow | undefined,
    getSafelyBrowserWindow: () => undefined,
    getAppShellUrl: () => shellUrl,
    isDevServer: false,
  });
  const logger = {
    info: jest.fn<void, unknown[]>(),
    warn: jest.fn<void, unknown[]>(),
    error: jest.fn<void, unknown[]>(),
  };
  let ready = false;
  let documentId: number | undefined = 2;
  const setResetPromptWaiting = jest.fn();
  installMainWindowShellNavigationHandlers({
    browserWindow: window as unknown as BrowserWindow,
    state,
    getAppShellUrl: () => shellUrl,
    isDevServer: false,
    getSafelyBrowserWindow: () => undefined,
    logger,
    onMainDocumentNavigation: () => {
      documentId = undefined;
      ready = false;
    },
  });
  const deepLinks = createDeepLinkHandler({
    logger,
    getReadyWindow: () => (ready ? window : undefined),
    showMainWindow: jest.fn(),
  });
  registerDeepLinkBootIpc({
    contents: contents as unknown as WebContents,
    isTrustedSender: (event) =>
      !event.sender.isDestroyed() &&
      Boolean(
        isTrusted(event.sender.id, event.senderFrame, event.sender.mainFrame),
      ),
    getDocumentId: () => documentId,
    isOta: true,
    setResetPromptWaiting,
    isDeliveryReady: () => ready,
    setDeliveryReady: () => {
      ready = true;
    },
    deepLinks,
    logDiagnostic:
      logDiagnostic ??
      ((level, details) =>
        logger[level]('[DeepLink] Startup diagnostic', details)),
  });
  const sender = { sender: contents, senderFrame };
  return {
    sender,
    state,
    logger,
    send,
    sendToFrame,
    setResetPromptWaiting,
    deepLinks,
    startNavigation: () =>
      contents.emit('did-start-navigation', {
        url: shellUrl,
        isMainFrame: true,
        isSameDocument: false,
      }),
    commitNavigation: () => {
      contents.mainFrame = { url: shellUrl, send: sendToFrame };
      contents.emit('did-navigate', {}, shellUrl);
      return { sender: contents, senderFrame: contents.mainFrame };
    },
    retire: () => {
      currentWindow = undefined;
    },
    destroy: () => {
      destroyed = true;
      contents.emit('destroyed');
    },
    reload: () => {
      documentId = (documentId ?? 0) + 1;
      ready = false;
      deepLinks.resetWindowDocument(contents.id);
    },
    invoke: (channel: string, doc: number, ...args: unknown[]) =>
      handlers.get(channel)?.(sender, doc, ...args),
    emit: (channel: string, event: unknown, ...args: unknown[]) =>
      ipc.emit(channel, event, ...args),
  };
}

const {
  BOOT_DEEP_LINKS_READY: handshake,
  BOOT_DEEP_LINKS_ACCEPTED: accept,
  BOOT_DEEP_LINKS_RESET: reset,
  BOOT_DEEP_LINK_DIAGNOSTIC: diagnostic,
  BOOT_RESET_DOCUMENT_WAIT_TIMEOUT: documentWaitTimeout,
  BOOT_DOCUMENT_REQUEST: requestDocument,
  BOOT_DOCUMENT_READY: documentReady,
  BOOT_RESET_PROMPT_WAITING: promptWaiting,
} = ipcMessageKeys;

it('replays only the assigned document to its trusted frame without changing delivery or prompt state', () => {
  const {
    commitNavigation,
    deepLinks,
    emit,
    reload,
    send,
    sendToFrame,
    sender,
    setResetPromptWaiting,
    startNavigation,
  } = setup();
  deepLinks.handleDeepLinkUrl(null, link);
  const cutoff = deepLinks.beginAppReset('reset-fixture');
  emit(requestDocument, { ...sender, senderFrame: { ...sender.senderFrame } });
  emit(requestDocument, { ...sender, sender: { id: 5 } });
  emit(requestDocument, sender, 2);
  expect(sendToFrame).not.toHaveBeenCalled();

  emit(requestDocument, sender);
  expect(sendToFrame.mock.calls).toEqual([
    [documentReady, 2, true, 'reset-fixture', cutoff],
  ]);
  expect(send).not.toHaveBeenCalled();
  expect(setResetPromptWaiting).not.toHaveBeenCalled();

  startNavigation();
  const current = commitNavigation();
  emit(requestDocument, current);
  reload();
  emit(requestDocument, sender);
  emit(promptWaiting, sender, 1, true);
  emit(promptWaiting, current, 2, true);
  expect(sendToFrame).toHaveBeenCalledTimes(1);
  expect(setResetPromptWaiting).not.toHaveBeenCalled();

  emit(requestDocument, current);
  expect(sendToFrame).toHaveBeenLastCalledWith(
    documentReady,
    1,
    true,
    'reset-fixture',
    cutoff,
  );
  emit(promptWaiting, current, 1, true);
  expect(setResetPromptWaiting.mock.calls).toEqual([[1, true]]);
});

it('logs a fixed document wait timeout once per trusted committed wallet document', () => {
  jest.useFakeTimers();
  try {
    const {
      commitNavigation,
      deepLinks,
      emit,
      logger,
      send,
      sender,
      state,
      startNavigation,
    } = setup();
    emit(documentWaitTimeout, { ...sender, sender: { id: 5 } });
    emit(documentWaitTimeout, { ...sender, senderFrame: { url: shellUrl } });
    emit(documentWaitTimeout, { ...sender, senderFrame: null });
    emit(documentWaitTimeout, sender, {
      url: link,
      operationId: 'private-fixture',
    });
    state.selectedShellDocumentCommitted = false;
    emit(documentWaitTimeout, sender);
    expect(logger.warn).not.toHaveBeenCalled();

    state.selectedShellDocumentCommitted = true;
    emit(documentWaitTimeout, sender);
    jest.advanceTimersByTime(60_000);
    emit(documentWaitTimeout, sender);
    startNavigation();
    emit(documentWaitTimeout, sender);
    const currentSender = commitNavigation();
    emit(documentWaitTimeout, sender);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    emit(documentWaitTimeout, currentSender);
    expect(logger.warn.mock.calls).toEqual(
      Array<unknown[]>(2).fill([
        '[DeepLink] Startup diagnostic',
        {
          check: 'reset-begin',
          stage: 'document-connect',
          reason: 'timeout',
          fallback: 'delivery-blocked',
        },
      ]),
    );
    expect(deepLinks.getResetOperationId()).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it.each(['destroy', 'retire'] as const)(
  'rejects a document wait timeout after %s',
  (invalidate) => {
    const fixture = setup();
    fixture[invalidate]();
    fixture.emit(documentWaitTimeout, fixture.sender);
    expect(fixture.logger.warn).not.toHaveBeenCalled();
  },
);

it('contains a synchronous document wait logging failure and bounds repeat attempts', () => {
  const { emit, logger, sender } = setup();
  logger.warn.mockImplementationOnce(() => {
    throw new TypeError('Log transport unavailable');
  });
  expect(() => emit(documentWaitTimeout, sender)).not.toThrow();
  emit(documentWaitTimeout, sender);
  expect(logger.warn).toHaveBeenCalledTimes(1);
});

it('rejects the pre-connection diagnostic after the document has handshaken', () => {
  const { emit, invoke, logger, sender } = setup();
  expect(invoke(handshake, 2, null)).toBe(0);
  emit(documentWaitTimeout, sender);
  expect(logger.warn).not.toHaveBeenCalled();
});

it('returns the handshake receipt after a lost reply and delivers a queued link once after acceptance', () => {
  const { invoke, emit, sender, send, deepLinks } = setup();
  deepLinks.handleDeepLinkUrl(null, link);
  emit(accept, sender, 2);
  expect(send).not.toHaveBeenCalled();
  expect(invoke(handshake, 2, null)).toBe(0);
  expect(invoke(handshake, 2, null)).toBe(0);
  expect(send).not.toHaveBeenCalled();
  emit(accept, sender, 2);
  emit(accept, sender, 2);
  expect(send.mock.calls).toEqual([
    [
      ipcMessageKeys.EVENT_OPEN_URL,
      expect.objectContaining({ url: link, deliveryId: 1 }),
    ],
  ]);
});

it('hands active isolation to the new document and rejects stale releases without discarding new links', () => {
  const { invoke, emit, sender, send, deepLinks, reload } = setup();
  deepLinks.handleDeepLinkUrl(null, link);
  expect(invoke(handshake, 2, 'current-fixture')).toBe(0);
  emit(accept, sender, 2);
  reload();
  expect(invoke(reset, 2, 'current-fixture', false)).toBeUndefined();
  expect(invoke(handshake, 2, 'older-fixture')).toBeUndefined();
  emit(accept, sender, 2);
  expect(deepLinks.getResetOperationId()).toBe('current-fixture');
  expect(invoke(handshake, 3, null)).toBe(0);
  emit(accept, sender, 3);
  expect(invoke(reset, 3, 'older-fixture', false)).toBe('superseded');
  deepLinks.handleDeepLinkUrl(null, link);
  expect(send).not.toHaveBeenCalled();
  expect(invoke(reset, 3, 'current-fixture', false)).toBe(0);
  deepLinks.handleDeepLinkUrl(null, link);
  expect(invoke(reset, 3, 'current-fixture', false)).toBe(0);
  expect(invoke(handshake, 3, 'current-fixture')).toBe(0);
  emit(accept, sender, 3);
  expect(deepLinks.getResetOperationId()).toBeUndefined();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][1].deliveryId).toBe(1);
  deepLinks.acknowledge(1, 1, 'completed', true);
  reload();
  expect(invoke(handshake, 4, null)).toBe(0);
  emit(accept, sender, 4);
  expect(send).toHaveBeenCalledTimes(1);
});

it('applies a reset marker discovered while the document is retrying its handshake', () => {
  const { invoke, emit, sender, send, deepLinks } = setup();
  deepLinks.handleDeepLinkUrl(null, link);
  expect(invoke(handshake, 2, null)).toBe(0);
  expect(invoke(handshake, 2, 'reset-fixture')).toBe(0);
  emit(accept, sender, 2);
  expect(deepLinks.getResetOperationId()).toBe('reset-fixture');
  expect(invoke(reset, 2, 'reset-fixture', false)).toBe(0);
  expect(send).not.toHaveBeenCalled();
  deepLinks.handleDeepLinkUrl(null, link);
  expect(send).toHaveBeenCalledTimes(1);
});

it('logs only fixed diagnostic values from the current trusted document and limits repeats', () => {
  const { emit, invoke, sender, state, logger, reload } = setup();
  const failure = ['startup', 'marker-read', 'failed'];
  const extra = { url: link, operationId: 'private-marker-fixture' };
  emit(diagnostic, { ...sender, sender: { id: 5 } }, 2, ...failure);
  emit(
    diagnostic,
    { ...sender, senderFrame: { url: shellUrl } },
    2,
    ...failure,
  );
  emit(diagnostic, sender, 1, ...failure);
  state.selectedShellDocumentCommitted = false;
  emit(diagnostic, sender, 2, ...failure);
  state.selectedShellDocumentCommitted = true;
  emit(diagnostic, sender, 2, extra, 'marker-open', 'failed');
  emit(diagnostic, sender, 2, 'startup', extra, 'failed');
  emit(diagnostic, sender, 2, 'startup', 'marker-open', extra);
  emit(
    diagnostic,
    sender,
    undefined,
    'reset-begin',
    'document-connect',
    'timeout',
  );
  expect(logger.warn).not.toHaveBeenCalled();

  emit(diagnostic, sender, 2, ...failure, extra);
  emit(diagnostic, sender, 2, ...failure);
  expect(invoke(handshake, 2, 'reset-fixture')).toBe(0);
  emit(accept, sender, 2);
  emit(
    diagnostic,
    sender,
    2,
    'reset-begin',
    'isolation-begin',
    'timeout',
    extra,
  );
  emit(
    diagnostic,
    sender,
    2,
    'legacy-recheck',
    'marker-read',
    'marker-present',
  );
  expect(invoke(reset, 2, 'reset-fixture', false)).toBe(0);
  emit(diagnostic, sender, 2, 'reset-release', 'isolation-release', 'released');
  reload();
  emit(diagnostic, sender, 2, ...failure);
  emit(diagnostic, sender, 3, ...failure);
  const failureLog = [
    '[DeepLink] Startup diagnostic',
    {
      check: 'startup',
      stage: 'marker-read',
      reason: 'failed',
      fallback: 'delivery-blocked',
    },
  ];
  expect(logger.warn.mock.calls).toEqual([
    failureLog,
    [
      '[DeepLink] Startup diagnostic',
      {
        check: 'reset-begin',
        stage: 'isolation-begin',
        reason: 'timeout',
        fallback: 'reset-isolated',
      },
    ],
    failureLog,
  ]);
  expect(logger.info.mock.calls).toEqual([
    [
      '[DeepLink] Startup diagnostic',
      {
        check: 'legacy-recheck',
        stage: 'marker-read',
        reason: 'marker-present',
        fallback: 'reset-isolated',
      },
    ],
    [
      '[DeepLink] Startup diagnostic',
      {
        check: 'reset-release',
        stage: 'isolation-release',
        reason: 'released',
        fallback: 'delivery-enabled',
      },
    ],
  ]);
});

it('contains a synchronous logging failure and allows the next report', () => {
  const { emit, sender, logger } = setup();
  logger.warn.mockImplementationOnce(() => {
    throw new TypeError('Log transport unavailable');
  });
  expect(() =>
    emit(diagnostic, sender, 2, 'startup', 'marker-read', 'failed'),
  ).not.toThrow();
  emit(diagnostic, sender, 2, 'startup', 'marker-read', 'failed');
  emit(diagnostic, sender, 2, 'startup', 'marker-read', 'failed');
  expect(logger.warn).toHaveBeenCalledTimes(2);
});

jest.mock('electron-log/main', () => {
  const logger =
    jest.requireActual<typeof import('electron-log/node')>('electron-log/node');
  logger.transports.console.level = false;
  logger.transports.console.writeFn = jest.fn();
  return Object.assign(logger, { initialize: jest.fn() });
});

it('writes a subsequent warning after rate limiting even with no intervening file log', () => {
  jest.useFakeTimers();
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'onekey-deep-link-log-'));
  const logPath = path.join(dir, 'app-latest.log');
  try {
    jest.isolateModules(() => {
      const logger =
        jest.requireMock<typeof import('electron-log/main')>(
          'electron-log/main',
        );
      logger.transports.file.resolvePathFn = () => logPath;
      const { logDeepLinkDiagnostic } =
        jest.requireActual<typeof import('../logger')>('../logger');
      const { emit, sender, reload } = setup(logDeepLinkDiagnostic);
      const report = (documentId: number) =>
        emit(
          diagnostic,
          sender,
          documentId,
          'startup',
          'handshake',
          'missing-receipt',
          'private-fixture',
        );
      const read = () => fs.readFileSync(logPath, 'utf8');
      for (let i = 0; i < 2000; i += 1) logger.warn('Burst fixture', i);
      const before = read();
      report(2);
      expect(read()).toBe(before);

      jest.advanceTimersByTime(1000);
      report(2);
      report(2);
      reload();
      report(3);
      expect(
        read()
          .slice(before.length)
          .trim()
          .split('\n')
          .map((line) => line.slice(line.indexOf('[DeepLink]'))),
      ).toEqual(
        Array<string>(2).fill(
          '[DeepLink] Startup diagnostic {"check":"startup","stage":"handshake","reason":"missing-receipt","fallback":"delivery-blocked"}',
        ),
      );
      // Flush the file logger's own deferred report about the burst.
      jest.advanceTimersByTime(1000);
      const beforeTimeout = read();
      emit(documentWaitTimeout, sender, {
        url: link,
        operationId: 'private-fixture',
      });
      expect(read()).toBe(beforeTimeout);
      emit(documentWaitTimeout, sender);
      jest.advanceTimersByTime(1000);
      emit(documentWaitTimeout, sender);
      const warning = read().slice(beforeTimeout.length).trim();
      expect(warning.slice(warning.indexOf('[DeepLink]'))).toBe(
        '[DeepLink] Startup diagnostic {"check":"reset-begin","stage":"document-connect","reason":"timeout","fallback":"delivery-blocked"}',
      );
    });
  } finally {
    jest.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
