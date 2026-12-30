/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { WatchlistSidebarRow } from './WatchlistSidebarRow';

import type { IMarketToken } from '../../../MarketHomeV2/components/MarketTokenList/MarketTokenData';

jest.mock('@onekeyhq/components', () => {
  function Box({ children }: { children?: ReactNode }) {
    return <div>{children}</div>;
  }
  function Text({ children }: { children?: ReactNode }) {
    return <span>{children}</span>;
  }
  const Badge = Object.assign(Box, { Text });
  return {
    Badge,
    NumberSizeableText: Text,
    SizableText: Text,
    Skeleton: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: ({
      name,
      accessibilityLabel,
    }: {
      name?: string;
      accessibilityLabel?: string;
    }) => <span data-icon-name={name} aria-label={accessibilityLabel} />,
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: () => undefined,
}));
jest.mock('../../../components/CommunityRecognizedBadge', () => ({
  CommunityRecognizedBadge: () => null,
}));
jest.mock('../../../components/PerpsBadges', () => ({
  LeverageBadge: () => null,
  PerpDexBadge: () => null,
}));
jest.mock('../../utils/marketDetailImagePreload', () => ({
  prewarmMarketTokenImages: jest.fn(),
}));
jest.mock('../TokenSelector/selectorStar', () => ({
  SelectorTokenStar: () => null,
}));

const baseToken: IMarketToken = {
  id: 'soxl',
  name: 'Direxion Daily Semiconductor Bull 3X Shares',
  symbol: 'SOXL',
  address: '',
  decimals: 0,
  price: 32.63,
  change24h: -6.5,
  marketCap: 0,
  liquidity: 0,
  transactions: 0,
  uniqueTraders: 0,
  holders: 0,
  turnover: 0,
  tokenImageUri: '',
  networkLogoUri: '',
  networkId: '',
  stockId: 'SOXL',
};

function renderRow(item: IMarketToken) {
  render(
    <WatchlistSidebarRow item={item} isSelected={false} onPress={jest.fn()} />,
  );
}

describe('WatchlistSidebarRow 24/7 icon', () => {
  it('follows the name of a stock with a 24/7 issuer token', () => {
    renderRow({
      ...baseToken,
      stockVariants: [
        { tokenId: 'ondo', issuer: 'ondo' },
        { tokenId: 'bstock', issuer: 'bstock' },
      ],
    });

    expect(screen.getByLabelText('24/7').getAttribute('data-icon-name')).toBe(
      'Clock247Outline',
    );
  });

  it('is absent for Ondo-only stocks and for tokens', () => {
    renderRow({
      ...baseToken,
      stockVariants: [{ tokenId: 'ondo', issuer: 'Ondo' }],
    });
    renderRow({
      ...baseToken,
      networkId: 'evm--56',
      stockId: undefined,
      stockVariants: [{ tokenId: 'bstock', issuer: 'bstock' }],
    });

    expect(screen.queryByLabelText('24/7')).toBeNull();
  });
});
