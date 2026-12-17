/** @jest-environment jsdom */

import { createElement } from 'react';

import { act, render, renderHook } from '@testing-library/react';

import { SwapPreQuoteIntro, usePushedIntro } from './index.web';

jest.mock('./SwapFlowIntro.web', () => ({
  SwapFlowIntro: () =>
    jest.requireActual<typeof import('react')>('react').createElement('button'),
}));

describe('usePushedIntro', () => {
  it('stays until it has been pushed out, and comes back without its demo', () => {
    const { result, rerender } = renderHook(
      ({ shown }: { shown: boolean }) => usePushedIntro(shown),
      { initialProps: { shown: true } },
    );
    expect(result.current).toMatchObject({
      mounted: true,
      autoPlay: true,
      leaving: false,
    });

    rerender({ shown: false });
    expect(result.current).toMatchObject({ mounted: true, leaving: true });
    act(() => result.current.onLeft());
    expect(result.current.mounted).toBe(false);

    rerender({ shown: true });
    expect(result.current).toMatchObject({
      mounted: true,
      autoPlay: false,
      leaving: false,
    });
  });
});

describe('SwapPreQuoteIntro', () => {
  // jsdom has neither of the two; here a push stays where a test puts it.
  const pushes: {
    element: Element;
    currentTime: number;
    reverse: jest.Mock;
  }[] = [];

  beforeEach(() => {
    pushes.length = 0;
    globalThis.ResizeObserver = class {
      observe() {}

      unobserve() {}

      disconnect() {}
    };
    HTMLElement.prototype.animate = function animate() {
      const push = {
        element: this,
        currentTime: 0,
        reverse: jest.fn(),
        cancel: jest.fn(),
      };
      pushes.push(push);
      return push as unknown as Animation;
    };
  });

  const renderIntro = (initiallyShown: boolean) => {
    const { container, rerender } = render(
      createElement(SwapPreQuoteIntro, { shown: initiallyShown }),
    );
    return {
      show: (shown: boolean) =>
        rerender(createElement(SwapPreQuoteIntro, { shown })),
      button: () => container.querySelector('button'),
      // The moves of the card itself, and not of the panel around it.
      cardPushes: () =>
        pushes.filter(
          ({ element }) =>
            element !== container &&
            element.contains(container.querySelector('button')),
        ),
    };
  };

  it('cannot be reached while it is pushed out', () => {
    const { show, button } = renderIntro(true);
    expect(button()?.closest('[inert]')).toBeNull();

    show(false);
    expect(button()?.closest('[inert]')).toBeInstanceOf(HTMLElement);
  });

  it('turns around where it is when an amount is entered as it comes back', () => {
    const { show, cardPushes } = renderIntro(false);
    show(true);
    expect(cardPushes()).toHaveLength(1);
    const [push] = cardPushes();
    expect(push.reverse).toHaveBeenCalledTimes(1);

    push.currentTime = 200;
    show(false);
    expect(cardPushes()).toHaveLength(1);
    expect(push.reverse).toHaveBeenCalledTimes(2);
  });

  it('is gone at once when it has not started to come back', () => {
    const { show, button, cardPushes } = renderIntro(false);
    show(true);
    cardPushes()[0].currentTime = 320;
    show(false);
    expect(button()).toBeNull();
  });
});
