import { z } from 'zod';

import { OneKeyLocalError } from '../../src/errors';

const identity = z.string().min(1);
const amount = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i)
  .refine((value) => Number.isFinite(Number(value)));
const text = z.object({
  text: z.string(),
  color: z
    .enum([
      '$text',
      '$textSuccess',
      '$textSubdued',
      '$textCritical',
      '$textCaution',
      '$textDisabled',
      '$textInfo',
      '$success10',
    ])
    .optional()
    .catch(undefined),
});
const aprInfo = z.object({ normal: text, highlight: text.optional() });
const category = z.enum(['stable', 'eth', 'btc', 'sol', 'other']);
const productType = z.enum(['flexible', 'fixed']);
const networkId = z.string().regex(/^[^\s|]+--[^\s|]+$/);
const provider = identity;
const protocol = z.object({
  provider,
  networkId,
  symbol: identity,
  vault: z.string().optional(),
});
const market = z.object({
  provider,
  networkId,
  marketAddress: identity,
  reserveAddress: z.string(),
});
const product = z.object({
  offerId: identity,
  logoURI: z.string(),
  rate: z
    .object({ kind: z.enum(['apr', 'apy', 'points']), value: amount })
    .nullable(),
  aprInfo: aprInfo.optional(),
  actions: z.array(z.enum(['deposit', 'supply', 'withdrawOnly', 'redeem'])),
  withdrawal: z.array(
    z.object({
      kind: z.enum(['instant', 'queue', 'unbonding']),
      waitSeconds: z.number().nonnegative().optional(),
    }),
  ),
  bonusLabel: z.string().optional(),
  token: z.object({
    address: z.string(),
    decimals: z.number().int().nonnegative(),
    symbol: identity.optional(),
    logoURI: z.string().optional(),
  }),
  tvlFiatValue: amount.nullable(),
  positionRef: z.union([market, protocol]).optional(),
  actionType: z.enum(['deposit', 'buy']).optional(),
});
const offer = z.discriminatedUnion('kind', [
  product.merge(protocol).extend({
    kind: z.literal('protocol'),
    vaultName: z.string().optional(),
    maturityAt: z.number().int().positive().max(8.64e15).optional(),
  }),
  product.merge(market).extend({
    kind: z.literal('lending'),
    marketName: z.string(),
    symbol: identity.optional(),
  }),
]);
const asset = z.object({
  assetId: identity,
  symbol: identity,
  logoURI: z.string(),
  category,
});
const catalogResponse = z.object({
  currency: identity,
  items: z.array(
    asset.extend({
      name: z.string().optional(),
      productType,
      rateRange: z
        .object({
          kind: z.enum(['mixed', 'apr', 'apy', 'points']),
          min: amount,
          max: amount,
        })
        .nullable(),
      aprInfo: aprInfo.optional(),
      tvlFiatValue: amount.nullable(),
      offers: z.array(offer),
    }),
  ),
});
const candidate = offer.and(
  z.object({
    providerName: z.string(),
    networkName: z.string().optional(),
    networkLogoURI: z.string(),
    productType,
    symbol: identity,
    disable: z.boolean(),
    disableReason: z.string().optional(),
  }),
);
const holdingResponse = z.object({
  currency: identity,
  items: z.array(
    asset
      .extend({
        balance: amount,
        balanceFiatValue: amount,
        annualEarningsFiatValue: amount,
        apy: amount,
        aprInfo,
        preferredOfferId: identity,
        networks: z.array(z.object({ networkId, logoURI: z.string() })),
        protocols: z.array(candidate).min(1),
      })
      .refine((row) =>
        row.protocols.some(
          (item) => item.offerId === row.preferredOfferId && !item.disable,
        ),
      ),
  ),
});
export type IEarnCatalog = z.infer<typeof catalogResponse>;
export type IEarnCatalogItem = IEarnCatalog['items'][number];
export type IEarnHoldingResponse = z.infer<typeof holdingResponse>;
export type IEarnHolding = IEarnHoldingResponse['items'][number];
export type IEarnCatalogOffer = IEarnCatalogItem['offers'][number] &
  Partial<{
    productType: IEarnCatalogItem['productType'];
    providerName: string;
    networkName: string;
    networkLogoURI: string;
    disable: boolean;
    disableReason: string;
  }>;
export function parseEarnCatalog(value: unknown): IEarnCatalog {
  const result = catalogResponse.safeParse(value);
  if (!result.success)
    throw new OneKeyLocalError('Invalid Earn catalog response');
  return result.data;
}
export function parseEarnHoldings(value: unknown): IEarnHoldingResponse {
  const result = holdingResponse.safeParse(value);
  if (!result.success)
    throw new OneKeyLocalError('Invalid holding earn response');
  return result.data;
}
