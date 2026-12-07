import BigNumber from 'bignumber.js';
import { z } from 'zod';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { formatUsdtAmount } from './formatUsdtAmount';
import { proxyUrl, renaiss } from './renaissNetwork';

import type { IRenaissNetwork } from './renaissNetwork';

const DEMO_PACK_LIMIT = 3;
const usdCents = z.string().regex(/^\d+$/);
const mediaUrl = z.string().url().startsWith('https://');
const displayName = z
  .string()
  .min(1)
  .transform((name) =>
    name
      .replace(/\s*[(（](?:testnet|mainnet|测试网|主网)[)）]\s*$/i, '')
      .trim(),
  );
const cardSchema = z.object({
  tokenId: z.string(),
  name: displayName,
  tier: z.string(),
  frontImageUrl: mediaUrl,
  buybackBaseValueInUsd: usdCents,
});
const packSchema = z
  .object({
    id: z.string().uuid(),
    onChainPackId: z.string().regex(/^0x[0-9a-f]{64}$/i),
    slug: z.string().min(1),
    name: displayName,
    stage: z.string(),
    priceInUsdt: usdCents,
  })
  .transform((item) => ({
    id: item.id,
    onChainPackId: item.onChainPackId,
    slug: item.slug,
    name: item.name,
    active: item.stage === 'active',
    price: formatUsdtAmount(item.priceInUsdt),
  }));

const packPageSchema = z.object({
  cardPacks: z.array(packSchema),
  pagination: z.object({ hasMore: z.boolean() }),
});

const contentsSchema = z.object({
  collectibles: z.array(cardSchema),
  pagination: z.object({ total: z.number().int().nonnegative() }),
});
export type IDemoDraw = {
  card: z.infer<typeof cardSchema>;
  status: 'revealed' | 'kept' | 'sold';
};

export async function listPacks(
  signal: AbortSignal,
  network: IRenaissNetwork = 'testnet',
) {
  const packs = new Map<string, IGachaDemoPack>();
  let offset = 0;
  for (;;) {
    const { data } = await renaiss.get<unknown>(
      `${proxyUrl(network)}/gacha/packs`,
      {
        signal,
        timeout: 12_000,
        params: { limit: 50, offset },
      },
    );
    const page = packPageSchema.parse(data);
    for (const pack of page.cardPacks) {
      if (pack.active) packs.set(pack.slug, pack);
    }
    if (!page.pagination.hasMore || !page.cardPacks.length) break;
    offset += page.cardPacks.length;
  }
  return [...packs.values()]
    .toSorted(
      (left, right) => new BigNumber(left.price).comparedTo(right.price) ?? 0,
    )
    .slice(0, network === 'testnet' ? DEMO_PACK_LIMIT : undefined);
}

const packMetricsSchema = z.object({
  cardPack: z.object({
    packType: z.string(),
    tiers: z.array(
      z.object({
        name: z.string(),
        chance: z.union([
          z.number().min(0).max(100),
          z.literal('UNDER-1-PERCENT'),
        ]),
        priceRangeInUsd: z.object({ min: usdCents, max: usdCents }),
      }),
    ),
    buybackConfig: z.array(
      z.object({
        buybackPercentage: z.number().min(0).max(100),
        buybackExpiredInSeconds: z.number().int().nonnegative(),
      }),
    ),
    activeSetExpectedValueInUsd: usdCents.nullish(),
    expectedValueInUsd: usdCents.nullish(),
  }),
});

export function formatUsdCents(
  cents: BigNumber.Value,
  { trimTrailingZeros = false }: { trimTrailingZeros?: boolean } = {},
) {
  const dollars = new BigNumber(cents).shiftedBy(-2);
  return trimTrailingZeros ? dollars.toFormat() : dollars.toFormat(2);
}

export async function loadPackMetrics(
  slug: string,
  signal: AbortSignal,
  network: IRenaissNetwork = 'testnet',
) {
  const { data } = await renaiss.get<unknown>(
    `${proxyUrl(network)}/gacha/packs/${encodeURIComponent(slug)}`,
    { signal, timeout: 12_000 },
  );
  const { cardPack } = packMetricsSchema.parse(data);
  const maxima = cardPack.tiers.map(
    ({ priceRangeInUsd }) => priceRangeInUsd.max,
  );
  // Renaiss sorts offers by expiry. The first tier applies just after opening.
  const firstOffer = cardPack.buybackConfig[0];
  const expected = ['v3', 'v3-limited'].includes(cardPack.packType)
    ? cardPack.activeSetExpectedValueInUsd
    : cardPack.expectedValueInUsd;
  return {
    tiers: cardPack.tiers,
    offers: cardPack.buybackConfig,
    maxValue: maxima.length
      ? formatUsdCents(BigNumber.maximum(...maxima))
      : '—',
    firstOffer: firstOffer ? `${firstOffer.buybackPercentage}%` : '—',
    expectedValue: expected ? formatUsdCents(expected) : '—',
  };
}

const historySchema = z.object({
  pulls: z.array(cardSchema),
  pagination: z.object({ hasMore: z.boolean() }),
});

export async function loadPullHistory(
  slug: string,
  signal: AbortSignal,
  offset: number,
  network: IRenaissNetwork = 'testnet',
) {
  const { data } = await renaiss.get<unknown>(
    `${proxyUrl(network)}/gacha/packs/${encodeURIComponent(slug)}/pull-history`,
    { signal, timeout: 12_000, params: { limit: 12, offset } },
  );
  return historySchema.parse(data);
}

const MAX_CARD_DETAILS_CACHE = 50;
export async function loadContents(
  slug: string,
  signal: AbortSignal,
  limit: number,
  offset = 0,
  tier?: string,
  network: IRenaissNetwork = 'testnet',
) {
  const { data } = await renaiss.get<unknown>(
    `${proxyUrl(network)}/gacha/packs/${encodeURIComponent(slug)}/content`,
    {
      signal,
      timeout: 12_000,
      params: { limit, offset, tier },
    },
  );
  return contentsSchema.parse(data);
}

const collectibleDetailsSchema = z.object({
  collectible: cardSchema
    .pick({ tokenId: true, name: true, frontImageUrl: true })
    .extend({
      backImageUrl: mediaUrl.nullish(),
      attributes: z.array(z.object({ key: z.string(), value: z.string() })),
    }),
});

type ICardDetails = z.infer<typeof collectibleDetailsSchema>['collectible'];

const cardDetailsCache = new Map<string, ICardDetails>();
const pendingCardDetails = new Map<string, Promise<ICardDetails>>();

function storeCardDetails(tokenId: string, value: ICardDetails) {
  cardDetailsCache.delete(tokenId);
  cardDetailsCache.set(tokenId, value);
  if (cardDetailsCache.size > MAX_CARD_DETAILS_CACHE) {
    const oldest = cardDetailsCache.keys().next().value;
    if (oldest !== undefined) cardDetailsCache.delete(oldest);
  }
}

export function peekCardDetails(
  tokenId: string,
  network: IRenaissNetwork = 'testnet',
) {
  const key = `${network}:${tokenId}`;
  const cached = cardDetailsCache.get(key);
  if (!cached) return undefined;
  storeCardDetails(key, cached);
  return cached;
}

export function clearCatalogCacheForTest() {
  cardDetailsCache.clear();
  pendingCardDetails.clear();
}

export async function loadCardDetails(
  tokenId: string,
  signal: AbortSignal,
  network: IRenaissNetwork = 'testnet',
) {
  const key = `${network}:${tokenId}`;
  const cached = peekCardDetails(tokenId, network);
  if (cached) return cached;
  if (signal.aborted) throw new OneKeyLocalError('Request aborted');
  const inflight = pendingCardDetails.get(key);
  if (inflight) return inflight;

  // Omit individual caller signals so aborting a background prefetch does not cancel foreground reads.
  const request = renaiss
    .get<unknown>(
      `${proxyUrl(network)}/marketplace/collectibles/${encodeURIComponent(tokenId)}`,
      { timeout: 12_000 },
    )
    .then(({ data }) => {
      const { collectible } = collectibleDetailsSchema.parse(data);
      if (collectible.tokenId !== tokenId)
        throw new OneKeyLocalError('Card ID mismatch');
      storeCardDetails(key, collectible);
      return collectible;
    })
    .finally(() => {
      pendingCardDetails.delete(key);
    });

  pendingCardDetails.set(key, request);
  return request;
}
