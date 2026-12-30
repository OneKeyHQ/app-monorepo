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
// A logo left out, or written as null, reads as none
const logoURI = z
  .string()
  .nullish()
  .transform((value) => value ?? '');
const marketSchema = z
  .object({
    provider: identifier,
    networkId,
    marketAddress: identifier,
    name: nonBlank,
    logoURI,
    network: z
      .object({
        networkId,
        name: nonBlank,
        logoURI,
      })
      .passthrough(),
  })
  .passthrough();
const responseSchema = z
  .object({
    code: z.literal(0),
    data: z.object({ markets: z.array(z.unknown()) }).passthrough(),
  })
  .passthrough();

/**
 * Throws unless the response has code 0 and a markets list. A market that
 * does not parse, or whose network names another networkId, is left out
 * alone. A market listed twice reads once; different markets that share a
 * market key cannot be told apart, and are left out.
 */
export function parseBorrowMarketsResponse(
  value: unknown,
): IBorrowMarketItem[] {
  const parsed = responseSchema.safeParse(value);
  if (!parsed.success)
    throw new OneKeyLocalError('Invalid borrow markets response');
  const markets: IBorrowMarketItem[] = [];
  for (const item of parsed.data.data.markets) {
    const market = marketSchema.safeParse(item);
    if (
      market.success &&
      market.data.networkId === market.data.network.networkId
    ) {
      markets.push(market.data);
    }
  }
  const byKey = new Map<string, IBorrowMarketItem>();
  const collided = new Set<string>();
  for (const market of markets) {
    const key = buildBorrowMarketKey(market);
    const first = byKey.get(key);
    if (!first) {
      byKey.set(key, market);
    } else if (
      first.networkId !== market.networkId ||
      first.provider.toLowerCase() !== market.provider.toLowerCase()
    ) {
      collided.add(key);
    }
  }
  return [...byKey]
    .filter(([key]) => !collided.has(key))
    .map(([, market]) => market);
}

type IRecord = Record<string, unknown>;

function isRecord(value: unknown): value is IRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasText(value: unknown): boolean {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as { text?: unknown }).text === 'string',
  );
}

// Each asset list and the amount its rows show
const ASSET_AMOUNT_KEYS = {
  supplied: 'suppliedAmount',
  borrowed: 'borrowedAmount',
  supply: 'walletBalance',
  borrow: 'available',
} as const;

type IAssetSection = keyof typeof ASSET_AMOUNT_KEYS;
type IAssetAmountKey = (typeof ASSET_AMOUNT_KEYS)[IAssetSection];

const ASSET_SECTIONS: IAssetSection[] = [
  'supplied',
  'borrowed',
  'supply',
  'borrow',
];

function readAssets(value: IRecord, section: IAssetSection) {
  const list = value[section];
  return isRecord(list) && Array.isArray(list.assets) ? list.assets : undefined;
}

function isAssetUsable(entry: unknown, amountKey: IAssetAmountKey): boolean {
  if (!isRecord(entry)) {
    return false;
  }
  const { token } = entry;
  const amount = entry[amountKey];
  return (
    typeof entry.reserveAddress === 'string' &&
    isRecord(token) &&
    typeof token.symbol === 'string' &&
    isRecord(amount) &&
    hasText(amount.title) &&
    hasText(amount.description)
  );
}

// The fiat line some rows read without a guard: an empty one when left out
function withAmountDescription(
  entry: unknown,
  amountKey: IAssetAmountKey,
): unknown {
  if (!isRecord(entry)) {
    return entry;
  }
  const amount = entry[amountKey];
  if (
    !isRecord(amount) ||
    (amount.description !== undefined && amount.description !== null)
  ) {
    return entry;
  }
  return { ...entry, [amountKey]: { ...amount, description: { text: '' } } };
}

// A successful HTTP response can still omit the payload. Zero balances and
// empty asset lists are valid; the sections needed to render the page are not
// optional in the reserves contract.
function hasPageSections(value: unknown): value is IRecord {
  if (!isRecord(value)) {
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
    ASSET_SECTIONS.every((section) => readAssets(value, section)),
  );
}

function isPairUsable(entry: unknown): boolean {
  if (!isRecord(entry)) {
    return false;
  }
  return (
    typeof entry.marketAddress === 'string' &&
    typeof entry.marketName === 'string' &&
    [entry.collateral, entry.loan].every(
      (token) =>
        isRecord(token) &&
        typeof token.reserveAddress === 'string' &&
        typeof token.symbol === 'string',
    )
  );
}

// The page's sections, every asset row usable: what parseBorrowReservesPayload
// hands out
export function isBorrowReservesPayloadUsable(
  value: unknown,
): value is IBorrowReserveItem {
  return (
    hasPageSections(value) &&
    (value.pairs === undefined ||
      (Array.isArray(value.pairs) && value.pairs.every(isPairUsable))) &&
    ASSET_SECTIONS.every((section) =>
      (readAssets(value, section) ?? []).every((entry) =>
        isAssetUsable(entry, ASSET_AMOUNT_KEYS[section]),
      ),
    )
  );
}

/**
 * GET /earn/v1/borrow/reserves' payload, or undefined without the sections
 * the page needs. An asset row without its reserve, token symbol or amount
 * title is left out alone, as is a pair without its market or its tokens; an
 * amount without a description gets an empty one.
 */
export function parseBorrowReservesPayload(
  value: unknown,
): IBorrowReserveItem | undefined {
  if (!hasPageSections(value)) {
    return undefined;
  }
  const payload: IRecord = { ...value };
  if (value.pairs !== undefined) {
    payload.pairs = Array.isArray(value.pairs)
      ? value.pairs.filter(isPairUsable)
      : undefined;
  }
  for (const section of ASSET_SECTIONS) {
    const list = value[section];
    const assets = readAssets(value, section);
    if (!isRecord(list) || !assets) {
      return undefined;
    }
    const amountKey = ASSET_AMOUNT_KEYS[section];
    const usable = assets
      .map((entry) => withAmountDescription(entry, amountKey))
      .filter((entry) => isAssetUsable(entry, amountKey));
    payload[section] = {
      ...list,
      assets: usable,
      ...((section === 'borrowed' || section === 'supplied') &&
      usable.length !== assets.length
        ? { hasDroppedAssets: true }
        : {}),
    };
  }
  return isBorrowReservesPayloadUsable(payload) ? payload : undefined;
}
