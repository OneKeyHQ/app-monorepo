import { z } from 'zod';

import { OneKeyLocalError } from '../../src/errors';

export type IEarnLoanPairsParams = {
  supplyAssetTypes?: string[];
  borrowAssetTypes?: string[];
  supplyTokenIds?: string[];
  networkIds?: string[];
  keyword?: string;
  sortBy: 'supplyApy' | 'borrowApy' | 'netApy50Ltv';
  sortOrder: 'asc' | 'desc';
  page: number;
  limit: number;
};

const identifier = z.string().regex(/^[^\s|]+$/);
const networkId = z.string().regex(/^[^\s|]+--[^\s|]+$/);
const rate = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i)
  .refine((value) => Number.isFinite(Number(value)));
const side = z.object({
  // Native Aave reserves use the empty address.
  reserveAddress: z.union([identifier, z.literal('')]),
  symbol: identifier,
  logoURI: z.string(),
});
const pair = z.object({
  pairId: identifier,
  provider: identifier,
  networkId,
  marketAddress: identifier,
  marketName: z.string(),
  marketLogoURI: z.string(),
  supply: side,
  borrow: side,
  supplyApy: rate,
  borrowApy: rate,
  netApy50Ltv: rate,
});
const response = z.object({
  code: z.literal(0),
  data: z.object({
    items: z.array(pair),
    total: z.number().int().nonnegative(),
    facets: z.object({
      supplyAssetTypes: z.array(identifier),
      borrowAssetTypes: z.array(identifier),
      networks: z.array(
        z.object({ networkId, count: z.number().int().nonnegative() }),
      ),
    }),
  }),
});

export type IEarnLoanPairs = z.infer<typeof response>['data'];

export function parseEarnLoanPairs(value: unknown): IEarnLoanPairs {
  const result = response.safeParse(value);
  if (
    !result.success ||
    result.data.data.total < result.data.data.items.length
  ) {
    throw new OneKeyLocalError('Invalid loan pair directory response');
  }
  return result.data.data;
}
