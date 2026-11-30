/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { DesktopProtocolDetailFrame } from './DesktopProtocolDetailFrame';

const mockNetworkLogo = jest.fn(({ networkId }: { networkId?: string }) =>
  networkId === 'evm--1' ? 'https://example.com/network.png' : '',
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: () => null,
  Path: () => null,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    useTheme: () => ({ text: { val: '#fff' } }),
    Button: ({
      children,
      onPress,
    }: {
      children: ReactNode;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: ({
    tokenImageUri,
    networkImageUri,
    size,
  }: {
    tokenImageUri?: string;
    networkImageUri?: string;
    size?: string;
  }) => (
    <span
      data-testid="route-token"
      data-logo={tokenImageUri}
      data-network-logo={networkImageUri}
      data-size={size}
    />
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: (options: { networkId?: string }) =>
    mockNetworkLogo(options),
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/PageFrame', () => ({
  PageFrame: ({
    children,
    loading,
    error,
  }: {
    children: ReactNode;
    loading: boolean;
    error: boolean;
  }) => {
    if (loading) return <div>loading skeleton</div>;
    if (error) return <div>existing error</div>;
    return children;
  },
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/StakingSkeleton', () => ({
  OverviewSkeleton: () => null,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

describe('desktop protocol detail failure', () => {
  const onRefresh = jest.fn();
  beforeEach(() => {
    onRefresh.mockReset();
    mockNetworkLogo.mockClear();
    platformEnv.isDesktop = true;
  });
  const view = (loading: boolean, error: boolean, isVault = false) => (
    <DesktopProtocolDetailFrame
      loading={loading}
      error={error}
      isVault={isVault}
      symbol="USDC"
      logoURI="https://example.com/token.png"
      networkId="evm--1"
      onRefresh={onRefresh}
    >
      <div>loaded detail</div>
    </DesktopProtocolDetailFrame>
  );

  it('shows the route identity and retries a settled desktop failure', () => {
    render(view(false, true));
    expect(screen.getByText('USDC')).toBeTruthy();
    expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
    expect(screen.getByTestId('route-token').getAttribute('data-logo')).toBe(
      'https://example.com/token.png',
    );
    expect(screen.getByTestId('route-token').getAttribute('data-size')).toBe(
      'lg',
    );
    expect(
      screen.getByTestId('route-token').getAttribute('data-network-logo'),
    ).toBe('https://example.com/network.png');
    expect(screen.queryByText('loaded detail')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'global.retry' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('identifies the failed vault when a vault was requested', () => {
    render(view(false, true, true));
    expect(screen.getByText('earn_vault_load_failed__msg')).toBeTruthy();
  });

  it('keeps loading and successful views, including while an error is stale', () => {
    const { rerender } = render(view(true, true));
    expect(screen.getByText('loading skeleton')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
    rerender(view(false, false));
    expect(screen.getByText('loaded detail')).toBeTruthy();
    expect(mockNetworkLogo).not.toHaveBeenCalled();
  });

  it('leaves the existing error view on non-desktop platforms', () => {
    platformEnv.isDesktop = false;
    render(view(false, true));
    expect(screen.getByText('existing error')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
    expect(mockNetworkLogo).not.toHaveBeenCalled();
  });
});
