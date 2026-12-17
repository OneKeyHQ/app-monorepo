/** @jest-environment jsdom */

import type { ComponentType, ReactNode } from 'react';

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
    useTheme: () => ({ text: { val: '#fff' }, bgApp: { val: '#0f0f0f' } }),
    IconButton: ({
      onPress,
      'aria-label': label,
      testID,
    }: {
      onPress: () => void;
      'aria-label'?: string;
      testID?: string;
    }) => (
      <button
        type="button"
        aria-label={label}
        data-testid={testID}
        onClick={onPress}
      />
    ),
    LinearGradient: ({
      testID,
      colors,
    }: {
      testID?: string;
      colors: string[];
    }) => <div data-testid={testID} data-colors={colors.join(',')} />,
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
    LoadingSkeleton,
  }: {
    children: ReactNode;
    loading: boolean;
    error: boolean;
    LoadingSkeleton?: ComponentType;
  }) => {
    if (loading)
      return (
        <div data-testid="frame-loading">
          loading skeleton
          {LoadingSkeleton ? <LoadingSkeleton /> : null}
        </div>
      );
    if (error) return <div>existing error</div>;
    return children;
  },
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/StakingSkeleton', () => ({
  OverviewSkeleton: () => null,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

describe('desktop protocol detail failure', () => {
  const onRefresh = jest.fn();
  beforeEach(() => {
    onRefresh.mockReset();
    mockNetworkLogo.mockClear();
    platformEnv.isNative = false;
  });
  const view = (
    loading: boolean,
    error: boolean,
    extra?: Partial<Parameters<typeof DesktopProtocolDetailFrame>[0]>,
  ) => (
    <DesktopProtocolDetailFrame
      loading={loading}
      error={error}
      {...extra}
      symbol="USDC"
      logoURI="https://example.com/token.png"
      networkId="evm--1"
      onRefresh={onRefresh}
    >
      <div>loaded detail</div>
    </DesktopProtocolDetailFrame>
  );

  // VAULT-16: every variant of the page is a vault page, with or without a
  // vault param (Lido, Everstake, Pendle)
  it('shows the route identity and retries a settled desktop failure', () => {
    render(view(false, true));
    expect(screen.getByText('USDC')).toBeTruthy();
    expect(screen.getByText('earn_vault_load_failed__msg')).toBeTruthy();
    expect(screen.queryByText('global.an_error_occurred')).toBeNull();
    expect(screen.getByTestId('route-token').getAttribute('data-logo')).toBe(
      'https://example.com/token.png',
    );
    expect(screen.getByTestId('route-token').getAttribute('data-size')).toBe(
      'lg',
    );
    expect(
      screen.getByTestId('route-token').getAttribute('data-network-logo'),
    ).toBe('https://example.com/network.png');
    expect(screen.queryByText('existing error')).toBeNull();
    expect(screen.queryByText('loaded detail')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'global.retry' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('keeps Share in the failed page name row', () => {
    const onShare = jest.fn();
    const { rerender } = render(view(false, true));
    expect(screen.queryByRole('button', { name: 'explore.share' })).toBeNull();
    rerender(view(false, true, { onShare }));
    fireEvent.click(screen.getByRole('button', { name: 'explore.share' }));
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('keeps loading and successful views, including while an error is stale', () => {
    const { rerender } = render(view(true, true));
    expect(screen.getByTestId('frame-loading')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
    rerender(view(false, false));
    expect(screen.getByText('loaded detail')).toBeTruthy();
    expect(mockNetworkLogo).not.toHaveBeenCalled();
  });

  it('loads with the skeleton the layout asks for', () => {
    function PhoneSkeleton() {
      return <div>phone skeleton</div>;
    }
    render(view(true, false, { LoadingSkeleton: PhoneSkeleton }));
    expect(screen.getByText('phone skeleton')).toBeTruthy();
  });

  // VAULT-03: the phone's error state is the same frame (P230), its fade a
  // gradient where native has no CSS mask
  it('shows the vault frame on native too', () => {
    platformEnv.isNative = true;
    render(view(false, true, { phoneLayout: true }));
    expect(screen.queryByText('existing error')).toBeNull();
    expect(screen.getByText('USDC')).toBeTruthy();
    expect(screen.getByText('earn_vault_load_failed__msg')).toBeTruthy();
    expect(
      screen
        .getByTestId('earn-desktop-detail-error-fade')
        .getAttribute('data-colors'),
    ).toBe('#0f0f0f00,#0f0f0f');
    fireEvent.click(screen.getByRole('button', { name: 'global.retry' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('fades the outline with a mask, not a gradient, on web', () => {
    render(view(false, true));
    expect(screen.queryByTestId('earn-desktop-detail-error-fade')).toBeNull();
  });
});
