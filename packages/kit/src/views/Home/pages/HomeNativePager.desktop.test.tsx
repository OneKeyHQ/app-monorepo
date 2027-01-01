/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { HomeNativePager } from './HomeNativePager';

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('react-native', () => ({ View: 'div' }));
jest.mock('react-native-pager-view', () => ({
  WebCollapsiblePagerView: ({
    header,
    headerHeight,
  }: {
    header: ReactNode;
    headerHeight?: number;
  }) => (
    <div data-testid="pager" data-height={headerHeight}>
      {header}
    </div>
  ),
}));
jest.mock('../../../components/AppPager/useAppPagerController', () => ({
  useAppPagerController: () => ({}),
}));

function pager(banner: boolean) {
  return (
    <HomeNativePager
      tabs={[]}
      renderHeader={() => <div>{banner ? 'Banner' : null}</div>}
      renderTabBar={() => null}
      onTabChange={jest.fn()}
    />
  );
}

describe('desktop wallet header', () => {
  const originalObserver = globalThis.ResizeObserver;
  afterEach(() => {
    globalThis.ResizeObserver = originalObserver;
    jest.restoreAllMocks();
  });

  it('updates the pager before an observer tick and tracks later resizes', () => {
    let extraHeight = 0;
    jest
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return (this.textContent ? 216 : 112) + extraHeight;
      });
    let resize: () => void;
    const disconnect = jest.fn();
    globalThis.ResizeObserver = jest
      .fn()
      .mockImplementation((callback: () => void) => {
        resize = callback;
        return { observe: jest.fn(), disconnect };
      });
    const view = render(pager(true));
    const height = () => view.getByTestId('pager').getAttribute('data-height');
    expect(height()).toBe('216');
    view.rerender(pager(false));
    expect(height()).toBe('112');
    view.rerender(pager(true));
    expect(height()).toBe('216');
    extraHeight = 68;
    act(() => resize());
    expect(height()).toBe('284');
    disconnect.mockClear();
    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('keeps SDK measurement on the web', () => {
    platformEnv.isDesktop = false;
    const view = render(pager(true));
    expect(view.getByTestId('pager').hasAttribute('data-height')).toBe(false);
    platformEnv.isDesktop = true;
  });
});
