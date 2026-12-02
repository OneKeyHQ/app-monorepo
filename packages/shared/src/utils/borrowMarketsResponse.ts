import { z } from 'zod';

import { OneKeyLocalError } from '../errors';

import { buildBorrowMarketKey } from './borrowMarketKey';
import { parseNetworkId } from './networkIdUtils';

import type { IBorrowMarketItem } from '../../types/staking';

const nonBlank = z.string().refine((value) => value.trim().length > 0);
const identifier = nonBlank.refine((value) => !/\s/.test(value));
const networkId = identifier.refine((value) => {
  const parsed = parseNetworkId({ networkId: value });
  return Boolean(parsed.impl && parsed.chainId);
});
const marketSchema = z
  .object({
    provider: identifier,
    networkId,
    marketAddress: identifier,
    name: nonBlank,
    logoURI: z.string(),
    network: z
      .object({
        networkId,
        name: nonBlank,
        logoURI: z.string(),
      })
      .passthrough(),
  })
  .passthrough();
const responseSchema = z
  .object({
    code: z.literal(0),
    data: z.object({ markets: z.array(marketSchema) }).passthrough(),
  })
  .passthrough();

export function parseBorrowMarketsResponse(
  value: unknown,
): IBorrowMarketItem[] {
  const parsed = responseSchema.safeParse(value);
  if (!parsed.success)
    throw new OneKeyLocalError('Invalid borrow markets response');
  const markets = parsed.data.data.markets;
  const keys = new Set<string>();
  for (const market of markets) {
    const key = buildBorrowMarketKey(market);
    if (market.networkId !== market.network.networkId || keys.has(key)) {
      throw new OneKeyLocalError('Invalid borrow markets response');
    }
    keys.add(key);
  }
  return markets;
}
