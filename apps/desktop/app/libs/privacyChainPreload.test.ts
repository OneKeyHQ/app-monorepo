import { desktopPrivacyChainChannel } from '@onekeyhq/shared/types/desktopPrivacyChain';

type IListener = (...args: unknown[]) => void;

const mockListeners = new Map<string, Set<IListener>>();
const mockSentChannels: string[] = [];

jest.mock('electron', () => {
  const api = {
    on: jest.fn((channel: string, listener: IListener) => {
      const set = mockListeners.get(channel) ?? new Set<IListener>();
      set.add(listener);
      mockListeners.set(channel, set);
    }),
    once: jest.fn((channel: string, listener: IListener) => {
      const wrapped: IListener = (...args: unknown[]) => {
        api.removeListener(channel, wrapped);
        listener(...args);
      };
      api.on(channel, wrapped);
    }),
    removeListener: jest.fn((channel: string, listener: IListener) => {
      mockListeners.get(channel)?.delete(listener);
    }),
    send: jest.fn((channel: string) => {
      mockSentChannels.push(channel);
    }),
  };
  return { ipcRenderer: api };
});

// eslint-disable-next-line import/first
import { createNativePrivacyChainBridge } from './privacyChainPreload';

function emitIpc(channel: string, ...args: unknown[]) {
  const set = mockListeners.get(channel);
  if (!set) {
    return;
  }
  for (const listener of Array.from(set)) {
    listener(...args);
  }
}

function createFakeMessagePort() {
  const posted: unknown[] = [];
  let closed = false;
  const port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onmessageerror: null as (() => void) | null,
    start: jest.fn(),
    close: jest.fn(() => {
      closed = true;
    }),
    postMessage: jest.fn((data: unknown) => {
      posted.push(data);
    }),
    getPosted: () => posted,
    isClosed: () => closed,
  };
  return port;
}

describe('createNativePrivacyChainBridge (Desktop preload)', () => {
  beforeEach(() => {
    mockListeners.clear();
    mockSentChannels.length = 0;
    jest.clearAllMocks();
  });

  it('returns undefined for non-main-frame contexts', () => {
    expect(
      createNativePrivacyChainBridge({ isMainFrame: false }),
    ).toBeUndefined();
  });

  it('rejects in-flight calls on serviceExited, closes dead port, and reconnects on next call', async () => {
    const bridge = createNativePrivacyChainBridge({ isMainFrame: true });
    expect(bridge).toBeDefined();

    const firstPort = createFakeMessagePort();
    const firstCall = bridge!.invokeAsync(
      'zcash-runtime',
      'syncTip',
      '[]',
      [],
      'utility',
    );

    expect(mockSentChannels).toEqual([desktopPrivacyChainChannel.connectPort]);
    emitIpc(desktopPrivacyChainChannel.portReady, { ports: [firstPort] });

    // Wait for callPort to postMessage on firstPort.
    await Promise.resolve();
    await Promise.resolve();
    expect(firstPort.getPosted()).toHaveLength(1);

    // Simulate utilityProcess crash/exit while the request is in flight.
    emitIpc(desktopPrivacyChainChannel.serviceExited, {}, 1);

    await expect(firstCall).rejects.toThrow(
      'privacy-chain utilityProcess exited',
    );
    expect(firstPort.isClosed()).toBe(true);

    // Next call must request a fresh port and resolve normally.
    const secondPort = createFakeMessagePort();
    const secondCall = bridge!.invokeAsync(
      'zcash-keys',
      'validateAddress',
      '["main","t1abc"]',
      [],
      'userInitiated',
    );

    expect(mockSentChannels).toEqual([
      desktopPrivacyChainChannel.connectPort,
      desktopPrivacyChainChannel.connectPort,
    ]);
    emitIpc(desktopPrivacyChainChannel.portReady, { ports: [secondPort] });
    await Promise.resolve();
    await Promise.resolve();

    const posted = secondPort.getPosted()[0] as { id: number };
    expect(posted).toBeDefined();
    secondPort.onmessage?.({
      data: {
        id: posted.id,
        ok: true,
        result: { ok: true, jsonResult: 'true' },
      },
    });

    await expect(secondCall).resolves.toEqual({
      ok: true,
      jsonResult: 'true',
    });
  });

  it('fails fast if serviceExited fires while waiting for portReady', async () => {
    const bridge = createNativePrivacyChainBridge({ isMainFrame: true });
    const pendingCall = bridge!.resetRuntime('all');

    emitIpc(desktopPrivacyChainChannel.serviceExited, {}, 137);

    await expect(pendingCall).rejects.toThrow(
      'privacy-chain utilityProcess exited',
    );
  });
});
