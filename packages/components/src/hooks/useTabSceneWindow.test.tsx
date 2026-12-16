/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, renderHook } from '@testing-library/react';

import { TabSceneWindowContext, useTabSceneWindow } from './useTabSceneWindow';

const PORTRAIT = { width: 756, height: 1158, scale: 2, fontScale: 1 };
const LANDSCAPE = { width: 1158, height: 756, scale: 2, fontScale: 1 };

let mockWindow = PORTRAIT;
const mockListeners = new Set<() => void>();

jest.mock('react-native', () => ({
  Dimensions: {
    get: () => mockWindow,
    addEventListener: (_event: string, listener: () => void) => {
      mockListeners.add(listener);
      return { remove: () => mockListeners.delete(listener) };
    },
  },
}));

function turn() {
  act(() => {
    mockWindow = LANDSCAPE;
    mockListeners.forEach((listener) => listener());
  });
}

describe('useTabSceneWindow', () => {
  beforeEach(() => {
    mockWindow = PORTRAIT;
    mockListeners.clear();
  });

  it('follows the window outside the tabs', () => {
    const { result } = renderHook(() => useTabSceneWindow());
    turn();
    expect(result.current).toEqual(LANDSCAPE);
  });

  it('does not render a page whose tab keeps its size', () => {
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders += 1;
        return useTabSceneWindow();
      },
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <TabSceneWindowContext.Provider value={PORTRAIT}>
            {children}
          </TabSceneWindowContext.Provider>
        ),
      },
    );
    turn();
    expect(result.current).toEqual(PORTRAIT);
    expect(renders).toBe(1);
  });
});
