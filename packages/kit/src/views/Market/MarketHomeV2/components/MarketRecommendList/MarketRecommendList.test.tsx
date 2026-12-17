/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { MarketRecommendList } from './MarketRecommendList';

const mockPlatformEnv = { isNative: true };
let mockIsTablet = false;
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../../../components/watchListHooksV2', () => ({
  useWatchListV2Action: () => ({ addIntoWatchListV2: jest.fn() }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {},
}));
jest.mock('../../layouts/mobileLayoutUtils', () => ({
  getMarketRecommendContainerPaddingTop: () => 0,
}));
jest.mock('./RecommendItem', () => ({
  RecommendItem: ({ symbol }: { symbol: string }) => <span>{symbol}</span>,
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({
    children,
    maxWidth,
    $gtMd,
  }: {
    children: ReactNode;
    maxWidth?: number;
    $gtMd?: { maxWidth?: number };
  }) => (
    <div data-max-width={maxWidth} data-wide-max-width={$gtMd?.maxWidth}>
      {children}
    </div>
  );
  return {
    isNativeTablet: () => mockIsTablet,
    XStack: Container,
    YStack: Container,
    Button: ({ testID }: { testID: string }) => (
      <button type="button" data-testid={testID} aria-label={testID} />
    ),
  };
});

const tokens = ['BTC', 'ETH'].map((symbol) => ({
  chainId: 'evm--1',
  contractAddress: `0x${symbol}`,
  isNative: false,
  name: symbol,
  symbol,
}));
const renderList = ({ isTablet }: { isTablet: boolean }) => {
  mockIsTablet = isTablet;
  return render(<MarketRecommendList recommendedTokens={tokens} />).container;
};

it('keeps the cards and the Add button at the desktop width on a tablet, where $gtMd never matches', () => {
  const block = renderList({ isTablet: true }).querySelector(
    '[data-max-width="480"]',
  );
  expect(block?.contains(screen.getByText('BTC'))).toBe(true);
  expect(block?.contains(screen.getByTestId('market-confirm-button-btn'))).toBe(
    true,
  );
});

it('fills a phone and narrows on a wide desktop window', () => {
  const container = renderList({ isTablet: false });
  expect(container.querySelector('[data-max-width]')).toBeNull();
  expect(container.querySelector('[data-wide-max-width="480"]')).not.toBeNull();
});
