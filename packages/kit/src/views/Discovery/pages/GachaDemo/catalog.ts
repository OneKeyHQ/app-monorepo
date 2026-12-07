import axios from 'axios';
import BigNumber from 'bignumber.js';
import { z } from 'zod';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';

const API_URL = 'https://dev-api.renaiss.xyz/v2';
const PACKS_URL = `${API_URL}/gacha/packs`;
const DEMO_PACK_LIMIT = 3;
const mediaUrl = z.string().url().startsWith('https://');
const displayName = z
  .string()
  .min(1)
  .transform((name) =>
    name.replace(/\s*[(（](?:testnet|测试网)[)）]\s*$/i, '').trim(),
  );
const cardSchema = z.object({
  tokenId: z.string(),
  name: displayName,
  tier: z.string(),
  frontImageUrl: mediaUrl,
  buybackBaseValueInUsd: z.string().regex(/^\d+$/),
});
const packSchema = z
  .object({
    slug: z.string().min(1),
    name: displayName,
    stage: z.string(),
    priceInUsdt: z.string().regex(/^\d+$/),
  })
  .transform((item) => ({
    slug: item.slug,
    name: item.name,
    active: item.stage === 'active',
    price: new BigNumber(item.priceInUsdt).shiftedBy(-18).toFixed(),
  }));

const contentsSchema = z.object({
  collectibles: z.array(cardSchema),
  pagination: z.object({ total: z.number().int().nonnegative() }),
});
const drawSchema = z.object({
  card: cardSchema,
  status: z.enum(['revealed', 'kept', 'sold']),
});
export type IDemoDraw = z.infer<typeof drawSchema>;

export async function listPacks(signal: AbortSignal) {
  const packs = new Map<string, IGachaDemoPack>();
  const pageSchema = z.object({
    cardPacks: z.array(packSchema),
    pagination: z.object({ hasMore: z.boolean() }),
  });
  let offset = 0;
  for (;;) {
    const { data } = await axios.get<unknown>(PACKS_URL, {
      signal,
      timeout: 12_000,
      params: { limit: 50, offset },
    });
    const page = pageSchema.parse(data);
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
    .slice(0, DEMO_PACK_LIMIT);
}

const usdCents = z.string().regex(/^\d+$/);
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
  trimTrailingZeros = false,
) {
  const dollars = new BigNumber(cents).shiftedBy(-2);
  return `$${trimTrailingZeros ? dollars.toFormat() : dollars.toFormat(2)}`;
}

export async function loadPackMetrics(slug: string, signal: AbortSignal) {
  const { data } = await axios.get<unknown>(
    `${PACKS_URL}/${encodeURIComponent(slug)}`,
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

const historySchema = z.object({ pulls: z.array(cardSchema) });

export async function loadPullHistory(slug: string, signal: AbortSignal) {
  const { data } = await axios.get<unknown>(
    `${PACKS_URL}/${encodeURIComponent(slug)}/pull-history`,
    { signal, timeout: 12_000, params: { limit: 8 } },
  );
  return historySchema.parse(data).pulls;
}

const MAX_CARD_DETAILS_CACHE = 50;
const poolTotalCache = new Map<string, number>();

export function getCachedPoolSize(slug: string) {
  return poolTotalCache.get(slug);
}

export async function loadContents(
  slug: string,
  signal: AbortSignal,
  limit: number,
  offset = 0,
  tier?: string,
) {
  const { data } = await axios.get<unknown>(
    `${PACKS_URL}/${encodeURIComponent(slug)}/content`,
    {
      signal,
      timeout: 12_000,
      params: { limit, offset, tier },
    },
  );
  const parsed = contentsSchema.parse(data);
  if (!tier && parsed.pagination.total > 0) {
    poolTotalCache.set(slug, parsed.pagination.total);
  }
  return parsed;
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

export function peekCardDetails(tokenId: string) {
  const cached = cardDetailsCache.get(tokenId);
  if (!cached) return undefined;
  storeCardDetails(tokenId, cached);
  return cached;
}

export function clearCatalogCacheForTest() {
  poolTotalCache.clear();
  cardDetailsCache.clear();
  pendingCardDetails.clear();
}

export async function loadCardDetails(tokenId: string, signal: AbortSignal) {
  const cached = peekCardDetails(tokenId);
  if (cached) return cached;
  if (signal.aborted) throw new OneKeyLocalError('Request aborted');
  const inflight = pendingCardDetails.get(tokenId);
  if (inflight) return inflight;

  // Omit individual caller signals so aborting a background prefetch does not cancel foreground reads.
  const request = axios
    .get<unknown>(
      `${API_URL}/marketplace/collectibles/${encodeURIComponent(tokenId)}`,
      { timeout: 12_000 },
    )
    .then(({ data }) => {
      const { collectible } = collectibleDetailsSchema.parse(data);
      if (collectible.tokenId !== tokenId)
        throw new OneKeyLocalError('Card ID mismatch');
      storeCardDetails(tokenId, collectible);
      return collectible;
    })
    .finally(() => {
      pendingCardDetails.delete(tokenId);
    });

  pendingCardDetails.set(tokenId, request);
  return request;
}

export async function drawSample(
  slug: string,
  count: number,
  signal: AbortSignal,
) {
  // Uniform catalog sampling is for this simulator only. No order is submitted.
  const offset = Math.floor(Math.random() * count);
  const { collectibles } = await loadContents(slug, signal, 1, offset);
  const card = collectibles[0];
  if (!card) throw new OneKeyLocalError('The pack contents changed');
  return card;
}

const storageKey = EAppSyncStorageKeys.onekey_gacha_demo_last_draw;

const batchSchema = z.union([
  z.array(drawSchema),
  drawSchema.transform((draw) => [draw]),
]);

const librarySchema = z.object({
  byPack: z.record(batchSchema),
  collection: z.array(cardSchema).optional(),
});

function keptCards(draws: IDemoDraw[]) {
  return draws
    .filter((draw) => draw.status === 'kept')
    .map((draw) => draw.card);
}

function uniqueCards(cards: IDemoDraw['card'][]) {
  return Array.from(
    new Map(cards.map((card) => [card.tokenId, card])).values(),
  );
}

function readLibrary() {
  const raw = appStorage.syncStorage.getObject(storageKey);
  const saved = librarySchema.safeParse(raw);
  if (saved.success) {
    const { byPack, collection } = saved.data;
    return {
      byPack,
      collection:
        collection ?? uniqueCards(keptCards(Object.values(byPack).flat())),
    };
  }
  // The original demo stored a single PANDORA 28 draw.
  const legacy = drawSchema.safeParse(raw);
  const byPack: Record<string, IDemoDraw[]> = legacy.success
    ? { 'pandora-28': [legacy.data] }
    : {};
  return { byPack, collection: legacy.success ? keptCards([legacy.data]) : [] };
}

export function readLastDraws(slug: string): IDemoDraw[] {
  return readLibrary().byPack[slug] ?? [];
}

export function readKeptCards() {
  return readLibrary().collection;
}

export async function saveLastDraws(slug: string, draws: IDemoDraw[]) {
  const { byPack, collection } = readLibrary();
  await appStorage.syncStorage.setObject(storageKey, {
    byPack: { ...byPack, [slug]: draws },
    collection: uniqueCards([...keptCards(draws), ...collection]),
  });
}
