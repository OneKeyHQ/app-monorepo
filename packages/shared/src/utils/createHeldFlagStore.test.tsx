/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { createHeldFlagStore } from './createHeldFlagStore';

describe('createHeldFlagStore', () => {
  it('is held while a hold is out', () => {
    const store = createHeldFlagStore();
    expect(store.isHeld()).toBe(false);

    const release = store.acquire();
    expect(store.isHeld()).toBe(true);

    release();
    expect(store.isHeld()).toBe(false);
  });

  it('stays held until every holder has released', () => {
    const store = createHeldFlagStore();
    const releaseFirst = store.acquire();
    const releaseSecond = store.acquire();

    releaseFirst();
    // A second release must not end the other holder's hold.
    releaseFirst();
    expect(store.isHeld()).toBe(true);

    releaseSecond();
    expect(store.isHeld()).toBe(false);
  });

  it('notifies subscribers only when the flag turns on or off', () => {
    const store = createHeldFlagStore();
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);

    const releaseFirst = store.acquire();
    expect(listener).toHaveBeenCalledTimes(1);
    const releaseSecond = store.acquire();
    releaseFirst();
    expect(listener).toHaveBeenCalledTimes(1);

    releaseSecond();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.acquire()();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('keeps separate stores independent', () => {
    const first = createHeldFlagStore();
    const second = createHeldFlagStore();

    const release = first.acquire();
    expect(first.isHeld()).toBe(true);
    expect(second.isHeld()).toBe(false);
    release();
  });

  it('re-renders readers as the flag changes', () => {
    const store = createHeldFlagStore();
    const { result } = renderHook(() => store.useIsHeld());
    expect(result.current).toBe(false);

    let release = () => {};
    act(() => {
      release = store.acquire();
    });
    expect(result.current).toBe(true);

    act(() => release());
    expect(result.current).toBe(false);
  });
});
