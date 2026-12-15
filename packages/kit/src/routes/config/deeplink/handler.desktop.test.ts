import { registerHandler } from './handler.desktop';

describe('desktop route deep-link delivery', () => {
  const saved = {
    desktopApi: globalThis.desktopApi,
    ONEKEY_DESKTOP_DEEP_LINKS_GETTER:
      globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER,
    ONEKEY_DESKTOP_DEEP_LINKS_CLEAR: globalThis.ONEKEY_DESKTOP_DEEP_LINKS_CLEAR,
    ONEKEY_DESKTOP_DEEP_LINKS_ACK: globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK,
    ONEKEY_DESKTOP_DEEP_LINKS: globalThis.ONEKEY_DESKTOP_DEEP_LINKS,
  };
  afterEach(() => {
    Object.assign(globalThis, saved);
  });

  it('hands off each retained link before acknowledging it and drains it once', () => {
    const first = {
      deliveryId: 10,
      url: 'onekey-wallet://search/list?q=first',
    };
    const second = {
      deliveryId: 11,
      url: 'onekey-wallet://search/list?q=second',
    };
    let pending = [first, second];
    const handle = jest.fn();
    const unsubscribe = jest.fn();
    Object.assign(globalThis, {
      desktopApi: { addIpcEventListener: jest.fn(() => unsubscribe) },
      ONEKEY_DESKTOP_DEEP_LINKS_GETTER: () => pending,
      ONEKEY_DESKTOP_DEEP_LINKS_ACK: (id: number) => {
        expect(handle).toHaveBeenCalledWith(
          pending.find((link) => link.deliveryId === id),
        );
        pending = pending.filter((link) => link.deliveryId !== id);
      },
    });
    registerHandler(handle);
    registerHandler(handle);
    expect(handle.mock.calls).toEqual([[first], [second]]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(pending).toEqual([]);
  });
});
