import type { IL2BookResponse } from '@onekeyhq/shared/types/hyperliquid/sdk';

import ServiceHyperliquid from './ServiceHyperliquid';

const mockL2Book = jest.fn<Promise<IL2BookResponse>, [{ coin: string }]>();
jest.mock('p-timeout', () => ({
  __esModule: true,
  default: <T>(promise: Promise<T>) => promise,
}));
jest.mock('./utils/fundingHistory', () => ({}));
jest.mock('./hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: {
    infoClient: { l2Book: (params: { coin: string }) => mockL2Book(params) },
  },
}));
const service = Object.create(
  ServiceHyperliquid.prototype,
) as ServiceHyperliquid;
const book = {
  coin: 'BTC',
  levels: [[{ px: '100', sz: '1', n: 1 }], [{ px: '101', sz: '1', n: 1 }]],
  time: 1_790_000_000_000,
} satisfies IL2BookResponse;
it('returns the requested REST book with full price precision', async () => {
  mockL2Book.mockResolvedValueOnce(book);
  await expect(service.fetchL2BookByCoin({ coin: 'BTC' })).resolves.toEqual(
    book,
  );
  expect(mockL2Book).toHaveBeenCalledWith({ coin: 'BTC', nSigFigs: null });
});
