/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { DeFiAssetsTab } from './DeFiAssetsTab';
import { PortfolioPhoneDesignContext } from './portfolioPhoneDesign';

import type { IEarnProtocolView } from './earnPositionModel';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Empty: ({ title }: { title: string }) => <div>empty: {title}</div>,
    Spinner: () => <div>loading</div>,
    Stack: Box,
    YStack: Box,
  };
});
jest.mock('../../../components/EarnEmptyState', () => ({
  EarnEmptyState: ({
    ghost,
    title,
    action,
  }: {
    ghost?: string;
    title: string;
    action?: { label: string; onPress: () => void };
  }) => (
    <div>
      {ghost} empty state: {title}
      {action ? (
        <button type="button" onClick={action.onPress}>
          {action.label}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('../useCardFocus', () => ({
  useCardFocus: () => ({
    flashKeys: new Set(),
    registerAnchor: () => undefined,
    scrollToCards: () => false,
    flashCards: () => false,
  }),
  useFocusRequestOnce: () => undefined,
}));
jest.mock('./EarnPositionProtocolList', () => ({
  EarnPositionProtocolList: ({
    protocols,
  }: {
    protocols: IEarnProtocolView[];
  }) => <div>cards {protocols.length}</div>,
}));
jest.mock('./GroupRow', () => ({
  useGroupExpansion: () => ({
    isExpanded: () => false,
    open: () => undefined,
    toggle: () => undefined,
  }),
}));
jest.mock('./PortfolioPhoneTop', () => ({
  PortfolioPhoneShares: ({ protocols }: { protocols: IEarnProtocolView[] }) => (
    <div>shares of {protocols.length}</div>
  ),
}));
jest.mock('./sentDeposits.utils', () => ({
  withSentDepositCards: (
    protocols: IEarnProtocolView[],
    sent: IEarnProtocolView[],
  ) => [...sent, ...protocols],
}));

const NO_CARDS: IEarnProtocolView[] = [];
const pendingCard = {
  key: 'evm--8453-morpho',
  protocol: 'morpho',
  networkId: 'evm--8453',
  name: 'Morpho',
  value: { value: 0, hasAvailableValue: false, hasUnavailableValue: false },
  positions: [],
} satisfies IEarnProtocolView;

function renderTab(
  props: Partial<Parameters<typeof DeFiAssetsTab>[0]>,
  isPhoneDesign = true,
) {
  return render(
    <PortfolioPhoneDesignContext.Provider value={isPhoneDesign}>
      <DeFiAssetsTab
        protocols={NO_CARDS}
        isLoading={false}
        pendingCountByProvider={{}}
        networkFilter={<span>network filter</span>}
        {...props}
      />
    </PortfolioPhoneDesignContext.Provider>,
  );
}

it("keeps the empty bar over the list's own outlines and No positions yet (P157)", () => {
  renderTab({});
  expect(screen.getByText('network filter')).toBeTruthy();
  expect(screen.getByText('shares of 0')).toBeTruthy();
  expect(
    screen.getByText(
      'group empty state: earn_portfolio_no_positions_yet__title',
    ),
  ).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('offers to clear a network filter that left nothing', () => {
  const clear = jest.fn();
  renderTab({ isNetworkFiltered: true, onClearNetworkFilter: clear });
  expect(
    screen.getByText('group empty state: market.no_positions'),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'global.clear' }));
  expect(clear).toHaveBeenCalledTimes(1);
});

it('shows neither split nor empty state while reading or after a failed read (P158)', () => {
  const view = renderTab({ isLoading: true });
  expect(screen.getByText('loading')).toBeTruthy();
  expect(screen.queryByText(/^shares of/)).toBeNull();
  expect(screen.queryByText(/empty state/)).toBeNull();
  view.rerender(
    <PortfolioPhoneDesignContext.Provider value>
      <DeFiAssetsTab
        protocols={NO_CARDS}
        isLoading={false}
        isUnavailable
        pendingCountByProvider={{}}
        networkFilter={null}
      />
    </PortfolioPhoneDesignContext.Provider>,
  );
  expect(screen.queryByText(/^shares of/)).toBeNull();
  expect(screen.queryByText(/empty state/)).toBeNull();
});

it("leaves a sent deposit's Pending card out of the split (P406)", () => {
  renderTab({ sentDepositCards: [pendingCard] });
  expect(screen.getByText('shares of 0')).toBeTruthy();
  expect(screen.getByText('cards 1')).toBeTruthy();
  expect(screen.queryByText(/empty state/)).toBeNull();
});

it("keeps the earlier phone layout's illustration with the portfolio phase off", () => {
  renderTab(
    { isNetworkFiltered: true, onClearNetworkFilter: jest.fn() },
    false,
  );
  expect(screen.getByText('empty: earn_no_assets_deposited')).toBeTruthy();
  expect(screen.queryByText(/^shares of/)).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
