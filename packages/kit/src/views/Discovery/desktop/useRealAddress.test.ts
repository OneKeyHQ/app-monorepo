/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { webviewRefs } from '../utils/explorerUtils';

import { useRealAddress } from './useRealAddress';

import type { IWebTab } from '../types';

const mockOnNavigation = jest.fn();
const mockFlags: Record<string, number> = {};
jest.mock('../../../states/jotai/contexts/discovery', () => ({
  get lastNavigationFlags() {
    return mockFlags;
  },
  useBrowserAction: () => ({ current: { onNavigation: mockOnNavigation } }),
}));
jest.mock('../utils/explorerUtils', () => ({ webviewRefs: {} }));

const A = 'https://example.com/';
const B = 'https://example.org/';
const page = { url: A, loading: false };
const view = Object.assign(document.createElement('div'), {
  isLoadingMainFrame: () => page.loading,
  getURL: () => page.url,
  getTitle: () => 'Example',
  canGoBack: () => false,
  canGoForward: () => true,
});
const arrive = (url: string, event = 'did-navigate') => {
  page.url = url;
  view.dispatchEvent(new Event(event));
};
const show = (url: string) =>
  renderHook(
    (props: { url: string }) =>
      useRealAddress({ id: 'a', ...props } as IWebTab),
    {
      initialProps: { url },
    },
  );

describe('useRealAddress', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    Object.assign(page, { url: A, loading: false });
    mockFlags.a = 0;
    Object.assign(webviewRefs, { a: { innerRef: view } });
  });
  afterEach(() => jest.useRealTimers());

  it('says nothing while the address is the real one', () => {
    show(A);
    arrive(A);
    jest.advanceTimersByTime(2000);
    expect(mockOnNavigation).not.toHaveBeenCalled();
  });

  it.each(['did-navigate', 'did-navigate-in-page', 'did-stop-loading'])(
    'gives the real address once the app takes one again: %s',
    (event) => {
      show(B);
      page.url = B;
      jest.advanceTimersByTime(2000);
      mockFlags.a = Date.now();
      arrive(A, event);
      jest.advanceTimersByTime(499);
      expect(mockOnNavigation).not.toHaveBeenCalled();
      jest.advanceTimersByTime(50);
      expect(mockOnNavigation.mock.calls).toEqual([
        [expect.objectContaining({ id: 'a', url: A, isInPlace: true })],
        [{ id: 'a', loading: false }],
      ]);
    },
  );

  it('waits while the site is on its way elsewhere, not while the page there loads', () => {
    show(B);
    page.url = B;
    jest.advanceTimersByTime(2000);
    page.loading = true;
    view.dispatchEvent(
      Object.assign(new Event('did-start-navigation'), { isMainFrame: true }),
    );
    arrive(A, 'did-navigate-in-page');
    jest.advanceTimersByTime(2000);
    expect(mockOnNavigation).not.toHaveBeenCalled();
    arrive(A);
    jest.advanceTimersByTime(50);
    expect(mockOnNavigation.mock.calls[1]).toEqual([
      { id: 'a', loading: true },
    ]);
  });

  it('leaves the address of a page that did not open', () => {
    show(B);
    arrive('about:blank');
    jest.advanceTimersByTime(2000);
    expect(mockOnNavigation).not.toHaveBeenCalled();
  });

  it('stops with the tab', () => {
    const { unmount } = show(B);
    arrive(A);
    unmount();
    arrive(A);
    jest.advanceTimersByTime(2000);
    expect(mockOnNavigation).not.toHaveBeenCalled();
  });
});
