/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { ESwapLimitOrderStatus } from '@onekeyhq/shared/types/swap/types';
import type { IFetchLimitOrderRes } from '@onekeyhq/shared/types/swap/types';

import { SwapLimitOrderHistoryListCell } from './SwapTxHistoryListCell';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Text = ({
    children,
    color,
  }: {
    children?: ReactNode;
    color?: string;
  }) => <span data-color={color}>{children}</span>;
  return {
    Badge: Box,
    NumberSizeableText: Text,
    SizableText: Text,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('../../../components/Token', () => ({ Token: () => null }));
jest.mock('../utils/utils', () => ({
  getSwapHistoryStatusTextProps: () => ({}),
}));
jest.mock('./SwapHistoryPendingDot', () => ({
  SwapHistoryPendingDot: () => null,
}));

const renderOrder = (order: Partial<IFetchLimitOrderRes>) => {
  render(
    <SwapLimitOrderHistoryListCell
      item={
        {
          networkId: 'evm--1',
          fromAmount: '2000000',
          toAmount: '1000',
          executedSellAmount: '0',
          executedBuyAmount: '0',
          fromTokenInfo: { symbol: 'USDC', decimals: 6 },
          toTokenInfo: { symbol: 'WETH', decimals: 3 },
          ...order,
        } as IFetchLimitOrderRes
      }
      onClickCell={jest.fn()}
    />,
  );
  // The line of an amount is the parent of its symbol.
  const to = screen.getByText('WETH').parentElement;
  const from = screen.getByText('USDC').parentElement;
  return {
    to: to?.textContent,
    from: from?.textContent,
    toColors: [to, ...(to?.querySelectorAll('span') ?? [])].map((node) =>
      node?.getAttribute('data-color'),
    ),
  };
};

describe('SwapLimitOrderHistoryListCell', () => {
  it.each([ESwapLimitOrderStatus.CANCELLED, ESwapLimitOrderStatus.EXPIRED])(
    'shows no money moving for a %s order that never traded',
    (status) => {
      expect(renderOrder({ status })).toEqual({
        to: '1 WETH',
        from: '2 USDC',
        toColors: ['$text', '$text', '$text'],
      });
    },
  );

  it.each([ESwapLimitOrderStatus.CANCELLED, ESwapLimitOrderStatus.EXPIRED])(
    'shows what a %s order traded before it ended',
    (status) => {
      expect(
        renderOrder({
          status,
          executedSellAmount: '1000000',
          executedBuyAmount: '500',
        }),
      ).toEqual({
        to: '+0.5 WETH',
        from: '-1 USDC',
        toColors: ['$textSuccess', '$textSuccess', '$textSuccess'],
      });
    },
  );

  it('shows a filled order as received, even without executed amounts', () => {
    expect(renderOrder({ status: ESwapLimitOrderStatus.FULFILLED })).toEqual({
      to: '+1 WETH',
      from: '-2 USDC',
      toColors: ['$textSuccess', '$textSuccess', '$textSuccess'],
    });
  });
});
