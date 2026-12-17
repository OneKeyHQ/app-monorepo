/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import SwapTwapContainer from './SwapTwapContainer';

let mockAmount = '';
let mockPressPosition: ((token: ISwapToken) => void) | undefined;
const mockListMounts = jest.fn();
const mockScrollTo = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  const Stack = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    EPageType: { modal: 'modal' },
    Keyboard: {
      AwareScrollView: forwardRef(
        ({ children }: { children?: ReactNode }, ref) => {
          useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
          return <div>{children}</div>;
        },
      ),
    },
    ScrollView: Stack,
    SizableText: Stack,
    XStack: Stack,
    YStack: Stack,
    useMedia: () => ({ gtLg: false }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapActions: () => ({ current: {} }),
  useSwapFromTokenAmountAtom: () => [{}, jest.fn()],
  useSwapToTokenAmountAtom: () => [{}, jest.fn()],
  useSwapProEnableCurrentSymbolAtom: () => [false],
}));
jest.mock('../components/SwapPreQuoteIntro', () => ({}));
jest.mock('../components/SwapThirdPartyNotice', () => ({}));
jest.mock('../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({}),
}));
jest.mock('../pages/components/SwapAmountKeypadContext', () => ({
  useSwapAmountKeypadPane: () => ({}),
}));
jest.mock('../pages/components/SwapHeaderRightActionContainer', () => ({}));
jest.mock('../pages/components/SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryScrollToTop: () => undefined,
}));
jest.mock('../pages/components/SwapProTabListContainer', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  function MockLists({
    onTokenPress,
    customOpenOrdersContent,
    customOrderHistoryContent,
  }: {
    onTokenPress: (token: ISwapToken) => void;
    customOpenOrdersContent: ReactNode;
    customOrderHistoryContent: ReactNode;
  }) {
    mockPressPosition = onTokenPress;
    useEffect(() => {
      mockListMounts();
    }, []);
    return (
      <div data-testid="lists">
        {customOpenOrdersContent}
        {customOrderHistoryContent}
      </div>
    );
  }
  return { __esModule: true, default: MockLists };
});
jest.mock('../pages/components/SwapQuoteInput', () => () => null);
jest.mock('../pages/components/SwapTipsContainer', () => () => null);
jest.mock('./components/TwapFormControls', () => ({
  TwapPriceProtectionCard: () => null,
  TwapProviderAndActionSection: () => null,
  TwapScheduleControls: () => null,
}));
jest.mock('./components/TwapOrderListPanel', () => ({
  TwapDesktopOrderPanel: () => <div data-testid="orders beside" />,
  TwapOrderList: ({ type }: { type: string }) => <span>{type}</span>,
}));
jest.mock('./components/TwapSchedulePreview', () => ({
  TwapSchedulePreviewCard: () => <div data-testid="schedule beside" />,
}));
jest.mock('./dialogs/TwapReviewDialog', () => ({}));
jest.mock('./hooks/useSwapTwapOrders', () => ({
  useSwapTwapOrders: () => ({ orders: [], openOrders: [], historyOrders: [] }),
}));
jest.mock('./hooks/useSwapTwapQuote', () => ({
  useSwapTwapQuote: () => ({ fromAmount: mockAmount }),
}));

const LANDSCAPE = { isHidden: false, isEven: true, topInset: 64 };
const UPRIGHT = { isHidden: true, isEven: true, topInset: 0 };
const selectToken = jest.fn();

function container(pane: typeof LANDSCAPE | undefined, amount = '') {
  mockAmount = amount;
  const Container = SwapTwapContainer as unknown as (
    props: Record<string, unknown>,
  ) => ReactNode;
  // A new amount reaches the memoized container as a new prop here.
  return <Container pane={pane} amount={amount} onTokenPress={selectToken} />;
}

const shown = () =>
  ['orders beside', 'schedule beside', 'lists'].filter((id) =>
    screen.queryByTestId(id),
  );

describe('the TWAP orders on a tablet', () => {
  beforeEach(() => jest.clearAllMocks());

  it('are listed below the form too, with or without an amount', () => {
    const view = render(container(LANDSCAPE));
    expect(shown()).toEqual(['orders beside', 'lists']);
    expect(screen.getByTestId('lists').textContent).toBe('openhistory');
    view.rerender(container(LANDSCAPE, '1'));
    expect(shown()).toEqual(['schedule beside', 'lists']);
    view.rerender(container(UPRIGHT, '1'));
    expect(shown()).toEqual(['lists']);
    view.rerender(container(UPRIGHT));
    expect(shown()).toEqual(['lists']);
    expect(mockListMounts).toHaveBeenCalledTimes(1);
  });

  it('leave the list hidden on phones while an amount is typed', () => {
    const view = render(container(undefined));
    expect(shown()).toEqual(['lists']);
    view.rerender(container(undefined, '1'));
    expect(shown()).toEqual([]);
  });

  it('return to the form when a position below it is picked', () => {
    render(container(LANDSCAPE));
    const token = { symbol: 'ETH' } as ISwapToken;
    act(() => mockPressPosition?.(token));
    expect(selectToken).toHaveBeenCalledWith(token);
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });
});
