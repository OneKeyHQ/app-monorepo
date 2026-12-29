/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { HEADER_FLASH_MS, useCardFocus } from './useCardFocus';

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));

function renderCardFocus() {
  return renderHook(() =>
    useCardFocus({ isOpen: () => true, open: () => undefined }),
  );
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = '';
});

describe('useCardFocus', () => {
  it('lights the header once the scroll settles and lets it go after 1.95 s (D383)', () => {
    const node = document.createElement('div');
    const scrollIntoView = jest.fn();
    node.scrollIntoView = scrollIntoView;
    document.body.appendChild(node);
    const { result } = renderCardFocus();
    act(() => {
      result.current.registerAnchor('morpho', node);
    });
    act(() => {
      expect(result.current.scrollToCards(['morpho'])).toBe(true);
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(result.current.flashKeys.size).toBe(0);
    // The card holds still for a few frames: the scroll is done
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(result.current.flashKeys.has('morpho')).toBe(true);
    act(() => {
      jest.advanceTimersByTime(HEADER_FLASH_MS - 200);
    });
    expect(result.current.flashKeys.has('morpho')).toBe(true);
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(result.current.flashKeys.size).toBe(0);
  });

  it('flashes a card that just came in where it is, without scrolling', () => {
    const node = document.createElement('div');
    const scrollIntoView = jest.fn();
    node.scrollIntoView = scrollIntoView;
    const { result } = renderCardFocus();
    act(() => {
      result.current.registerAnchor('morpho', node);
    });
    act(() => {
      expect(result.current.flashCards(['morpho'])).toBe(true);
    });
    // Lit a frame later, so the header eases in
    expect(result.current.flashKeys.size).toBe(0);
    act(() => {
      jest.advanceTimersByTime(20);
    });
    expect(result.current.flashKeys.has('morpho')).toBe(true);
    expect(scrollIntoView).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(HEADER_FLASH_MS);
    });
    expect(result.current.flashKeys.size).toBe(0);
    expect(result.current.flashCards([])).toBe(false);
  });
});
