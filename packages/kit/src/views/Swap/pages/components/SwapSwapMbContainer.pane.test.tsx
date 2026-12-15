/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import SwapSwapMbContainer from './SwapSwapMbContainer';

let mockRowLayout: ((event: unknown) => void) | undefined;
let mockTab = 'swap';
let mockOpenProviderList: (() => void) | undefined;

function mockView(testID?: string) {
  return ({
    children,
    onLayout,
  }: {
    children?: ReactNode;
    onLayout?: (event: unknown) => void;
  }) => {
    if (testID && onLayout) mockRowLayout = onLayout;
    return <div data-testid={testID}>{children}</div>;
  };
}

jest.mock('@onekeyhq/components', () => ({
  EPageType: { modal: 'modal' },
  Keyboard: { AwareScrollView: mockView() },
  XStack: mockView('row'),
  YStack: mockView(),
  useScrollContentTabBarOffset: () => 0,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => [mockTab],
}));
jest.mock('./SwapQuoteResult', () => ({
  __esModule: true,
  default: ({ onOpenProviderList }: { onOpenProviderList?: () => void }) => {
    mockOpenProviderList = onOpenProviderList;
    return null;
  },
}));
jest.mock('./SwapAmountKeypadContext', () => ({
  useSwapAmountKeypadPane: () => ({ hasKeypad: false }),
  useSwapAmountKeypadStore: () => undefined,
}));
jest.mock('./SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryScrollToTop: () => undefined,
}));
jest.mock('../../components/LimitDesktopOrderPanel', () => () => (
  <div data-testid="orders" />
));
jest.mock('../../components/SwapProviderListPanel', () => () => (
  <div data-testid="providers" />
));
jest.mock('../../components/SwapOrderTypeSelect', () => () => null);
jest.mock('../../components/SwapRecentTokenPairsGroup', () => () => null);
jest.mock('../../components/SwapThirdPartyNotice', () => ({
  SwapThirdPartyNotice: () => null,
}));
jest.mock('./LimitInfoContainer', () => () => null);
jest.mock('./SwapActionsState', () => () => null);
jest.mock('./SwapAlertContainer', () => () => null);
jest.mock('./SwapProTabListContainer', () => () => null);
jest.mock('./SwapQuoteInput', () => () => null);
jest.mock('./SwapQuoteStockMarketStatusAlert', () => ({
  SwapQuoteStockMarketStatusAlert: () => null,
}));
jest.mock('./SwapTipsContainer', () => () => null);

const openProviderList = jest.fn();

function renderContainer(tab: ESwapTabSwitchType, isHidden = false) {
  mockTab = tab;
  const Container = SwapSwapMbContainer as unknown as (
    props: Record<string, unknown>,
  ) => ReactNode;
  const view = render(
    <Container
      alerts={{ states: [] }}
      onOpenProviderList={openProviderList}
      pane={{ isHidden, isEven: true, topInset: isHidden ? 0 : 64 }}
    />,
  );
  act(() => mockRowLayout?.({ nativeEvent: { layout: { width: 1200 } } }));
  return view;
}

describe('the provider list beside the swap form', () => {
  it.each([ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE])(
    'lists the providers beside %s, so its quote row need not open them',
    (tab) => {
      expect(renderContainer(tab).queryByTestId('providers')).not.toBeNull();
      expect(mockOpenProviderList).toBeUndefined();
    },
  );

  it('shows Limit orders beside the form, so the Limit quote row still opens the providers', () => {
    const view = renderContainer(ESwapTabSwitchType.LIMIT);
    expect(view.queryByTestId('orders')).not.toBeNull();
    expect(mockOpenProviderList).toBe(openProviderList);
  });

  it('opens the providers from the quote row while the panel is hidden', () => {
    renderContainer(ESwapTabSwitchType.SWAP, true);
    expect(mockOpenProviderList).toBe(openProviderList);
  });
});
