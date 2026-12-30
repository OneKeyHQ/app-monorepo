/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { buildEarnPortfolioView } from '../mobile/earnPositionModel';
import { position, token } from '../mobile/earnPositionModel.fixtures';

import { DeFiAssetsDesktopTab } from './DeFiAssetsDesktopTab';

import type { IEarnProtocolView } from '../mobile/earnPositionModel';

jest.mock('@onekeyhq/components', () => ({
  s: (size: number) => size,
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
const mockScrollToCards = jest.fn();
jest.mock('../useCardFocus', () => ({
  useCardFocus: () => ({
    flashKeys: new Set(),
    registerAnchor: () => undefined,
    scrollToCards: mockScrollToCards,
    flashCards: () => undefined,
  }),
  useFocusRequestOnce: () => undefined,
}));
jest.mock('./EarnPortfolioOverview', () => ({
  EarnPortfolioOverview: ({
    protocols,
    onOpenSplitProtocols,
  }: {
    protocols: IEarnProtocolView[];
    onOpenSplitProtocols: (keys: string[]) => void;
  }) => (
    <button
      type="button"
      data-count={protocols.length}
      onClick={() => onOpenSplitProtocols(protocols.map((p) => p.protocol))}
    >
      total overview
    </button>
  ),
}));
jest.mock('./EarnPositionDesktopBlock', () => ({
  EarnPositionDesktopBlock: ({
    position: holding,
  }: {
    position: { name?: string };
  }) => <div data-testid="holding">{holding.name ?? 'position'}</div>,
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

it.each(['warning', 'critical'] as const)(
  'moves a %s loan and its protocol ahead of larger holdings until it recovers',
  (badge) => {
    const holding = (protocol: string, name: string, amount: string) =>
      position({
        networkId: 'evm--1',
        chain: 'evm',
        protocol,
        protocolName: protocol,
        category: 'lending',
        name,
        groupId: name,
        assets: [token({ symbol: 'USDC', amount, price: 1 })],
        earn: { vault: name },
      });
    const core = holding('aave', 'Core', '4.66');
    core.metrics.healthFactor = 1.36;
    core.earn.healthFactorDetail = {
      value: '1.36',
      valueColor: '$textCaution',
      index: '60',
      liquidationAtIndex: '20',
      lowerLimit: '0',
      upperLimit: '100',
      status: { tag: 'Risk', badge },
      statusDescription: { text: '' },
      liquidationAt: { description: { text: '' } },
      liquidationAtDescription: { text: '' },
    };
    const protocolsFor = (loan: typeof core) =>
      buildEarnPortfolioView({
        response: {
          positions: {
            'evm--1': [
              holding('unitas', 'Vault', '30'),
              holding('morpho', 'Pool', '20'),
              holding('aave', 'Prime', '7'),
              loan,
            ],
          },
          protocolSummaries: [],
          errors: [],
        },
        translate: (id) => id,
      }).protocols;
    const tab = (protocols: IEarnProtocolView[]) => (
      <DeFiAssetsDesktopTab
        protocols={protocols}
        pendingCountByProvider={{}}
        isLoading={false}
      />
    );
    const names = () =>
      screen.getAllByTestId('holding').map((node) => node.textContent);
    const protocols = protocolsFor(core);
    const view = render(tab(protocols));
    expect(names()).toEqual(['Core', 'Prime', 'Vault', 'Pool']);
    expect(
      protocols.flatMap((p) => p.positions.map((item) => item.name)),
    ).toEqual(['Vault', 'Pool', 'Prime', 'Core']);
    const failed = protocols.map((p) => ({
      ...p,
      positions: p.positions.map((item) => ({
        ...item,
        isLoadFailed: item.name === 'Core',
      })),
    }));
    view.rerender(tab(failed));
    expect(names()).toEqual(['Vault', 'Pool', 'Prime', 'Core']);

    core.earn.healthFactorDetail.status = { tag: 'Healthy', badge: 'success' };
    view.rerender(tab(protocolsFor(core)));
    expect(names()).toEqual(['Vault', 'Pool', 'Prime', 'Core']);
  },
);

it("keeps a pending-only network out of the overview's scroll targets", () => {
  const morpho: IEarnProtocolView = {
    key: 'evm--1-morpho',
    name: 'Morpho',
    protocol: 'morpho',
    networkId: 'evm--1',
    value: { value: 50, hasAvailableValue: true, hasUnavailableValue: false },
    positions: [],
  };
  render(
    <DeFiAssetsDesktopTab
      protocols={[morpho]}
      sentDepositCards={[
        { ...morpho, networkId: 'evm--8453', key: 'evm--8453-morpho' },
      ]}
      pendingCountByProvider={{}}
      isLoading={false}
    />,
  );
  fireEvent.click(screen.getByText('total overview'));
  expect(mockScrollToCards).toHaveBeenCalledWith([morpho.key]);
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
