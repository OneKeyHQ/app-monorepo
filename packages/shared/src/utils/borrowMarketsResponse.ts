import { z } from 'zod';

import { OneKeyLocalError } from '../errors';

import { buildBorrowMarketKey } from './borrowMarketKey';
import { parseNetworkId } from './networkIdUtils';

import type {
  IBorrowMarketItem,
  IBorrowReserveItem,
} from '../../types/staking';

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

function hasText(value: unknown): boolean {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as { text?: unknown }).text === 'string',
  );
}

function hasPositionAmount(asset: Record<string, unknown>, key: string) {
  const amount = asset[key] as
    | { title?: unknown; description?: unknown }
    | undefined;
  return hasText(amount?.title) && hasText(amount?.description);
}

function hasAssetList(
  value: unknown,
  positionAmountKey?:
    | 'suppliedAmount'
    | 'borrowedAmount'
    | 'walletBalance'
    | 'available',
): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const assets = (value as { assets?: unknown }).assets;
  return (
    Array.isArray(assets) &&
    assets.every((entry: unknown) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return false;
      }
      const asset = entry as Record<string, unknown>;
      const token = asset.token as { symbol?: unknown } | undefined;
      return (
        typeof asset.reserveAddress === 'string' &&
        token &&
        typeof token.symbol === 'string' &&
        (!positionAmountKey || hasPositionAmount(asset, positionAmountKey))
      );
    })
  );
}

// A successful HTTP response can still omit the payload. Zero balances and
// empty asset lists are valid; the sections needed to render the page are not
// optional in the reserves contract.
export function isBorrowReservesPayloadUsable(
  value: unknown,
): value is IBorrowReserveItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const data = value as Partial<IBorrowReserveItem>;
  return Boolean(
    data.overview &&
    hasText(data.overview.netWorth) &&
    hasText(data.overview.netApy) &&
    hasText(data.supplied?.suppliedBalance?.title) &&
    hasText(data.supplied?.suppliedApy?.title) &&
    hasText(data.borrowed?.borrowedBalance?.title) &&
    hasText(data.borrowed?.borrowedApy?.title) &&
    hasAssetList(data.supplied, 'suppliedAmount') &&
    hasAssetList(data.borrowed, 'borrowedAmount') &&
    hasAssetList(data.supply, 'walletBalance') &&
    hasAssetList(data.borrow, 'available'),
  );
}
