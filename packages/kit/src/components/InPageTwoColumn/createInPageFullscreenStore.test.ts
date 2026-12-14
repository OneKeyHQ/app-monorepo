import { act, renderHook } from '@testing-library/react-native';

import { createInPageFullscreenStore } from './createInPageFullscreenStore';

describe('createInPageFullscreenStore', () => {
  it('starts out of fullscreen', () => {
    const store = createInPageFullscreenStore();
    expect(store.getIsFullscreen()).toBe(false);
  });

  it('returns to the start after toggling twice', () => {
    const store = createInPageFullscreenStore();
    store.toggleFullscreen();
    expect(store.getIsFullscreen()).toBe(true);
    store.toggleFullscreen();
    expect(store.getIsFullscreen()).toBe(false);
  });

  it('keeps two stores apart', () => {
    const a = createInPageFullscreenStore();
    const b = createInPageFullscreenStore();
    a.setFullscreen(true);
    expect(a.getIsFullscreen()).toBe(true);
    expect(b.getIsFullscreen()).toBe(false);
  });

  it('re-renders subscribers when the value changes', () => {
    const store = createInPageFullscreenStore();
    const { result } = renderHook(() => store.useIsFullscreen());
    expect(result.current).toBe(false);
    act(() => {
      store.setFullscreen(true);
    });
    expect(result.current).toBe(true);
  });
});
