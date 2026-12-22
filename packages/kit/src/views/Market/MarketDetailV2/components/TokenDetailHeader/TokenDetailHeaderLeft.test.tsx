/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import type { IMarketTokenDetail } from '@onekeyhq/shared/types/marketV2';

import { TokenDetailHeaderLeft } from './TokenDetailHeaderLeft';

let mockMd = false;
const mockSecurityAlert = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Container = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children);

  return {
    Divider: Container,
    InteractiveIcon: ({ testID }: { testID?: string }) =>
      React.createElement('button', { 'data-testid': testID }),
    SizableText: Container,
    XStack: Container,
    YStack: Container,
    useMedia: () => ({ md: mockMd }),
  };
});

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));

jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: () => '',
}));

jest.mock('@onekeyhq/shared/src/logger/scopes/dex', () => ({
  EWatchlistFrom: { Detail: 'Detail' },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { shortenAddress: () => '0x1234...5678' },
}));

jest.mock('../../../components/CommunityRecognizedBadge', () => ({
  CommunityRecognizedBadge: () => null,
}));

jest.mock('../../../components/MarketStarV2', () => ({
  MarketStarV2: ({ contractAddress }: { contractAddress: string }) => (
    <span data-testid="favorite" data-address={contractAddress} />
  ),
}));

jest.mock('../../../components/PerpsBadges', () => ({
  StockMarketStatusBadge: () => null,
  StockSourceLogo: () => null,
  SubtitleBadge: () => null,
}));

jest.mock('../../../components/TokenTagsPopover', () => ({
  TokenTagsPopover: () => null,
}));

jest.mock('../TokenSecurityAlert', () => ({
  TokenSecurityAlert: (props: { hidden?: boolean }) => {
    mockSecurityAlert(props);
    return props.hidden ? null : <span data-testid="security-alert" />;
  },
}));

jest.mock('../TokenSelector/MarketTokenSelector', () => ({
  MarketTokenSelector: () => null,
}));

jest.mock('./hooks/useTokenDetailHeaderLeftActions', () => ({
  useTokenDetailHeaderLeftActions: () => ({
    handleCopyAddress: jest.fn(),
    handleOpenWebsite: jest.fn(),
    handleOpenTwitter: jest.fn(),
    handleOpenXSearch: jest.fn(),
  }),
}));

jest.mock('./ShareButton', () => {
  const React = jest.requireActual<typeof import('react')>('react');

  return {
    ShareButton: ({ useIconButton }: { useIconButton?: boolean }) =>
      React.createElement('button', {
        'data-testid': useIconButton
          ? 'market-url-icon-btn'
          : 'market-url-icon',
      }),
  };
});

const tokenDetail = {
  symbol: 'AI',
  address: '0x1234567890abcdef',
  extraData: {
    website: 'https://example.com',
    twitter: 'https://x.com/example',
  },
} as IMarketTokenDetail;

describe('TokenDetailHeaderLeft share button layout', () => {
  beforeEach(() => {
    mockMd = false;
    mockSecurityAlert.mockClear();
  });

  test.each([false, true])(
    'starts the security alert before the token detail lands with desktop redesign=%s',
    (desktopRedesign) => {
      const view = render(
        <TokenDetailHeaderLeft
          networkId="evm--1"
          desktopRedesign={desktopRedesign}
        />,
      );

      // Mounted, so its request runs next to the detail request, yet not drawn.
      expect(mockSecurityAlert).toHaveBeenLastCalledWith(
        expect.objectContaining({ hidden: true }),
      );
      expect(view.queryByTestId('security-alert')).toBeNull();

      view.rerender(
        <TokenDetailHeaderLeft
          tokenDetail={tokenDetail}
          networkId="evm--1"
          desktopRedesign={desktopRedesign}
        />,
      );

      expect(view.queryByTestId('security-alert')).not.toBeNull();
    },
  );

  test('mounts no security alert for top coins or without a network', () => {
    render(<TokenDetailHeaderLeft tokenDetail={tokenDetail} desktopRedesign />);
    render(
      <TokenDetailHeaderLeft
        networkId="evm--1"
        desktopRedesign
        desktopDetailVariant="topCoins"
      />,
    );

    expect(mockSecurityAlert).not.toHaveBeenCalled();
  });

  test('keeps the legacy favorite address when the BTC asset address resolves', () => {
    const view = render(
      <TokenDetailHeaderLeft
        tokenDetail={{ ...tokenDetail, symbol: 'BTC', address: '' }}
        networkId="btc--0"
        isNative
        desktopRedesign
        desktopDetailVariant="topCoins"
        watchlistContractAddress="native"
      />,
    );

    expect(view.getByTestId('favorite').getAttribute('data-address')).toBe(
      'native',
    );
  });

  test('renders only the outer share button in the desktop redesign', () => {
    const view = render(
      <TokenDetailHeaderLeft
        tokenDetail={tokenDetail}
        networkId="evm--1"
        desktopRedesign
      />,
    );

    expect(view.queryAllByTestId('market-url-icon')).toHaveLength(0);
    expect(view.queryAllByTestId('market-url-icon-btn')).toHaveLength(1);
  });

  test.each([false, true])(
    'hides the native preview address with desktop redesign=%s',
    (desktopRedesign) => {
      const marker = '0x0000000000000000000000000000000000000000';
      const view = render(
        <TokenDetailHeaderLeft
          tokenDetail={{ ...tokenDetail, symbol: 'ETH', address: marker }}
          networkId="evm--1"
          isNative
          desktopRedesign={desktopRedesign}
        />,
      );

      expect(view.queryByText('0x1234...5678')).toBeNull();
      expect(view.getByTestId('favorite').getAttribute('data-address')).toBe(
        marker,
      );
    },
  );

  test('keeps the inline share button in the legacy desktop layout', () => {
    const view = render(
      <TokenDetailHeaderLeft tokenDetail={tokenDetail} networkId="evm--1" />,
    );

    expect(view.queryAllByTestId('market-url-icon')).toHaveLength(1);
    expect(view.queryAllByTestId('market-url-icon-btn')).toHaveLength(0);
  });

  test('renders one outer share button for redesigned top coins', () => {
    const view = render(
      <TokenDetailHeaderLeft
        tokenDetail={tokenDetail}
        networkId="evm--1"
        desktopRedesign
        desktopDetailVariant="topCoins"
      />,
    );

    expect(view.queryAllByTestId('market-url-icon')).toHaveLength(0);
    expect(view.queryAllByTestId('market-url-icon-btn')).toHaveLength(1);
  });
});
