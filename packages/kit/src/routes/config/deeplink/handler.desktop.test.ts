import type { IDesktopOpenUrlEventData } from '@onekeyhq/desktop/app/libs/deepLinkHandler';
import { createDeepLinkInbox } from '@onekeyhq/desktop/app/libs/deepLinkInbox';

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
    const acknowledge = jest.fn();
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
      expect(handle).toHaveBeenCalledWith(link);
      expect(inbox.peek()).toEqual([link]);
      expect(acknowledge).not.toHaveBeenCalled();

      finish();
      await routing;
      registerHandler(handle);
      expect(acknowledge.mock.calls).toEqual([[10]]);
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
    expect(acknowledge.mock.calls).toEqual([[11]]);
    expect(handle.mock.calls).toEqual([[link], [link]]);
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
    expect(handle.mock.calls).toEqual([[cached], [live]]);
  });
});
