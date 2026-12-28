/** @jest-environment jsdom */
import type { ContextType, ReactNode } from 'react';

import { act, render } from '@testing-library/react';
import { createStore } from 'jotai';

import { EPageType } from '@onekeyhq/components/src/hocs/PageType/pageType';
import { SwapFromTokenHighlightContext } from '@onekeyhq/kit/src/components/SwapFromTokenHighlight';
import { TokenSwapHandoffContext } from '@onekeyhq/kit/src/components/TokenListView/TokenListViewContext';
import { activeAccountEpochAtom } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { HomeTradeDock } from './HomeTradePanel';

const mockSelectorStore = createStore();
let mockSceneName = 'home';
let mockAccount: Record<string, { id: string }> = {};
const mockFormProps: Array<Record<string, unknown>> = [];

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isWeb: true, isExtensionUiExpandTab: false },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  ...jest.requireActual<object>('react-native'),
  useWindowDimensions: () => ({ width: 1512, height: 982 }),
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => children;
  return {
    EPageType: { modal: 'modal' },
    ScrollView: Container,
    Stack: Container,
    XStack: Container,
    YStack: Container,
  };
});
// The Swap form is loaded lazily: record what the column asks of it.
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  __esModule: true,
  default: () =>
    jest.requireActual<typeof import('../../Swap/HomeTradeForm')>(
      '../../Swap/HomeTradeForm',
    ).default,
}));
jest.mock('../../Swap/pages/components/SwapMainLand', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    mockFormProps.push(props);
    return (
      <SwapFromTokenHighlightContext.Consumer>
        {(highlight) => (
          <div data-testid="home-swap-form">
            {highlight ? 'has highlight' : null}
          </div>
        )}
      </SwapFromTokenHighlightContext.Consumer>
    );
  },
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock('@onekeyhq/kit/src/components/ErrorBoundary', () => ({
  ErrorBoundarySimple: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<object>(
    '@onekeyhq/kit/src/states/jotai/contexts/accountSelector',
  ),
  useAccountSelectorContextData: () => ({ store: mockSelectorStore }),
  useActiveAccount: () => ({ activeAccount: mockAccount }),
  useAccountSelectorSceneInfo: () => ({ sceneName: mockSceneName }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<object>('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useSettingsAtom: () => [{}, () => {}],
}));

describe('the desktop home trade column', () => {
  afterEach(() => {
    mockSceneName = 'home';
    mockAccount = {};
    Object.assign(platformEnv, { isWeb: true, isExtensionUiExpandTab: false });
  });

  function renderDock() {
    let handoff: ContextType<typeof TokenSwapHandoffContext>;
    const dock = (showPanel: boolean) => (
      <HomeTradeDock showPanel={showPanel}>
        <TokenSwapHandoffContext.Consumer>
          {(onSwap) => {
            handoff = onSwap;
            return null;
          }}
        </TokenSwapHandoffContext.Consumer>
      </HomeTradeDock>
    );
    const params = {
      importFromToken: {
        networkId: 'sol--101',
        contractAddress: '',
        symbol: 'SOL',
        decimals: 9,
        isNative: true,
      },
    };
    const view = render(dock(true));
    const start = () => {
      let signal: AbortSignal | undefined;
      act(() => {
        signal = handoff?.beginSelection();
      });
      return signal;
    };
    return { view, dock, params, start, getHandoff: () => handoff };
  }

  it('revokes the previous press before a newer network check finishes', () => {
    const { view, params, getHandoff, start } = renderDock();
    const first = start();
    expect(first?.aborted).toBe(false);
    act(() => getHandoff()?.onSwap?.(params));
    expect(view.queryByText('has highlight')).not.toBeNull();
    const second = start();
    expect(first?.aborted).toBe(true);
    expect(second?.aborted).toBe(false);
    expect(view.queryByText('has highlight')).toBeNull();
    expect(mockFormProps.at(-1)?.swapInitParams).toBe(params);
    const third = start();
    expect(second?.aborted).toBe(true);
    expect(third?.aborted).toBe(false);
    view.unmount();
    expect(third?.aborted).toBe(true);
  });

  it('keeps the loaded form mounted until the next handoff commits', () => {
    const { view, params, getHandoff, start } = renderDock();
    start();
    act(() => getHandoff()?.onSwap?.(params));
    const form = view.getByTestId('home-swap-form');
    const reviewKey = mockFormProps.at(-1)?.reviewContextKey;
    start();
    expect(view.getByTestId('home-swap-form')).toBe(form);
    expect(mockFormProps.at(-1)?.reviewContextKey).toBe(reviewKey);
    expect(mockFormProps.at(-1)?.swapInitParams).toBe(params);
    expect(view.queryByText('has highlight')).toBeNull();
  });

  it('revokes pending checks when the column closes and reopens', () => {
    const { view, dock, getHandoff, start } = renderDock();
    const delayed = start();
    view.rerender(dock(false));
    expect(getHandoff()?.onSwap).toBeUndefined();
    expect(delayed?.aborted).toBe(true);
    view.rerender(dock(true));
    expect(delayed?.aborted).toBe(true);
    expect(view.queryByText('has highlight')).toBeNull();
  });

  it('leaves the URL account page outside the wallet selection scope', () => {
    mockSceneName = 'homeUrlAccount';
    const { view, dock, getHandoff } = renderDock();
    view.rerender(dock(false));
    expect(getHandoff()).toBeUndefined();
  });

  it('also highlights a handoff in the expanded extension tab', () => {
    Object.assign(platformEnv, { isWeb: false, isExtensionUiExpandTab: true });
    const { view, params, getHandoff, start } = renderDock();
    start();
    act(() => getHandoff()?.onSwap?.(params));
    expect(view.queryByText('has highlight')).not.toBeNull();
  });

  it('keeps only the latest modal selection and revokes it when the column opens', () => {
    const { view, dock, start, getHandoff } = renderDock();
    view.rerender(dock(false));
    expect(getHandoff()?.onSwap).toBeUndefined();
    const first = start();
    const second = start();
    expect(first?.aborted).toBe(true);
    expect(second?.aborted).toBe(false);
    view.rerender(dock(true));
    expect(second?.aborted).toBe(true);
    expect(view.queryByText('has highlight')).toBeNull();
  });

  it('revokes the previous selection on commit before the active account reloads', () => {
    const { view, dock, start, params, getHandoff } = renderDock();
    const press = start();
    act(() => getHandoff()?.onSwap?.(params));
    act(() => mockSelectorStore.set(activeAccountEpochAtom(), { 1: 1 }));
    expect(press?.aborted).toBe(false);
    expect(view.queryByText('has highlight')).not.toBeNull();

    // Two selections may commit while the old active account is still rendered.
    act(() => {
      mockSelectorStore.set(activeAccountEpochAtom(), { 0: 1 });
      expect(press?.aborted).toBe(true);
      mockSelectorStore.set(activeAccountEpochAtom(), { 0: 2 });
    });
    expect(view.queryByText('has highlight')).toBeNull();
    expect(mockFormProps.at(-1)?.swapInitParams).toBe(params);

    view.rerender(dock(false));
    const narrow = start();
    act(() => mockSelectorStore.set(activeAccountEpochAtom(), { 0: 3 }));
    expect(narrow?.aborted).toBe(true);
    expect(start()?.aborted).toBe(false);
  });

  it.each(['account', 'network'])(
    'forgets a selection after a %s round trip',
    (key) => {
      const { view, dock, start, params, getHandoff } = renderDock();
      const pending = start();
      act(() => getHandoff()?.onSwap?.(params));
      expect(view.queryByText('has highlight')).not.toBeNull();
      mockAccount = { [key]: { id: 'other' } };
      view.rerender(dock(true));
      mockAccount = {};
      view.rerender(dock(true));
      expect(pending?.aborted).toBe(true);
      expect(view.queryByText('has highlight')).toBeNull();
      expect(mockFormProps.at(-1)?.swapInitParams).not.toBe(params);
    },
  );

  it('asks for a Swap & Bridge-only form: no Market / Limit selector, and no Limit, TWAP or Stock order replayed from history', () => {
    render(<HomeTradeDock showPanel>{null}</HomeTradeDock>);
    // The modal page type is what keeps the Market / Limit selector out.
    expect(mockFormProps.at(-1)).toMatchObject({
      swapBridgeOnly: true,
      pageType: EPageType.modal,
    });
  });
});
