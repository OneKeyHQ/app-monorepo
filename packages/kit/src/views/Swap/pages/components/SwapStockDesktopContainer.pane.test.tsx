/** @jest-environment jsdom */
// Where the Stocks page puts the company header: over the trade ticket on an
// iPad, whichever way it is turned, and over the chart on a foldable iPhone.

import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { render } from '@testing-library/react';

import { SwapStockMobileContainer } from './SwapStockDesktopContainer';

import type { ISwapFormPane } from '../../utils/swapTradePaneLayout';

function mockAutoStub(overrides: Record<string, unknown> = {}) {
  const stub = () => null;
  return new Proxy(overrides, {
    get: (target, key): unknown => {
      if (key === '__esModule') return true;
      if (key === 'then') return undefined;
      return typeof key === 'string' && key in target ? target[key] : stub;
    },
  });
}
function mockPassThrough({ children }: { children?: ReactNode }) {
  return children;
}
function mockBox(testID: string) {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return function MockBox({ children }: { children?: ReactNode }) {
    return createElement('div', { 'data-testid': testID }, children);
  };
}

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () =>
  mockAutoStub(),
);
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/components/AmountInput', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/hooks/useDebounce', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () =>
  mockAutoStub({ usePromiseResult: () => ({ result: undefined }) }),
);
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => mockAutoStub());
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () =>
  mockAutoStub({
    useSwapFromTokenAmountAtom: () => [undefined, jest.fn()],
    useSwapToTokenAmountAtom: () => [undefined, jest.fn()],
  }),
);
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => mockAutoStub());
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/components/TokenInputSection/TokenList',
  () => mockAutoStub(),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/components/TradeTypeSelector',
  () => mockAutoStub(),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType',
  () => mockAutoStub(),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext',
  () => mockAutoStub(),
);
jest.mock('@onekeyhq/kit/src/views/Swap/components/SwapStockGetMore', () =>
  mockAutoStub(),
);
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapStockIncomingFunds',
  () => mockAutoStub(),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () =>
  mockAutoStub({
    useInAppNotificationAtom: () => [{ swapHistoryPendingList: [] }],
  }),
);
jest.mock('@onekeyhq/shared/src/routes', () => mockAutoStub());
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => mockAutoStub());
jest.mock('@onekeyhq/shared/types', () => mockAutoStub());
jest.mock('@onekeyhq/shared/src/locale', () => ({ ETranslations: {} }));
jest.mock('react-intl', () => mockAutoStub());
jest.mock('../../components/SwapAmountKeyboardBar', () => mockAutoStub());
jest.mock('../../components/SwapRateDifferenceText', () => mockAutoStub());
jest.mock('../../components/SwapRecentTokenPairsGroup', () => mockAutoStub());
jest.mock('../../components/SwapThirdPartyNotice', () => mockAutoStub());
jest.mock('../../hooks/swapStockChannelUtils', () => mockAutoStub());
jest.mock('../../hooks/swapStockFiatValueUtils', () => mockAutoStub());
jest.mock('../../hooks/useRefreshQuoteWhenStockMarketReopens', () =>
  mockAutoStub(),
);
jest.mock('../../hooks/useSwapAccount', () => mockAutoStub());
jest.mock('../../hooks/useSwapAccount.utils', () => mockAutoStub());
jest.mock('../../hooks/useSwapLocalDataVisibility', () => mockAutoStub());
jest.mock('../../hooks/useSwapPercentageBarFlag', () => mockAutoStub());
jest.mock('../../hooks/useSwapStockChannel', () => mockAutoStub());
jest.mock('../../hooks/useSwapStockTradeInputs', () => mockAutoStub());
jest.mock('../../utils/swapBalanceActionUtils', () => mockAutoStub());
jest.mock('../../utils/swapDesktopCardShadow', () => mockAutoStub());
jest.mock('../../utils/swapMarketHistory', () => mockAutoStub());
jest.mock('../../utils/swapStockReviewUtils', () => mockAutoStub());
jest.mock('../../utils/swapStockTradeControl', () => mockAutoStub());
jest.mock('./SwapActionsState', () => mockAutoStub());
jest.mock('./SwapAmountKeypad', () => mockAutoStub());
jest.mock('./SwapAmountKeypadContext', () =>
  mockAutoStub({
    useSwapAmountKeypadPane: () => ({}),
    useSwapAmountKeypadStore: () => undefined,
  }),
);
jest.mock('./SwapHeaderRightActionContainer', () => mockAutoStub());
jest.mock('./SwapHistoryTradeAgainContext', () => mockAutoStub());
jest.mock('./SwapInputActions', () => mockAutoStub());
jest.mock('./SwapInputContainer', () => mockAutoStub());
jest.mock('./SwapPendingHistoryList', () => mockAutoStub());
jest.mock('./SwapQuoteResult', () => mockAutoStub());
jest.mock('./SwapStockDesktopContainer.utils', () => mockAutoStub());
jest.mock('./SwapStockMarketPanel', () =>
  mockAutoStub({
    SwapStockMobileHeader: mockBox('company'),
    SwapStockMarketPanel: mockBox('chart'),
  }),
);
jest.mock('./SwapStockMarketProvider', () =>
  mockAutoStub({ SwapStockMarketProvider: mockPassThrough }),
);
jest.mock('./SwapStockPositions', () =>
  mockAutoStub({ SwapStockPositionsProvider: mockPassThrough }),
);
jest.mock('./SwapStockTradeAlert', () => mockAutoStub());
jest.mock('./SwapStockTradeAlertUtils', () => mockAutoStub());
jest.mock('./SwapStockTradeProvider', () =>
  mockAutoStub({
    SwapStockTradeProvider: mockPassThrough,
    useSwapStockTradeContext: () => ({}),
  }),
);
jest.mock('./SwapTipsContainer', () => mockAutoStub());
jest.mock('./useStockEstimatedReceiveModel', () => mockAutoStub());
jest.mock('./SwapTwoPane', () => {
  const { Children, createElement } =
    jest.requireActual<typeof import('react')>('react');
  return {
    SWAP_TWO_PANE_GAP: 20,
    // The ticket itself needs the whole trade state, so a marker stands in for
    // it: it is the one child that takes a `tradeSide`.
    SwapTwoPaneForm: ({ children }: { children?: ReactNode }) =>
      createElement(
        'div',
        { 'data-testid': 'form-column' },
        Children.map(children, (child) =>
          child && 'tradeSide' in (child as ReactElement<object>).props
            ? createElement('div', { 'data-testid': 'ticket' })
            : child,
        ),
      ),
    SwapTwoPaneSide: mockBox('side-column'),
  };
});
jest.mock('@onekeyhq/components', () => {
  return mockAutoStub({
    XStack: mockPassThrough,
    YStack: mockPassThrough,
    Keyboard: { AwareScrollView: mockPassThrough },
  });
});

const IPAD_LANDSCAPE = { isHidden: false, isEven: true, topInset: 64 };
const IPAD_PORTRAIT = { isHidden: true, isEven: true, topInset: 0 };
const FOLDABLE = { isHidden: false, isEven: false, topInset: 0 };

function renderOrder(pane: ISwapFormPane) {
  const { container } = render(
    <SwapStockMobileContainer
      {...({ pane } as ComponentProps<typeof SwapStockMobileContainer>)}
    />,
  );
  return Array.from(container.querySelectorAll('[data-testid]'), (node) => {
    const column = node.parentElement?.closest('[data-testid]');
    const name = node.getAttribute('data-testid');
    return column ? `${column.getAttribute('data-testid')} > ${name}` : name;
  });
}

it('an iPad in landscape has the company over the ticket, and only the chart beside it', () => {
  expect(renderOrder(IPAD_LANDSCAPE)).toEqual([
    'form-column',
    'form-column > company',
    'form-column > ticket',
    'side-column',
    'side-column > chart',
  ]);
});

it('an upright iPad has the company over the ticket', () => {
  expect(renderOrder(IPAD_PORTRAIT)).toEqual([
    'company',
    'form-column',
    'form-column > ticket',
    'side-column',
    'side-column > chart',
  ]);
});

it('a foldable iPhone has the company over the chart, then the ticket', () => {
  expect(renderOrder(FOLDABLE)).toEqual([
    'side-column',
    'side-column > company',
    'side-column > chart',
    'form-column',
    'form-column > ticket',
  ]);
});
