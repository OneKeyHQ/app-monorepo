/** @jest-environment jsdom */

import type { ComponentProps, PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { ITradingTabsProps } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { swapProPositionsListMaxCount } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import SwapProPositionsList from './SwapProPositionsList';
import SwapProTabListContainer from './SwapProTabListContainer';

import type SwapProPositionItem from '../../components/SwapProPositionItem';

type IPositionState = {
  positionLoadError?: boolean;
  failedNetworkIds?: string[];
  positionRetryMode?: ESwapTabSwitchType;
  onRetry?: () => void;
  stockOnly?: boolean;
};

let mockPositions: IPositionState & { positionTokenList: ISwapToken[] };
let mockTab: ESwapTabSwitchType;
let mockNetworks: Pick<
  ISwapNetwork,
  'networkId' | 'supportLimit' | 'supportTwap'
>[];

jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Skeleton: () => <span>loading</span>,
  YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Button: ({ children }: PropsWithChildren) => (
    <button type="button">{children}</button>
  ),
  Empty: ({
    title,
    buttonProps,
  }: {
    title: string;
    buttonProps?: { children: string; onPress: () => void };
  }) => (
    <div>
      {title}
      {buttonProps ? (
        <button type="button" onClick={buttonProps.onPress}>
          {buttonProps.children}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
const mockUseSwapType = jest.fn(() => [mockTab]);
const mockUseNetworks = jest.fn(() => [mockNetworks]);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => mockUseSwapType(),
  useSwapNetworksAtom: () => mockUseNetworks(),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/MobileTradingTabBar', () => ({
  useMobileTradingTabs: (activeTab: string) => ({ activeTab, pagerProps: {} }),
}));
jest.mock('@onekeyhq/kit/src/components/TradingTabs', () => ({
  TradingTabs: ({ children, activeTab }: ITradingTabsProps<string>) =>
    children(activeTab, true),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('./LimitOrderList', () => () => null);
jest.mock('./SwapMarketHistoryList', () => () => null);
jest.mock('../../hooks/useSwapPro', () => ({
  useSwapProSupportNetworksTokenList: () => ({
    ...mockPositions,
    swapProLoadSupportNetworksTokenListRun: mockPositions.onRetry,
  }),
  useSwapProPositionsListFilter: (_: unknown, tokens: ISwapToken[]) => ({
    finallyTokenList: tokens,
  }),
}));
jest.mock('../../hooks/useSwapProPositionsPnl', () => ({
  useSwapProPositionsPnl: () => new Map(),
}));
jest.mock('../../components/SwapProPositionListFooter', () => () => null);
jest.mock(
  '../../components/SwapProPositionItem',
  () =>
    ({ token, onPress }: ComponentProps<typeof SwapProPositionItem>) => (
      <button type="button" onClick={() => onPress(token)}>
        {token.symbol} {token.balanceParsed}
      </button>
    ),
);

const usdc = { symbol: 'USDC', contractAddress: '0x1', decimals: 6 };
const positions: ISwapToken[] = [
  { ...usdc, networkId: 'evm--56', balanceParsed: '83', fiatValue: '83' },
  { ...usdc, networkId: 'evm--1', balanceParsed: '42', fiatValue: '42' },
  {
    networkId: 'evm--8453',
    symbol: 'ETH',
    balanceParsed: '0.01',
    fiatValue: '30',
    contractAddress: '',
    decimals: 18,
  },
];

const onTokenPress = jest.fn<void, [ISwapToken]>();
function list(tokens = positions, props: IPositionState = {}) {
  if (props.stockOnly) {
    return (
      <SwapProPositionsList
        positionTokenList={tokens}
        positionLoading={false}
        positionLoadError={false}
        onRetry={jest.fn()}
        onTokenPress={onTokenPress}
        stockOnly
      />
    );
  }
  mockPositions = { ...props, positionTokenList: tokens };
  return (
    <SwapProTabListContainer
      supportNetworksList={[]}
      supportNetworksReady
      onTokenPress={onTokenPress}
    />
  );
}

const rows = () =>
  screen.queryAllByRole('button').map((row) => row.textContent);

describe('mobile Limit positions', () => {
  beforeEach(() => {
    onTokenPress.mockClear();
    mockUseSwapType.mockClear();
    mockUseNetworks.mockClear();
    mockTab = ESwapTabSwitchType.LIMIT;
    mockNetworks = [
      { networkId: 'evm--56', supportLimit: false, supportTwap: true },
      { networkId: 'evm--8453', supportLimit: true, supportTwap: false },
      { networkId: 'evm--1', supportLimit: true },
    ];
  });

  it('uses Limit support and preserves the original rows when returning to Market', () => {
    const view = render(list());
    expect(rows()).toEqual(['USDC 42', 'ETH 0.01']);
    fireEvent.click(screen.getByText('USDC 42'));
    expect(onTokenPress.mock.calls[0][0]).toBe(positions[1]);

    mockTab = ESwapTabSwitchType.SWAP;
    view.rerender(list());
    expect(rows()).toEqual(['USDC 83', 'USDC 42', 'ETH 0.01']);
    fireEvent.click(screen.getByText('USDC 83'));
    expect(onTokenPress.mock.calls[1][0]).toBe(positions[0]);
  });

  it('tracks capability changes on the same networks and replacement holdings', () => {
    mockNetworks = [];
    const view = render(list());
    expect(rows()).toEqual([]);
    mockNetworks = [
      { networkId: 'evm--56', supportLimit: false },
      { networkId: 'evm--1' },
    ];
    view.rerender(list());
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
    mockNetworks = [
      { networkId: 'evm--56', supportLimit: true },
      { networkId: 'evm--1' },
    ];
    view.rerender(list());
    expect(rows()).toEqual(['USDC 83']);
    view.rerender(list([positions[1]]));
    expect(rows()).toEqual([]);
  });

  it('ignores unrelated failures only in mobile Limit and keeps retry for supported networks', async () => {
    const onRetry = jest.fn();
    const error = {
      positionLoadError: true,
      failedNetworkIds: ['evm--56'],
      onRetry,
    };
    const view = render(list([positions[0]], error));
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();

    mockTab = ESwapTabSwitchType.SWAP;
    view.rerender(list([positions[0]], error));
    expect(rows()).toEqual(['USDC 83']);
    view.rerender(list([], error));
    expect(
      await screen.findByText(ETranslations.global_network_error),
    ).toBeTruthy();

    mockTab = ESwapTabSwitchType.TWAP;
    view.rerender(list([], { ...error, failedNetworkIds: ['evm--8453'] }));
    expect(screen.getByText(ETranslations.global_network_error)).toBeTruthy();

    mockTab = ESwapTabSwitchType.LIMIT;
    view.rerender(list([], error));
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
    mockNetworks = [{ networkId: 'evm--56', supportLimit: true }];
    view.rerender(list([], error));
    expect(screen.getByText(ETranslations.global_network_error)).toBeTruthy();
    fireEvent.click(screen.getByText(ETranslations.global_retry));
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.rerender(list([]));
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
  });

  it('shows skeletons only for an empty Limit retry and keeps visible rows', () => {
    const hidden = [positions[0]];
    const onRetry = jest.fn();
    const error = {
      positionLoadError: true,
      failedNetworkIds: ['evm--1'],
      onRetry,
    };
    const view = render(list(hidden, error));
    fireEvent.click(screen.getByText(ETranslations.global_retry));
    expect(onRetry).toHaveBeenCalledWith([], {
      forceRefresh: true,
      retryMode: ESwapTabSwitchType.LIMIT,
    });

    const pending = { positionRetryMode: ESwapTabSwitchType.LIMIT };
    view.rerender(list(hidden, pending));
    expect(screen.getAllByText('loading').length).toBeGreaterThan(0);
    expect(screen.queryByText(ETranslations.global_no_results)).toBeNull();
    view.rerender(list(positions, pending));
    expect(rows()).toEqual(['USDC 42', 'ETH 0.01']);
    mockTab = ESwapTabSwitchType.SWAP;
    view.rerender(list(hidden, pending));
    expect(rows()).toEqual(['USDC 83']);
    mockTab = ESwapTabSwitchType.TWAP;
    view.rerender(list([positions[2]], pending));
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
    mockTab = ESwapTabSwitchType.LIMIT;
    view.rerender(list(hidden, error));
    expect(screen.getByText(ETranslations.global_retry)).toBeTruthy();
    view.rerender(list(hidden));
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
  });

  it('keeps global and mixed failures when Limit has no visible holdings', async () => {
    const view = render(list([], { positionLoadError: true }));
    expect(
      await screen.findByText(ETranslations.global_network_error),
    ).toBeTruthy();
    view.rerender(
      list([], {
        positionLoadError: true,
        failedNetworkIds: ['evm--56', 'evm--1'],
      }),
    );
    expect(screen.getByText(ETranslations.global_network_error)).toBeTruthy();
  });

  it('removes unsupported networks before truncating the visible list', () => {
    const unsupported = Array.from(
      { length: swapProPositionsListMaxCount },
      (_, i) => ({ ...positions[0], contractAddress: String(i) }),
    );
    render(list([...unsupported, positions[1]]));
    expect(rows()).toEqual(['USDC 42']);
  });

  it('leaves stocks and the TWAP list supplied by the parent intact', () => {
    const view = render(list(positions, { stockOnly: true }));
    expect(rows()).toHaveLength(3);
    expect(mockUseSwapType).not.toHaveBeenCalled();
    expect(mockUseNetworks).not.toHaveBeenCalled();
    mockTab = ESwapTabSwitchType.TWAP;
    view.rerender(list([positions[0]]));
    expect(rows()).toEqual(['USDC 83']);
  });
});
