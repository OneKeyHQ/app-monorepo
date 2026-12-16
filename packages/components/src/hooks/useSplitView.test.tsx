/** @jest-environment jsdom */
/* oxlint-disable react/jsx-no-constructed-context-values */

import type { ReactNode } from 'react';

import { renderHook } from '@testing-library/react';

import { InPagePaneContext } from './useInPageTwoColumn';
import { useIsSplitView } from './useOrientation';
import { useIsSplitDetailActive, useIsSplitMainActive } from './useSplitView';

import type { IInPagePane } from './useInPageTwoColumn';

jest.mock('./useOrientation', () => ({
  useIsSplitView: jest.fn(() => true),
}));

const mockedUseIsSplitView = jest.mocked(useIsSplitView);

function inPane(pane: IInPagePane | undefined) {
  return ({ children }: { children: ReactNode }) => (
    <InPagePaneContext.Provider value={pane}>
      {children}
    </InPagePaneContext.Provider>
  );
}

describe('split activity inside an in-page two-column layout', () => {
  beforeEach(() => {
    mockedUseIsSplitView.mockReturnValue(true);
  });

  it('treats the primary column as the active main pane', () => {
    const { result } = renderHook(() => useIsSplitMainActive(), {
      wrapper: inPane('primary'),
    });
    expect(result.current).toBe(true);
  });

  it('treats the secondary column as the active detail pane', () => {
    const { result } = renderHook(() => useIsSplitDetailActive(), {
      wrapper: inPane('secondary'),
    });
    expect(result.current).toBe(true);
  });

  it('does not mark the primary column as a detail pane', () => {
    const { result } = renderHook(() => useIsSplitDetailActive(), {
      wrapper: inPane('primary'),
    });
    expect(result.current).toBe(false);
  });

  it('stays inactive outside any column', () => {
    const { result } = renderHook(() => useIsSplitMainActive(), {
      wrapper: inPane(undefined),
    });
    expect(result.current).toBe(false);
  });

  // An Android tablet or foldable is not in the legacy split view by itself.
  it('does not depend on the legacy split view', () => {
    mockedUseIsSplitView.mockReturnValue(false);
    const { result } = renderHook(
      () => [useIsSplitMainActive(), useIsSplitDetailActive()],
      { wrapper: inPane('primary') },
    );
    expect(result.current).toEqual([true, false]);
  });
});
