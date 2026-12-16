/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { usePushedIntro } from './index.web';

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
