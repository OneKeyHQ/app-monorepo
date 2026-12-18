/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import frMessages from '@onekeyhq/shared/src/locale/json/fr_FR.json';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { TwapOrderList } from './TwapOrderListPanel';

jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => {
  const { useIntl } =
    jest.requireActual<typeof import('react-intl')>('react-intl');
  return { useLocaleVariant: () => useIntl().locale };
});
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Heading: 'h3',
    SizableText: Box,
    Badge: Box,
    Progress: () => null,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock('../../components/SwapOrdersEmpty', () => ({}));
jest.mock('../../components/SwapOrderTabsPanel', () => ({}));

function order(id: string, createdAt: number): ISwapTwapLocalOrder {
  const token = { networkId: 'evm--1', decimals: 6, contractAddress: '0x01' };
  return {
    id,
    createdAt,
    networkId: token.networkId,
    userAddress: '0x1234',
    twapSalt: '',
    twapStaticInput: '',
    createTxId: id,
    fromToken: { ...token, symbol: id },
    toToken: { ...token, symbol: 'USDC', contractAddress: '0x02' },
    fromTokenAmount: '3',
    numberOfParts: 3,
    timeBetweenParts: 60,
  };
}

it.each(['open', 'history'] as const)(
  'updates %s date headings on a locale change with the same orders',
  (type) => {
    const orders = [
      order('AAA', new Date(2024, 11, 18, 12).getTime()),
      order('BBB', new Date(2024, 11, 18, 9).getTime()),
      order('CCC', new Date(2024, 11, 17, 12).getTime()),
      order('DDD', 0),
    ];
    const list = (
      <TwapOrderList
        type={type}
        orders={orders}
        loading={false}
        onOrderPress={jest.fn()}
      />
    );
    const headings = () =>
      screen.getAllByRole('heading').map((h) => h.textContent);
    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        {list}
      </IntlProvider>,
    );
    expect(headings()).toEqual(['12/18/2024', '12/17/2024', '--']);
    rerender(
      <IntlProvider locale="fr-FR" messages={frMessages}>
        {list}
      </IntlProvider>,
    );
    expect(headings()).toEqual(['18/12/2024', '17/12/2024', '--']);
    expect(
      screen.getAllByText(/→ USDC$/).map((row) => row.textContent),
    ).toEqual(['AAA → USDC', 'BBB → USDC', 'CCC → USDC', 'DDD → USDC']);
  },
);
