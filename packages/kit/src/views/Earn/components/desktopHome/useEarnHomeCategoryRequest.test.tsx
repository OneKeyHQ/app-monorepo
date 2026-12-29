/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { useEarnHomeCategoryRequest } from './useEarnHomeCategoryRequest';

import type { IEarnDesktopHomeCategoryRequest } from './useEarnHomeCategoryRequest';

type IProps = {
  request?: IEarnDesktopHomeCategoryRequest;
  isWide: boolean;
};

function setup(initialProps: IProps) {
  const onOpenTab = jest.fn();
  const onOpenTokensPage = jest.fn();
  const view = renderHook(
    ({ request, isWide }: IProps) =>
      useEarnHomeCategoryRequest({
        request,
        isWide,
        onOpenTab,
        onOpenTokensPage,
      }),
    { initialProps },
  );
  return { ...view, onOpenTab, onOpenTokensPage };
}

describe('useEarnHomeCategoryRequest', () => {
  it("opens the wide home's Earn tab on the category, once per request", () => {
    const first = { category: 'stable' as const, at: 1 };
    const { rerender, onOpenTab, onOpenTokensPage } = setup({
      request: first,
      isWide: true,
    });
    expect(onOpenTab).toHaveBeenCalledTimes(1);
    expect(onOpenTab).toHaveBeenLastCalledWith(first);

    // The same request again, or the window narrowing after it, opens nothing
    rerender({ request: { ...first }, isWide: true });
    rerender({ request: first, isWide: false });
    expect(onOpenTab).toHaveBeenCalledTimes(1);
    expect(onOpenTokensPage).not.toHaveBeenCalled();

    const next = { category: 'eth' as const, at: 2 };
    rerender({ request: next, isWide: true });
    expect(onOpenTab).toHaveBeenCalledTimes(2);
    expect(onOpenTab).toHaveBeenLastCalledWith(next);
  });

  it("opens the tokens page at a phone's width, where the home has no tabs", () => {
    const { rerender, onOpenTab, onOpenTokensPage } = setup({
      request: { category: 'btc', at: 5 },
      isWide: false,
    });
    expect(onOpenTokensPage).toHaveBeenCalledTimes(1);
    expect(onOpenTab).not.toHaveBeenCalled();

    rerender({ request: { category: 'btc', at: 5 }, isWide: true });
    expect(onOpenTab).not.toHaveBeenCalled();
    expect(onOpenTokensPage).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a request', () => {
    const { rerender, onOpenTab, onOpenTokensPage } = setup({ isWide: true });
    rerender({ isWide: false });
    expect(onOpenTab).not.toHaveBeenCalled();
    expect(onOpenTokensPage).not.toHaveBeenCalled();
  });
});
