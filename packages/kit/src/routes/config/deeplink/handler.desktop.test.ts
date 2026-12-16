import type {
  IDesktopDeepLinkAcknowledgement,
  IDesktopOpenUrlEventData,
} from '@onekeyhq/desktop/app/libs/deepLinkHandler';
import { createDeepLinkInbox } from '@onekeyhq/desktop/app/libs/deepLinkInbox';
import appGlobals from '@onekeyhq/shared/src/appGlobals';

import { DeepLinkNavigationUnavailable } from './deepLinkNavigation';
import { registerHandler } from './handler.desktop';

const mockErrorLog = jest.fn<void, unknown[]>();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (...args: unknown[]) => mockErrorLog(...args) } },
  },
}));

describe('desktop route deep-link delivery', () => {
  const saved = {
    desktopApi: globalThis.desktopApi,
    ONEKEY_DESKTOP_DEEP_LINKS_GETTER:
      globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER,
    ONEKEY_DESKTOP_DEEP_LINKS_CLEAR: globalThis.ONEKEY_DESKTOP_DEEP_LINKS_CLEAR,
    ONEKEY_DESKTOP_DEEP_LINKS_ACK: globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK,
    ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE:
      globalThis.ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE,
    ONEKEY_DESKTOP_DEEP_LINKS: globalThis.ONEKEY_DESKTOP_DEEP_LINKS,
  };
  afterEach(() => {
    Object.assign(globalThis, saved);
    jest.clearAllMocks();
  });

  function installInbox() {
    const acknowledge = jest.fn<
      void,
      [number, IDesktopDeepLinkAcknowledgement]
    >();
    const inbox = createDeepLinkInbox(acknowledge);
    Object.assign(globalThis, {
      ONEKEY_DESKTOP_DEEP_LINKS_GETTER: inbox.peek,
      ONEKEY_DESKTOP_DEEP_LINKS_ACK: inbox.acknowledge,
      ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE: inbox.subscribeForCompletion,
    });
    return { inbox, acknowledge };
  }

  it.each([false, true])(
    'acknowledges each delivery after routing finishes (cached: %s)',
    async (cached) => {
      const { inbox, acknowledge } = installInbox();
      let finish = () => {};
      const routing = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const handle = jest.fn(() => routing);
      const link = { deliveryId: 10, url: 'onekey-wallet://search/list' };

      if (cached) inbox.receive(link);
      registerHandler(handle);
      if (!cached) inbox.receive(link);
      registerHandler(handle);

      expect(handle).toHaveBeenCalledTimes(1);
      expect(handle).toHaveBeenCalledWith(link, expect.any(Function));
      expect(inbox.peek()).toEqual([link]);
      expect(acknowledge).not.toHaveBeenCalled();

      finish();
      await routing;
      registerHandler(handle);
      expect(acknowledge.mock.calls).toEqual([[10, 'completed']]);
      expect(handle).toHaveBeenCalledTimes(1);
      expect(inbox.peek()).toEqual([]);
    },
  );

  it('retains rejected deliveries and can retry them without logging their URL', async () => {
    const { inbox, acknowledge } = installInbox();
    const link = {
      deliveryId: 11,
      url: 'onekey-wallet://search/list?q=fixture',
    };
    const handle = jest
      .fn<Promise<void>, [IDesktopOpenUrlEventData]>()
      .mockRejectedValueOnce(new Error(link.url))
      .mockResolvedValueOnce(undefined);
    inbox.receive(link);
    registerHandler(handle);
    await Promise.resolve();
    expect(mockErrorLog).toHaveBeenCalledWith(
      'Desktop deep link processing failed',
    );
    expect(acknowledge).not.toHaveBeenCalled();
    expect(inbox.peek()).toEqual([link]);

    registerHandler(handle);
    await Promise.resolve();
    expect(acknowledge.mock.calls).toEqual([[11, 'completed']]);
    expect(handle.mock.calls).toEqual([
      [link, expect.any(Function)],
      [link, expect.any(Function)],
    ]);
  });

  describe('navigation retries', () => {
    const root = appGlobals.$rootAppNavigation;
    const ref = appGlobals.$navigationRef;
    const readiness = jest.fn(() => false);

    beforeEach(() => {
      jest.useFakeTimers();
      readiness.mockReturnValue(false);
      appGlobals.$rootAppNavigation = {} as typeof root;
      appGlobals.$navigationRef = {
        current: { isReady: readiness },
      } as unknown as typeof ref;
    });
    afterEach(() => {
      appGlobals.$rootAppNavigation = root;
      appGlobals.$navigationRef = ref;
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    it('delivers once when navigation becomes ready beyond the bounded wait, including after registration repeats', async () => {
      const { inbox, acknowledge } = installInbox();
      const route = jest.fn();
      const handle = jest.fn(async (data: IDesktopOpenUrlEventData) => {
        if (!readiness()) throw new DeepLinkNavigationUnavailable();
        route(data);
      });
      const link = { deliveryId: 20, url: 'onekey-wallet://prime_dashboard' };
      registerHandler(handle);
      inbox.receive(link);
      await jest.advanceTimersByTimeAsync(17_000);
      expect(handle).toHaveBeenCalledTimes(1);
      expect(acknowledge).not.toHaveBeenCalled();

      registerHandler(route);
      inbox.receive(link);
      readiness.mockReturnValue(true);
      await jest.advanceTimersByTimeAsync(1500);
      expect(handle).toHaveBeenCalledTimes(1);
      expect(route.mock.calls).toEqual([[link, expect.any(Function)]]);
      expect(acknowledge.mock.calls).toEqual([[20, 'completed']]);
      expect(jest.getTimerCount()).toBe(0);
    });

    it.each([false, true])(
      'resumes immediately at the navigation-ready registration (cached: %s)',
      async (cached) => {
        const { inbox, acknowledge } = installInbox();
        const route = jest.fn();
        const handle = jest
          .fn()
          .mockRejectedValueOnce(new DeepLinkNavigationUnavailable())
          .mockImplementation(route);
        const link = { deliveryId: 28, url: 'onekey-wallet://prime_dashboard' };
        if (cached) inbox.receive(link);
        registerHandler(handle);
        if (!cached) inbox.receive(link);
        await jest.advanceTimersByTimeAsync(16_501);
        expect(acknowledge).not.toHaveBeenCalled();

        readiness.mockReturnValue(true);
        registerHandler(handle);
        await Promise.resolve();
        expect(route.mock.calls).toEqual([[link, expect.any(Function)]]);
        expect(acknowledge.mock.calls).toEqual([[28, 'completed']]);
        expect(jest.getTimerCount()).toBe(0);
      },
    );

    it.each(['eviction', 'acknowledgement', 'reset'] as const)(
      'cancels navigation waiting after %s',
      async (reason) => {
        const { inbox, acknowledge } = installInbox();
        const unavailable = jest
          .fn()
          .mockRejectedValueOnce(new DeepLinkNavigationUnavailable());
        registerHandler(unavailable);
        inbox.receive({
          deliveryId: 21,
          url: 'onekey-wallet://prime_dashboard',
        });
        await Promise.resolve();
        if (reason === 'acknowledgement') inbox.acknowledge(21);
        else if (reason === 'reset') inbox.discardThrough(21);
        else {
          for (let id = 22; id <= 26; id += 1) {
            inbox.receive({
              deliveryId: id,
              url: 'onekey-wallet://prime_dashboard',
            });
          }
        }
        acknowledge.mockClear();
        unavailable.mockClear();
        readiness.mockReturnValue(true);
        await jest.advanceTimersByTimeAsync(1500);
        expect(unavailable).not.toHaveBeenCalled();
        expect(acknowledge.mock.calls.map(([id]) => id)).not.toContain(21);
        expect(jest.getTimerCount()).toBe(0);
      },
    );

    it('clears navigation waiting when the document is replaced', async () => {
      const documentEvents = new EventTarget();
      const savedAdd = globalThis.addEventListener;
      const savedRemove = globalThis.removeEventListener;
      globalThis.addEventListener =
        documentEvents.addEventListener.bind(documentEvents);
      globalThis.removeEventListener =
        documentEvents.removeEventListener.bind(documentEvents);
      try {
        await jest.isolateModulesAsync(async () => {
          const freshHandler = await import('./handler.desktop');
          const freshNavigation = await import('./deepLinkNavigation');
          const { inbox, acknowledge } = installInbox();
          const handle = jest
            .fn()
            .mockRejectedValue(
              new freshNavigation.DeepLinkNavigationUnavailable(),
            );
          freshHandler.registerHandler(handle);
          inbox.receive({
            deliveryId: 27,
            url: 'onekey-wallet://prime_dashboard',
          });
          await Promise.resolve();
          expect(jest.getTimerCount()).toBe(1);
          documentEvents.dispatchEvent(new Event('pagehide'));
          readiness.mockReturnValue(true);
          await jest.advanceTimersByTimeAsync(1500);
          expect(handle).toHaveBeenCalledTimes(1);
          expect(acknowledge).not.toHaveBeenCalled();
          expect(jest.getTimerCount()).toBe(0);
        });
      } finally {
        globalThis.addEventListener = savedAdd;
        globalThis.removeEventListener = savedRemove;
      }
    });
  });

  it('supports cached and live links from an older preload without explicit acknowledgements', async () => {
    const cached = { url: 'onekey-wallet://search/list?q=cached' };
    const live = { url: 'onekey-wallet://search/list?q=live' };
    const clear = jest.fn();
    const addIpcEventListener = jest.fn<
      () => void,
      [string, (data: IDesktopOpenUrlEventData) => void]
    >(() => jest.fn());
    const handle = jest.fn();
    Object.assign(globalThis, {
      desktopApi: { addIpcEventListener },
      ONEKEY_DESKTOP_DEEP_LINKS_GETTER: () => [cached],
      ONEKEY_DESKTOP_DEEP_LINKS_ACK: undefined,
      ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE: undefined,
      ONEKEY_DESKTOP_DEEP_LINKS_CLEAR: clear,
    });
    registerHandler(handle);
    const [, listener] = addIpcEventListener.mock.calls[0];
    listener(live);
    await Promise.resolve();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(handle.mock.calls).toEqual([
      [cached, expect.any(Function)],
      [live, expect.any(Function)],
    ]);
  });
});
