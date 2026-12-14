import BigNumber from 'bignumber.js';
import { z } from 'zod';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { formatUsdtAmount } from './formatUsdtAmount';
import { proxyUrl, renaiss } from './renaissNetwork';

import type { IRenaissNetwork } from './renaissNetwork';

const DEMO_PACK_LIMIT = 3;
const HOME_POOL_PAGE_SIZE = 12;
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

const rawMetricsSchema = z.object({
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
});

const homePackSchema = z
  .object({
    id: z.string().uuid(),
    onChainPackId: z.string().regex(/^0x[0-9a-f]{64}$/i),
    slug: z.string().min(1),
    name: displayName,
    stage: z.string(),
    priceInUsdt: usdCents,
    metrics: rawMetricsSchema.nullish(),
  })
  .transform((item) => ({
    id: item.id,
    onChainPackId: item.onChainPackId,
    slug: item.slug,
    name: item.name,
    active: item.stage === 'active',
    price: formatUsdtAmount(item.priceInUsdt),
    metrics: item.metrics ?? null,
  }));

const contentsSchema = z.object({
  collectibles: z.array(cardSchema),
  pagination: z.object({ total: z.number().int().nonnegative() }),
});

const homeSchema = z.object({
  packs: z.array(homePackSchema),
  selectedSlug: z.string().nullable().optional(),
  initialPool: contentsSchema
    .extend({
      slug: z.string(),
      tier: z.string().optional(),
    })
    .nullable()
    .optional(),
});

export type IDemoDraw = {
  card: z.infer<typeof cardSchema>;
  status: 'revealed' | 'kept' | 'sold';
};

export function formatUsdCents(
  cents: BigNumber.Value,
  { trimTrailingZeros = false }: { trimTrailingZeros?: boolean } = {},
) {
  const dollars = new BigNumber(cents).shiftedBy(-2);
  return trimTrailingZeros ? dollars.toFormat() : dollars.toFormat(2);
}

function formatPackMetrics(cardPack: z.infer<typeof rawMetricsSchema>) {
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

type IFormattedPackMetrics = ReturnType<typeof formatPackMetrics>;
type IPoolPage = z.infer<typeof contentsSchema>;

const HOME_HYDRATION_TTL_MS = 15_000;
const packMetricsCache = new Map<
  string,
  { value: IFormattedPackMetrics; expiresAt: number }
>();
const initialPoolCache = new Map<
  string,
  { value: IPoolPage; expiresAt: number }
>();

function metricsCacheKey(network: IRenaissNetwork, slug: string) {
  return `${network}:${slug}`;
}

function initialPoolCacheKey(
  network: IRenaissNetwork,
  slug: string,
  tier?: string,
) {
  return `${network}:${slug}:${tier ?? ''}`;
}

async function fetchHome(
  signal: AbortSignal,
  network: IRenaissNetwork,
  selectedSlug?: string,
) {
  const { data } = await renaiss.get<unknown>(`${proxyUrl(network)}/home`, {
    signal,
    timeout: 20_000,
    params: selectedSlug ? { selectedSlug } : undefined,
  });
  const parsed = homeSchema.parse(data);
  const expiresAt = Date.now() + HOME_HYDRATION_TTL_MS;

  for (const pack of parsed.packs) {
    if (pack.metrics) {
      packMetricsCache.set(metricsCacheKey(network, pack.slug), {
        value: formatPackMetrics(pack.metrics),
        expiresAt,
      });
    }
  }

  if (parsed.initialPool) {
    initialPoolCache.set(
      initialPoolCacheKey(
        network,
        parsed.initialPool.slug,
        parsed.initialPool.tier,
      ),
      {
        value: {
          collectibles: parsed.initialPool.collectibles,
          pagination: parsed.initialPool.pagination,
        },
        expiresAt,
      },
    );
  }

  return parsed;
}

export async function listPacks(
  signal: AbortSignal,
  network: IRenaissNetwork = 'testnet',
  selectedSlug?: string,
): Promise<IGachaDemoPack[]> {
  const home = await fetchHome(signal, network, selectedSlug);
  const packs = new Map<string, IGachaDemoPack>();
  for (const pack of home.packs) {
    if (pack.active) {
      const { metrics: _metrics, ...summary } = pack;
      packs.set(pack.slug, summary);
    }
  }
  return [...packs.values()]
    .toSorted(
      (left, right) => new BigNumber(left.price).comparedTo(right.price) ?? 0,
    )
    .slice(0, network === 'testnet' ? DEMO_PACK_LIMIT : undefined);
}

export async function loadPackMetrics(
  slug: string,
  signal: AbortSignal,
  network: IRenaissNetwork = 'testnet',
) {
  const key = metricsCacheKey(network, slug);
  const cached = packMetricsCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  await fetchHome(signal, network, slug);
  const hydrated = packMetricsCache.get(key);
  if (!hydrated) {
    throw new OneKeyLocalError('卡包属性加载失败');
  }
  return hydrated.value;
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
    `${proxyUrl(network)}/packs/${encodeURIComponent(slug)}/pulls`,
    { signal, timeout: 12_000, params: { limit: 12, offset } },
  );
  return historySchema.parse(data);
}

const MAX_CARD_DETAILS_CACHE = 50;
export function invalidateCatalogCache(
  network: IRenaissNetwork,
  slug?: string,
) {
  for (const key of packMetricsCache.keys()) {
    if (
      key.startsWith(`${network}:`) &&
      (!slug || key === `${network}:${slug}`)
    ) {
      packMetricsCache.delete(key);
    }
  }
  for (const key of initialPoolCache.keys()) {
    if (
      key.startsWith(`${network}:`) &&
      (!slug || key.startsWith(`${network}:${slug}:`))
    ) {
      initialPoolCache.delete(key);
    }
  }
}

export async function loadContents(
  slug: string,
  signal: AbortSignal,
  limit: number,
  offset = 0,
  tier?: string,
  network: IRenaissNetwork = 'testnet',
) {
  if (offset === 0 && limit === HOME_POOL_PAGE_SIZE) {
    const key = initialPoolCacheKey(network, slug, tier);
    const cached = initialPoolCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const { data } = await renaiss.get<unknown>(
    `${proxyUrl(network)}/packs/${encodeURIComponent(slug)}/pool`,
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
  packMetricsCache.clear();
  initialPoolCache.clear();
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
    .get<unknown>(`${proxyUrl(network)}/cards/${encodeURIComponent(tokenId)}`, {
      timeout: 12_000,
    })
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
