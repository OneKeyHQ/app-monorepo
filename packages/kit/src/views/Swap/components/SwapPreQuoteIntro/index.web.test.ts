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
  it('cannot be reached while it is pushed out', () => {
    // jsdom has neither; the push then never ends.
    globalThis.ResizeObserver = class {
      observe() {}

      unobserve() {}

      disconnect() {}
    };
    HTMLElement.prototype.animate = () =>
      ({ reverse() {}, cancel() {} }) as unknown as Animation;

    const { container, rerender } = render(
      createElement(SwapPreQuoteIntro, { shown: true }),
    );
    const inertPart = () =>
      container.querySelector('button')?.closest('[inert]');
    expect(inertPart()).toBeNull();

    rerender(createElement(SwapPreQuoteIntro, { shown: false }));
    expect(inertPart()).toBeInstanceOf(HTMLElement);
  });
});
