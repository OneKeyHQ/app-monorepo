/** @jest-environment jsdom */
import React from 'react';
import type { ComponentProps } from 'react';

import { render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import SwapLazyMarketModal from './SwapLazyMarketModal';

const mockPageProps: Record<string, unknown>[] = [];
const mockHeaderProps: Record<string, unknown>[] = [];
const mockAccountSelectorMirrorProps: Record<string, unknown>[] = [];
const mockOnSwap = jest.fn(async () => undefined);
const mockUseLazyMarketTradeActions = jest.fn((_coinGeckoId: string) => ({
  onSwap: mockOnSwap,
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const PageMock = Object.assign(
    ({
      children,
      ...rest
    }: {
      children?: React.ReactNode;
      [key: string]: unknown;
    }) => {
      mockPageProps.push(rest);
      return <div data-testid="mock-page">{children}</div>;
    },
    {
      Header: (props: Record<string, unknown>) => {
        mockHeaderProps.push(props);
        return <div data-testid="mock-page-header" />;
      },
      Body: ({ children }: { children?: React.ReactNode }) => (
        <div data-testid="mock-page-body">{children}</div>
      ),
    },
  );
  return {
    Page: PageMock,
    Spinner: ({ size }: { size?: string }) => (
      <div data-testid="mock-spinner" data-size={size} />
    ),
    Stack: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="mock-stack">{children}</div>
    ),
  };
});

jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({
    children,
    ...rest
  }: {
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => {
    mockAccountSelectorMirrorProps.push(rest);
    return <div data-testid="mock-account-selector-mirror">{children}</div>;
  },
}));

jest.mock('@onekeyhq/kit/src/views/Market/components/tradeHook', () => ({
  useLazyMarketTradeActions: (coinGeckoId: string) =>
    mockUseLazyMarketTradeActions(coinGeckoId),
}));

describe('SwapLazyMarketModal iOS boot recovery opt-out', () => {
  beforeEach(() => {
    mockPageProps.length = 0;
    mockHeaderProps.length = 0;
    mockAccountSelectorMirrorProps.length = 0;
    mockOnSwap.mockClear();
    mockUseLazyMarketTradeActions.mockClear();
  });

  it('opts out of iOS boot recovery readiness while preserving layout and onSwap trigger', () => {
    const props = {
      route: {
        key: 'swap-lazy-market-modal',
        name: EModalSwapRoutes.SwapLazyMarketModal,
        params: { coinGeckoId: 'bitcoin' },
      },
      navigation: {},
    } as unknown as ComponentProps<typeof SwapLazyMarketModal>;

    render(<SwapLazyMarketModal {...props} />);

    expect(mockAccountSelectorMirrorProps).toEqual([
      expect.objectContaining({
        config: {
          sceneName: EAccountSelectorSceneName.home,
          sceneUrl: '',
        },
        enabledNum: [0],
      }),
    ]);
    expect(mockPageProps).toHaveLength(1);
    expect(mockPageProps[0]).toEqual(
      expect.objectContaining({
        reportIOSBootRecoveryReady: false,
      }),
    );
    expect(mockHeaderProps).toEqual([
      expect.objectContaining({
        title: ETranslations.global_trade,
      }),
    ]);
    expect(screen.getByTestId('mock-page-body')).toBeTruthy();
    expect(screen.getByTestId('mock-spinner').getAttribute('data-size')).toBe(
      'large',
    );
    expect(mockUseLazyMarketTradeActions).toHaveBeenCalledWith('bitcoin');
    expect(mockOnSwap).toHaveBeenCalledTimes(1);
  });
});
