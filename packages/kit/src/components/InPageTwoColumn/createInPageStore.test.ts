import { act, renderHook } from '@testing-library/react-native';

import {
  createInPageFullscreenStore,
  createInPageStore,
} from './createInPageStore';

describe('createInPageStore', () => {
  it('re-renders readers when the value changes', () => {
    const store = createInPageStore<string | undefined>(undefined);
    const { result } = renderHook(() => store.useValue());
    expect(result.current).toBeUndefined();
    act(() => store.set('evm--1_0xabc'));
    expect(result.current).toBe('evm--1_0xabc');
    expect(store.get()).toBe('evm--1_0xabc');
    act(() => store.set(undefined));
    expect(result.current).toBeUndefined();
  });
});

describe('createInPageFullscreenStore', () => {
  it('returns to the start after toggling twice', () => {
    const store = createInPageFullscreenStore();
    const { result } = renderHook(() => store.useIsFullscreen());
    expect(result.current).toBe(false);
    act(() => store.toggleFullscreen());
    expect(result.current).toBe(true);
    act(() => store.toggleFullscreen());
    expect(result.current).toBe(false);
  });

  it('keeps two stores apart', () => {
    const a = createInPageFullscreenStore();
    const b = createInPageFullscreenStore();
    const { result } = renderHook(() => [
      a.useIsFullscreen(),
      b.useIsFullscreen(),
    ]);
    act(() => a.setFullscreen(true));
    expect(result.current).toEqual([true, false]);
  });
});
