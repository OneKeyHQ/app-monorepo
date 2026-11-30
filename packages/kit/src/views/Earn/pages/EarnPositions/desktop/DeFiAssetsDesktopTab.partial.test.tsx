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
  Empty: ({ title }: { title: string }) => (
    <div data-empty-title={title}>empty</div>
  ),
  Spinner: () => <div>loading</div>,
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
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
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
    children,
  }: {
    name: string;
    children: React.ReactNode;
  }) => (
    <div>
      {name}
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
  }),
  useFocusRequestOnce: () => undefined,
}));
jest.mock('./EarnPortfolioOverview', () => ({
  EarnPortfolioOverview: () => <div>total overview</div>,
}));
jest.mock('./EarnPositionDesktopBlock', () => ({
  EarnPositionDesktopBlock: () => <div>position</div>,
}));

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

it('uses the desktop empty design without changing loading, error or other platforms', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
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
    platformEnv.isDesktop = false;
    view.rerender(<DeFiAssetsDesktopTab {...props} isLoading={false} />);
    expect(screen.getByText('empty')).toBeTruthy();
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('lets a desktop user clear the network filter from the empty state', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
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
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});
