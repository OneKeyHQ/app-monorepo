import { EventEmitter } from 'node:events';

import { ipcMessageKeys } from '../config';

import { registerDeepLinkBootIpc } from './deepLinkBootIpc';
import { createDeepLinkHandler } from './deepLinkHandler';
import {
  createMainWindowSenderTrustPredicate,
  createShellDocumentTrustState,
} from './mainWindowShellTrust';

import type { IDesktopDeepLinkDelivery } from './deepLinkHandler';
import type { BrowserWindow, WebContents } from 'electron';

const shellUrl = 'file:///opt/onekey/index.html';
const link = 'onekey-wallet://test';

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const ipc = Object.assign(new EventEmitter(), {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  });
  const senderFrame = { url: shellUrl };
  const send = jest.fn<void, [string, IDesktopDeepLinkDelivery]>();
  const contents = { id: 1, ipc, mainFrame: senderFrame, send };
  const window = { webContents: contents };
  const state = createShellDocumentTrustState();
  state.selectedShellDocumentCommitted = true;
  const isTrusted = createMainWindowSenderTrustPredicate({
    state,
    getSafelyMainWindow: () => window as unknown as BrowserWindow,
    getSafelyBrowserWindow: () => undefined,
    getAppShellUrl: () => shellUrl,
    isDevServer: false,
  });
  const logger = { info: jest.fn(), warn: jest.fn() };
  let ready = false;
  let documentId = 2;
  const deepLinks = createDeepLinkHandler({
    logger,
    getReadyWindow: () => (ready ? window : undefined),
    showMainWindow: jest.fn(),
  });
  registerDeepLinkBootIpc({
    contents: contents as unknown as WebContents,
    isTrustedSender: (event) =>
      Boolean(
        isTrusted(event.sender.id, event.senderFrame, event.sender.mainFrame),
      ),
    getDocumentId: () => documentId,
    isDeliveryReady: () => ready,
    setDeliveryReady: () => {
      ready = true;
    },
    deepLinks,
    logger,
  });
  const sender = { sender: contents, senderFrame };
  return {
    sender,
    state,
    logger,
    send,
    deepLinks,
    reload: () => {
      documentId += 1;
      ready = false;
      deepLinks.resetWindowDocument(contents.id);
    },
    invoke: (channel: string, doc: number, ...args: unknown[]) =>
      handlers.get(channel)?.(sender, doc, ...args),
    emit: (channel: string, event: unknown, doc: number, ...args: unknown[]) =>
      ipc.emit(channel, event, doc, ...args),
  };
}

const {
  BOOT_DEEP_LINKS_READY: handshake,
  BOOT_DEEP_LINKS_ACCEPTED: accept,
  BOOT_DEEP_LINKS_RESET: reset,
  BOOT_DEEP_LINK_DIAGNOSTIC: diagnostic,
} = ipcMessageKeys;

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
  expect(logger.warn).not.toHaveBeenCalled();

  emit(diagnostic, sender, 2, ...failure, extra);
  emit(diagnostic, sender, 2, ...failure);
  expect(invoke(handshake, 2, 'reset-fixture')).toBe(0);
  emit(accept, sender, 2);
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
  expect(logger.warn.mock.calls).toEqual(
    [2, 3].map(() => [
      '[DeepLink] Startup diagnostic',
      {
        check: 'startup',
        stage: 'marker-read',
        reason: 'failed',
        fallback: 'delivery-blocked',
      },
    ]),
  );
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

it('contains logging failures inside the diagnostic listener', () => {
  const { emit, sender, logger } = setup();
  logger.warn.mockImplementationOnce(() => {
    throw new TypeError('Log transport unavailable');
  });
  expect(() =>
    emit(diagnostic, sender, 2, 'startup', 'marker-read', 'failed'),
  ).not.toThrow();
  expect(logger.warn).toHaveBeenCalledTimes(1);
});
