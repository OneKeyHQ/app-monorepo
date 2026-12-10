/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { CARD_SCROLL_MARGIN_TOP, OPEN_FOLD_MS } from './cardFocus';
// The apps' hook, under the web preset that would pick the web one
import { HEADER_FLASH_MS, useCardFocus } from './useCardFocus.native';

const mockScrollTo = jest.fn();
const mockScrollHost = { id: 'scroll-host' };
let mockHasScrollView = true;
let mockReduceMotion = false;

jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => mockReduceMotion,
}));
jest.mock('@onekeyhq/components', () => ({
  useScrollView: () => ({
    scrollViewRef: {
      current: mockHasScrollView
        ? { getNativeScrollRef: () => mockScrollHost, scrollTo: mockScrollTo }
        : {},
    },
  }),
}));

type IMeasureLayout = (
  host: unknown,
  onSuccess: (x: number, y: number, width: number, height: number) => void,
  onFail: () => void,
) => void;

// A group row's view, measured against the page's scroll view
function anchorAt(y: number | 'fails') {
  const measureLayout = jest.fn<void, Parameters<IMeasureLayout>>(
    (_host, onSuccess, onFail) => {
      if (y === 'fails') {
        onFail();
      } else {
        onSuccess(0, y, 320, 60);
      }
    },
  );
  // GroupRow hands its view over under the web hook's type
  return { measureLayout, node: { measureLayout } as unknown as HTMLElement };
}

function renderCardFocus(isOpen: (key: string) => boolean = () => true) {
  const open = jest.fn();
  const hook = renderHook(() => useCardFocus({ isOpen, open }));
  return { ...hook, open };
}

beforeEach(() => {
  jest.useFakeTimers();
  mockScrollTo.mockClear();
  mockHasScrollView = true;
  mockReduceMotion = false;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('useCardFocus.native', () => {
  it('scrolls the card to the top under the cards gap and lights its header once the scroll has played (P152, P160)', () => {
    const anchor = anchorAt(300);
    const { result } = renderCardFocus();
    act(() => {
      result.current.registerAnchor('aave', anchor.node);
    });
    act(() => {
      expect(result.current.scrollToCards(['aave'])).toBe(true);
    });
    expect(anchor.measureLayout).toHaveBeenCalledWith(
      mockScrollHost,
      expect.any(Function),
      expect.any(Function),
    );
    // Fabric measures against the scroll view's content: y is the offset
    expect(mockScrollTo).toHaveBeenCalledWith({
      y: 300 - CARD_SCROLL_MARGIN_TOP,
      animated: true,
    });
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(result.current.flashKeys.size).toBe(0);
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(result.current.flashKeys.has('aave')).toBe(true);
    act(() => {
      jest.advanceTimersByTime(HEADER_FLASH_MS);
    });
    expect(result.current.flashKeys.size).toBe(0);
  });

  it('never scrolls above the top of the page', () => {
    const anchor = anchorAt(CARD_SCROLL_MARGIN_TOP / 2);
    const { result } = renderCardFocus();
    act(() => {
      result.current.registerAnchor('aave', anchor.node);
    });
    act(() => {
      result.current.scrollToCards(['aave']);
    });
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it('opens a shut card and measures it once its fold has played', () => {
    // Above the view: the page goes no higher than its top
    const anchor = anchorAt(-200);
    const { result, open } = renderCardFocus(() => false);
    act(() => {
      result.current.registerAnchor('aave', anchor.node);
    });
    act(() => {
      result.current.scrollToCards(['aave']);
    });
    expect(open).toHaveBeenCalledWith('aave');
    expect(anchor.measureLayout).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(OPEN_FOLD_MS);
    });
    expect(anchor.measureLayout).toHaveBeenCalledTimes(1);
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it('goes at once under reduced motion', () => {
    mockReduceMotion = true;
    const anchor = anchorAt(300);
    const { result } = renderCardFocus(() => false);
    act(() => {
      result.current.registerAnchor('aave', anchor.node);
    });
    act(() => {
      result.current.scrollToCards(['aave']);
    });
    expect(mockScrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ animated: false }),
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    expect(result.current.flashKeys.has('aave')).toBe(true);
  });

  it('flashes a card it cannot measure where it is', () => {
    const anchor = anchorAt('fails');
    const { result } = renderCardFocus();
    act(() => {
      result.current.registerAnchor('aave', anchor.node);
    });
    act(() => {
      expect(result.current.scrollToCards(['aave'])).toBe(true);
    });
    expect(mockScrollTo).not.toHaveBeenCalled();
    expect(result.current.flashKeys.has('aave')).toBe(true);
  });

  it('asks again later while the card or the scroll view is not there', () => {
    const anchor = anchorAt(300);
    const { result, rerender } = renderCardFocus();
    expect(result.current.scrollToCards(['aave'])).toBe(false);
    act(() => {
      result.current.registerAnchor('aave', anchor.node);
    });
    // Outside a page's ScrollView: the context's empty default
    mockHasScrollView = false;
    rerender();
    expect(result.current.scrollToCards(['aave'])).toBe(false);
    act(() => {
      result.current.registerAnchor('aave', null);
    });
    mockHasScrollView = true;
    rerender();
    expect(result.current.scrollToCards(['aave'])).toBe(false);
    expect(anchor.measureLayout).not.toHaveBeenCalled();
  });

  it('lets a newer request take over the run', () => {
    const aave = anchorAt(300);
    const morpho = anchorAt(600);
    const { result } = renderCardFocus(() => false);
    act(() => {
      result.current.registerAnchor('aave', aave.node);
      result.current.registerAnchor('morpho', morpho.node);
    });
    act(() => {
      result.current.scrollToCards(['aave']);
      result.current.scrollToCards(['morpho']);
    });
    act(() => {
      jest.advanceTimersByTime(OPEN_FOLD_MS + 500);
    });
    expect(aave.measureLayout).not.toHaveBeenCalled();
    expect(result.current.flashKeys.has('morpho')).toBe(true);
    expect(result.current.flashKeys.has('aave')).toBe(false);
  });

  it('flashes a deposit that just landed where it is (D173)', () => {
    const { result } = renderCardFocus();
    act(() => {
      expect(result.current.flashCards(['morpho'])).toBe(true);
    });
    act(() => {
      jest.advanceTimersByTime(20);
    });
    expect(result.current.flashKeys.has('morpho')).toBe(true);
    expect(mockScrollTo).not.toHaveBeenCalled();
  });
});
