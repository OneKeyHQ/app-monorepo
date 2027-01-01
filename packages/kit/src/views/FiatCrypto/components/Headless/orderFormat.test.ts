import { EHeadlessBuyOrderStatus } from '@onekeyhq/shared/types/fiatCrypto';
import type { IHeadlessBuyOrder } from '@onekeyhq/shared/types/fiatCrypto';

import { getHeadlessBuyOrderSupportContext } from './orderFormat';

import type { IntlShape } from 'react-intl';

jest.mock('./DetailRow', () => ({ formatPrice: (v: number) => `$${v}` }));
jest.mock('./OrderStatusBadge', () => ({
  getHeadlessBuyOrderStatusLabelId: (status: string) => status,
}));
jest.mock('./ProviderLogo', () => ({
  getProviderDisplayName: (slug: string) => slug.toUpperCase(),
}));

const intl = {
  formatMessage: ({ id }: { id: string }) => `label:${id}`,
} as unknown as IntlShape;
const order: IHeadlessBuyOrder = {
  transactionId: '01J',
  networkId: 'evm--1',
  address: '0xabc',
  tokenSymbol: 'ETH',
  tokenAddress: '',
  fiatAmount: 100,
  fiatCurrency: 'usd',
  payout: 0.0286,
  providerName: 'moonpay',
  createdAt: 0,
  submittedAt: new Date(2026, 11, 24, 14, 32).getTime(),
  status: EHeadlessBuyOrderStatus.Failed,
  rawStatus: 'failed',
};

it('hands support the order as the page shows it, without the wallet', () => {
  const context = getHeadlessBuyOrderSupportContext(intl, order);
  expect(context).toMatchObject({
    key: 'buy:01J',
    title: 'buyOrder',
    description: '$100 → 0.0286 ETH',
  });
  const values = Object.fromEntries(
    context.fields.map(({ name, value }) => [name, value]),
  );
  expect(values).toEqual({
    status: 'label:failed',
    orderId: '01J',
    provider: 'MOONPAY',
    createdAt: expect.stringMatching(/^2026-12-24 14:32 GMT/),
    txHash: undefined,
    statusCode: 'failed',
  });
});

it('prefers what arrived over the estimate', () => {
  expect(
    getHeadlessBuyOrderSupportContext(intl, { ...order, outAmount: 0.03 })
      .description,
  ).toBe('$100 → 0.03 ETH');
  expect(
    getHeadlessBuyOrderSupportContext(intl, { ...order, payout: undefined })
      .description,
  ).toBe('$100 → ETH');
});
