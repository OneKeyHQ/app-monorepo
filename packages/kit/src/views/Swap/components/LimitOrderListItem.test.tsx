/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  ESwapLimitOrderStatus,
  ESwapQuoteKind,
  type IFetchLimitOrderRes,
} from '@onekeyhq/shared/types/swap/types';

import LimitOrderListItem from './LimitOrderListItem';

let mockGtMd = false;

jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    XStack: Stack,
    YStack: Stack,
    SizableText: Stack,
    Divider: () => null,
    Progress: () => null,
    IconButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" onClick={onPress}>
        Flip
      </button>
    ),
    useMedia: () => ({ gtMd: mockGtMd }),
  };
});
jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('./SwapTxHistoryListCell', () => ({
  SwapTxHistoryAvatar: () => null,
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  getLocalNetworkInfo: () => undefined,
}));

function row(orderId: string) {
  const networkId = 'evm--1';
  const item: IFetchLimitOrderRes = {
    orderId,
    networkId,
    provider: 'test',
    providerInfo: { provider: 'test', providerName: 'Test' },
    status: ESwapLimitOrderStatus.EXPIRED,
    kind: ESwapQuoteKind.SELL,
    partiallyFillable: false,
    payAddress: '',
    receiveAddress: '',
    userAddress: '',
    createdAt: 1,
    expiredAt: 2,
    fromTokenInfo: {
      networkId,
      contractAddress: 'usdc',
      symbol: 'USDC',
      decimals: 6,
    },
    toTokenInfo: {
      networkId,
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
    },
    fromAmount: '2000000',
    toAmount: '1000000000000000000',
    executedBuyAmount: '0',
    executedSellAmount: '0',
  };
  return (
    <LimitOrderListItem
      item={item}
      onCancel={jest.fn()}
      onClickCell={jest.fn()}
    />
  );
}

it.each([false, true])(
  'keeps the flipped price only for the same order (gtMd: %s)',
  (gtMd) => {
    mockGtMd = gtMd;
    const { rerender } = render(row('first'));
    expect(screen.getByText('1 ETH = 2 USDC')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Flip' }));
    rerender(row('first'));
    expect(screen.getByText('1 USDC = 0.5 ETH')).toBeTruthy();

    rerender(row('second'));
    expect(screen.getByText('1 ETH = 2 USDC')).toBeTruthy();
  },
);
