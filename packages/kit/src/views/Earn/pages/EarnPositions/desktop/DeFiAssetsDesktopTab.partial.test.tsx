/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { DeFiAssetsDesktopTab } from './DeFiAssetsDesktopTab';

import type { IEarnProtocolView } from '../mobile/earnPositionModel';

jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    onPress,
  }: {
    children: React.ReactNode;
    onPress: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
  Spinner: () => <div>loading</div>,
  // The product's empty state, showing what it was given
  Empty: ({
    testID,
    illustration,
    title,
    buttonProps,
  }: {
    testID?: string;
    illustration?: string;
    title?: React.ReactNode;
    buttonProps?: { onPress?: () => void; children?: React.ReactNode };
  }) => (
    <div data-testid={testID} data-illustration={illustration}>
      <span>{title}</span>
      {buttonProps ? (
        <button type="button" onClick={buttonProps.onPress}>
          {buttonProps.children}
        </button>
      ) : null}
    </div>
  ),
  SizableText: ({ children }: { children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Stack: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  YStack: ({
    children,
    testID,
    'aria-hidden': ariaHidden,
  }: {
    children?: React.ReactNode;
    testID?: string;
    'aria-hidden'?: boolean;
  }) => (
    <div data-testid={testID} aria-hidden={ariaHidden}>
      {children}
    </div>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: Record<string, string | number>,
    ) => (values ? `${id} ${JSON.stringify(values)}` : id),
  }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => null,
}));
jest.mock('../mobile/GroupRow', () => ({
  GroupRow: ({
    name,
    subtitle,
    children,
  }: {
    name: string;
    subtitle?: string;
    children: React.ReactNode;
  }) => (
    <div>
      {name}
      {subtitle ? (
        <span data-testid={`subtitle-${name}`}>{subtitle}</span>
      ) : null}
      {children}
    </div>
  ),
  useGroupExpansion: () => ({ isExpanded: () => true, open: () => undefined }),
}));
jest.mock('../mobile/useRepeatedProtocolNetworkNames', () => ({
  useRepeatedProtocolNetworkNames: () => new Map(),
}));
jest.mock('../useCardFocus', () => ({
  useCardFocus: () => ({
    flashKeys: new Set(),
    registerAnchor: () => undefined,
    scrollToCards: () => undefined,
    flashCards: () => undefined,
  }),
  useFocusRequestOnce: () => undefined,
}));
jest.mock('./EarnPortfolioOverview', () => ({
  EarnPortfolioOverview: ({ protocols }: { protocols: unknown[] }) => (
    <div data-count={protocols.length}>total overview</div>
  ),
}));
jest.mock('./EarnPositionDesktopBlock', () => ({
  EarnPositionDesktopBlock: () => <div>position</div>,
}));

const initialIsNative = platformEnv.isNative;
beforeEach(() => {
  platformEnv.isNative = false;
});
afterEach(() => {
  platformEnv.isNative = initialIsNative;
});

it('shows available protocols during an incomplete read without showing a partial total', () => {
  const protocol: IEarnProtocolView = {
    key: 'aave:evm--1',
    name: 'Aave',
    protocol: 'aave',
    networkId: 'evm--1',
    value: { value: 1, hasAvailableValue: true, hasUnavailableValue: false },
    positions: [],
  };
  const props = {
    protocols: [protocol],
    pendingCountByProvider: {},
    onManage: () => undefined,
    onRedeem: () => undefined,
  };
  const view = render(<DeFiAssetsDesktopTab {...props} isLoading />);
  expect(screen.getByText('Aave')).toBeTruthy();
  expect(screen.getByText('loading')).toBeTruthy();
  expect(screen.queryByText('total overview')).toBeNull();
  view.rerender(<DeFiAssetsDesktopTab {...props} isLoading={false} />);
  expect(screen.getByText('total overview')).toBeTruthy();
  view.rerender(
    <DeFiAssetsDesktopTab {...props} isLoading={false} isUnavailable />,
  );
  expect(screen.getByText('Aave')).toBeTruthy();
  expect(screen.queryByText('loading')).toBeNull();
  expect(screen.queryByText('total overview')).toBeNull();
});

it('does not show empty or loading when the market data is unavailable', () => {
  render(
    <DeFiAssetsDesktopTab
      protocols={[]}
      pendingCountByProvider={{}}
      isLoading={false}
      isUnavailable
    />,
  );
  expect(screen.queryByText('loading')).toBeNull();
  expect(screen.queryByText('empty')).toBeNull();
  expect(screen.queryByText('total overview')).toBeNull();
});

it("uses the desktop empty design off native and the product's empty state on native, leaving loading and error unchanged", () => {
  const props = { protocols: [], pendingCountByProvider: {} };
  const view = render(<DeFiAssetsDesktopTab {...props} isLoading />);
  expect(screen.getByText('loading')).toBeTruthy();
  expect(screen.queryByTestId('earn-desktop-portfolio-empty')).toBeNull();
  view.rerender(<DeFiAssetsDesktopTab {...props} isLoading={false} />);
  expect(screen.getByTestId('earn-desktop-portfolio-empty')).toBeTruthy();
  expect(
    screen.getByText('earn_portfolio_no_positions_yet__title'),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'global.clear' })).toBeNull();
  expect(
    screen
      .getByTestId('earn-desktop-portfolio-empty-cards')
      .getAttribute('aria-hidden'),
  ).toBe('true');
  expect(
    screen.getByTestId('earn-desktop-portfolio-empty-card-0'),
  ).toBeTruthy();
  expect(
    screen.getByTestId('earn-desktop-portfolio-empty-card-1'),
  ).toBeTruthy();
  view.rerender(
    <DeFiAssetsDesktopTab {...props} isLoading={false} isUnavailable />,
  );
  expect(screen.queryByTestId('earn-desktop-portfolio-empty')).toBeNull();
  platformEnv.isNative = true;
  view.rerender(<DeFiAssetsDesktopTab {...props} isLoading={false} />);
  // As every Earn list: its picture over one line, and no rows drawn as
  // outlines, which read as a list still loading
  expect(screen.getByTestId('earn-list-empty').dataset.illustration).toBe(
    'BlockCoins',
  );
  expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
  expect(screen.getByText('earn_no_assets_deposited')).toBeTruthy();
  expect(screen.queryByTestId('earn-desktop-portfolio-empty')).toBeNull();
  const onClear = jest.fn();
  view.rerender(
    <DeFiAssetsDesktopTab
      {...props}
      isLoading={false}
      isNetworkFiltered
      onClearNetworkFilter={onClear}
    />,
  );
  expect(screen.getByText('market.no_positions')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'global.reset' }));
  expect(onClear).toHaveBeenCalledTimes(1);
});

it('lets a desktop user clear the network filter from the empty state', () => {
  const props = {
    protocols: [],
    pendingCountByProvider: {},
    isNetworkFiltered: true,
    onClearNetworkFilter: jest.fn(),
  };
  const view = render(<DeFiAssetsDesktopTab {...props} isLoading />);
  expect(screen.getByText('loading')).toBeTruthy();
  expect(screen.queryByText('empty')).toBeNull();
  view.rerender(<DeFiAssetsDesktopTab {...props} isLoading={false} />);
  expect(screen.getByTestId('earn-desktop-portfolio-empty')).toBeTruthy();
  expect(screen.getByText('market.no_positions')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'global.clear' }));
  expect(props.onClearNetworkFilter).toHaveBeenCalledTimes(1);
  view.rerender(
    <DeFiAssetsDesktopTab {...props} isLoading={false} isUnavailable />,
  );
  expect(screen.queryByTestId('earn-desktop-portfolio-empty')).toBeNull();
});

it("counts each card's positions in the singular and the plural", () => {
  const protocolOf = (name: string, count: number): IEarnProtocolView => ({
    key: `evm--1-${name}`,
    name,
    protocol: name.toLowerCase(),
    networkId: 'evm--1',
    value: { value: 1, hasAvailableValue: true, hasUnavailableValue: false },
    positions: Array.from(
      { length: count },
      (_, index) =>
        ({ key: `${name}-${index}` }) as IEarnProtocolView['positions'][number],
    ),
  });
  render(
    <DeFiAssetsDesktopTab
      protocols={[protocolOf('Morpho', 1), protocolOf('Aave', 2)]}
      pendingCountByProvider={{}}
      isLoading={false}
    />,
  );
  expect(screen.getByTestId('subtitle-Morpho').textContent).toBe(
    'perp_liquidation_map_positions__desc {"count":1}',
  );
  expect(screen.getByTestId('subtitle-Aave').textContent).toBe(
    'perp_liquidation_map_positions__desc {"count":2}',
  );
});

it("draws a sent deposit's Pending card in place of the empty state, out of the overview", () => {
  const sentCard: IEarnProtocolView = {
    key: 'evm--8453-morpho',
    name: 'Morpho',
    protocol: 'morpho',
    networkId: 'evm--8453',
    value: { value: 50, hasAvailableValue: true, hasUnavailableValue: false },
    positions: [],
  };
  render(
    <DeFiAssetsDesktopTab
      protocols={[]}
      sentDepositCards={[sentCard]}
      pendingCountByProvider={{}}
      isLoading={false}
    />,
  );
  expect(screen.getByText('Morpho')).toBeTruthy();
  expect(screen.queryByTestId('earn-desktop-portfolio-empty')).toBeNull();
  // The split is the read cards' alone: nothing in it yet
  expect(screen.getByText('total overview').getAttribute('data-count')).toBe(
    '0',
  );
});
