import { useSyncExternalStore } from 'react';

import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';

import type {
  IEarnDesktopHoldRow,
  IEarnDesktopShares,
} from './earnDesktopHome.utils';

export type IEarnDesktopHomeAccountSnapshot = {
  hasPositions: boolean;
  shares?: IEarnDesktopShares;
  holdRows?: IEarnDesktopHoldRow[];
  updatedAt: number;
};

type ISavedSnapshots = Record<string, IEarnDesktopHomeAccountSnapshot>;

const MAX_SAVED_SCOPES = 20;

function isValidShareItem(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as {
    key?: unknown;
    name?: unknown;
    logoURI?: unknown;
    value?: unknown;
    percent?: unknown;
    debtValue?: unknown;
    networkIds?: unknown;
    tokens?: unknown;
  };
  if (
    typeof candidate.key !== 'string' ||
    typeof candidate.name !== 'string' ||
    (candidate.logoURI !== undefined &&
      typeof candidate.logoURI !== 'string') ||
    typeof candidate.value !== 'number' ||
    !Number.isFinite(candidate.value) ||
    typeof candidate.percent !== 'number' ||
    !Number.isFinite(candidate.percent) ||
    (candidate.debtValue !== undefined &&
      (typeof candidate.debtValue !== 'number' ||
        !Number.isFinite(candidate.debtValue)))
  ) {
    return false;
  }
  if (
    candidate.networkIds !== undefined &&
    (!Array.isArray(candidate.networkIds) ||
      !candidate.networkIds.every((id) => typeof id === 'string'))
  ) {
    return false;
  }
  if (
    candidate.tokens !== undefined &&
    (!Array.isArray(candidate.tokens) ||
      !candidate.tokens.every(
        (token) =>
          Boolean(token && typeof token === 'object') &&
          typeof (token as { symbol?: unknown }).symbol === 'string',
      ))
  ) {
    return false;
  }
  return true;
}

function isValidAprTextNode(node: unknown): boolean {
  if (node === undefined) return true;
  if (!node || typeof node !== 'object') return false;
  const candidate = node as {
    text?: unknown;
    color?: unknown;
    icon?: unknown;
  };
  if (typeof candidate.text !== 'string') return false;
  if (candidate.color !== undefined && typeof candidate.color !== 'string') {
    return false;
  }
  if (candidate.icon !== undefined) {
    if (!candidate.icon || typeof candidate.icon !== 'object') return false;
    const iconCandidate = candidate.icon as { icon?: unknown; color?: unknown };
    if (typeof iconCandidate.icon !== 'string') return false;
    if (
      iconCandidate.color !== undefined &&
      typeof iconCandidate.color !== 'string'
    ) {
      return false;
    }
  }
  return true;
}

function isValidAprInfo(aprInfo: unknown): boolean {
  if (aprInfo === undefined) return true;
  if (!aprInfo || typeof aprInfo !== 'object') return false;
  const candidate = aprInfo as {
    normal?: unknown;
    highlight?: unknown;
    deprecated?: unknown;
  };
  return (
    isValidAprTextNode(candidate.normal) &&
    isValidAprTextNode(candidate.highlight) &&
    isValidAprTextNode(candidate.deprecated)
  );
}

function isValidBadges(badges: unknown): boolean {
  if (badges === undefined) return true;
  if (!Array.isArray(badges)) return false;
  return badges.every((badge) => {
    if (!badge || typeof badge !== 'object') return false;
    const candidate = badge as { tag?: unknown; tagKey?: unknown };
    return (
      typeof candidate.tag === 'string' &&
      (candidate.tagKey === undefined || typeof candidate.tagKey === 'string')
    );
  });
}

function isValidCatalogRate(rate: unknown): boolean {
  if (rate === undefined || rate === null) return true;
  if (!rate || typeof rate !== 'object') return false;
  const candidate = rate as { kind?: unknown; value?: unknown };
  return (
    typeof candidate.kind === 'string' && typeof candidate.value === 'string'
  );
}

function isValidShares(value: unknown): value is IEarnDesktopShares {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<IEarnDesktopShares>;
  if (
    !Array.isArray(candidate.top) ||
    !candidate.top.every(isValidShareItem) ||
    typeof candidate.total !== 'number' ||
    !Number.isFinite(candidate.total)
  ) {
    return false;
  }
  if (candidate.rest === undefined) return true;
  if (!candidate.rest || typeof candidate.rest !== 'object') return false;
  return (
    typeof candidate.rest.count === 'number' &&
    Number.isFinite(candidate.rest.count) &&
    typeof candidate.rest.percent === 'number' &&
    Number.isFinite(candidate.rest.percent) &&
    Array.isArray(candidate.rest.items) &&
    candidate.rest.items.every(isValidShareItem)
  );
}

function normalizeHoldOffer(
  offer: unknown,
): IEarnDesktopHoldRow['offers'][number] | undefined {
  if (!offer || typeof offer !== 'object') return undefined;
  const candidate = offer as {
    kind?: unknown;
    key?: unknown;
    apr?: unknown;
    isFixedRate?: unknown;
    catalogOffer?: { aprInfo?: unknown; rate?: unknown };
    item?: {
      aprInfo?: unknown;
      provider?: {
        badges?: unknown;
        aprWithoutFee?: unknown;
        rewardUnit?: unknown;
      };
      network?: { networkId?: unknown };
    };
    offer?: {
      market?: unknown;
      symbol?: unknown;
      apy?: unknown;
    };
  };
  if (
    typeof candidate.key !== 'string' ||
    !candidate.key ||
    (typeof candidate.apr !== 'number' && candidate.apr !== null) ||
    typeof candidate.isFixedRate !== 'boolean'
  ) {
    return undefined;
  }
  if (candidate.catalogOffer !== undefined) {
    if (
      !candidate.catalogOffer ||
      typeof candidate.catalogOffer !== 'object' ||
      !isValidAprInfo(candidate.catalogOffer.aprInfo) ||
      !isValidCatalogRate(candidate.catalogOffer.rate)
    ) {
      return undefined;
    }
  }
  const normalizedApr =
    typeof candidate.apr === 'number' && Number.isFinite(candidate.apr)
      ? candidate.apr
      : 0;
  if (candidate.kind === 'protocol') {
    if (
      !candidate.item ||
      typeof candidate.item !== 'object' ||
      !isValidAprInfo(candidate.item.aprInfo) ||
      !candidate.item.provider ||
      typeof candidate.item.provider !== 'object' ||
      !isValidBadges(candidate.item.provider.badges) ||
      (candidate.item.provider.aprWithoutFee !== undefined &&
        typeof candidate.item.provider.aprWithoutFee !== 'string') ||
      (candidate.item.provider.rewardUnit !== undefined &&
        typeof candidate.item.provider.rewardUnit !== 'string') ||
      !candidate.item.network ||
      typeof candidate.item.network !== 'object' ||
      typeof candidate.item.network.networkId !== 'string'
    ) {
      return undefined;
    }
    return {
      ...(offer as IEarnDesktopHoldRow['offers'][number]),
      apr: normalizedApr,
    };
  }
  if (candidate.kind === 'lending') {
    if (
      !candidate.offer ||
      typeof candidate.offer !== 'object' ||
      !candidate.offer.market ||
      typeof candidate.offer.market !== 'object' ||
      typeof candidate.offer.symbol !== 'string' ||
      (candidate.offer.apy !== undefined &&
        typeof candidate.offer.apy !== 'string' &&
        typeof candidate.offer.apy !== 'number')
    ) {
      return undefined;
    }
    return {
      ...(offer as IEarnDesktopHoldRow['offers'][number]),
      apr: normalizedApr,
    };
  }
  return undefined;
}

function normalizeHoldRow(row: unknown): IEarnDesktopHoldRow | undefined {
  if (!row || typeof row !== 'object') return undefined;
  const candidate = row as Partial<IEarnDesktopHoldRow>;
  if (
    typeof candidate.key !== 'string' ||
    !candidate.key ||
    !candidate.token ||
    typeof candidate.token !== 'object' ||
    typeof candidate.token.symbol !== 'string' ||
    (candidate.token.logoURI !== undefined &&
      typeof candidate.token.logoURI !== 'string') ||
    !candidate.asset ||
    typeof candidate.asset !== 'object' ||
    typeof candidate.asset.symbol !== 'string' ||
    (candidate.asset.logoURI !== undefined &&
      typeof candidate.asset.logoURI !== 'string') ||
    (candidate.asset.aprWithoutFee !== undefined &&
      typeof candidate.asset.aprWithoutFee !== 'string') ||
    (candidate.asset.rewardUnit !== undefined &&
      typeof candidate.asset.rewardUnit !== 'string') ||
    !isValidAprInfo(candidate.asset.aprInfo) ||
    !isValidAprInfo(candidate.asset.minAprInfo) ||
    !isValidAprInfo(candidate.asset.maxAprInfo) ||
    typeof candidate.amount !== 'string' ||
    typeof candidate.fiatValueUsd !== 'string' ||
    !Array.isArray(candidate.networkIds) ||
    !candidate.networkIds.every((id) => typeof id === 'string') ||
    !Array.isArray(candidate.offers)
  ) {
    return undefined;
  }
  const normalizedOffers: IEarnDesktopHoldRow['offers'] = [];
  for (const offer of candidate.offers) {
    const normalizedOffer = normalizeHoldOffer(offer);
    if (!normalizedOffer) return undefined;
    normalizedOffers.push(normalizedOffer);
  }
  if (candidate.recommendation !== undefined) {
    if (
      !candidate.recommendation ||
      typeof candidate.recommendation !== 'object' ||
      typeof candidate.recommendation.currency !== 'string' ||
      !candidate.recommendation.item ||
      typeof candidate.recommendation.item !== 'object'
    ) {
      return undefined;
    }
    const recItem = candidate.recommendation.item as {
      annualEarningsFiatValue?: unknown;
      balanceFiatValue?: unknown;
      preferredOfferId?: unknown;
      aprInfo?: unknown;
    };
    if (
      (recItem.annualEarningsFiatValue !== undefined &&
        typeof recItem.annualEarningsFiatValue !== 'string') ||
      (recItem.balanceFiatValue !== undefined &&
        typeof recItem.balanceFiatValue !== 'string') ||
      (recItem.preferredOfferId !== undefined &&
        typeof recItem.preferredOfferId !== 'string') ||
      !isValidAprInfo(recItem.aprInfo)
    ) {
      return undefined;
    }
  }
  return {
    ...(candidate as IEarnDesktopHoldRow),
    asset: {
      ...candidate.asset,
      aprWithoutFee: candidate.asset.aprWithoutFee ?? '',
    },
    offers: normalizedOffers,
  };
}

function normalizeSnapshot(
  value: unknown,
): IEarnDesktopHomeAccountSnapshot | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<IEarnDesktopHomeAccountSnapshot>;
  if (typeof raw.hasPositions !== 'boolean') return undefined;
  let holdRows: IEarnDesktopHoldRow[] | undefined;
  if (Array.isArray(raw.holdRows)) {
    if (raw.holdRows.length === 0) {
      holdRows = [];
    } else {
      const validRows: IEarnDesktopHoldRow[] = [];
      for (const row of raw.holdRows) {
        const normalizedRow = normalizeHoldRow(row);
        if (normalizedRow) validRows.push(normalizedRow);
      }
      holdRows = validRows.length > 0 ? validRows : undefined;
    }
  }
  return {
    hasPositions: raw.hasPositions,
    shares: isValidShares(raw.shares) ? raw.shares : undefined,
    holdRows,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : 0,
  };
}

function readSavedSnapshots(): ISavedSnapshots {
  try {
    const raw =
      appStorage.syncStorage.getObject<Record<string, unknown>>(
        EAppSyncStorageKeys.onekey_earn_desktop_home_snapshot_v1,
      ) ?? {};
    const entries: [string, IEarnDesktopHomeAccountSnapshot][] = [];
    for (const [scope, item] of Object.entries(raw)) {
      const normalized = normalizeSnapshot(item);
      if (scope && normalized) {
        entries.push([scope, normalized]);
      }
    }
    return Object.fromEntries(entries);
  } catch {
    return {};
  }
}

function pruneSnapshots(saved: ISavedSnapshots): ISavedSnapshots {
  const entries = Object.entries(saved);
  if (entries.length <= MAX_SAVED_SCOPES) {
    return saved;
  }
  return Object.fromEntries(
    entries
      .toSorted(([, a], [, b]) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SAVED_SCOPES),
  );
}

let snapshots: ISavedSnapshots = readSavedSnapshots();
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function persistSnapshots(next: ISavedSnapshots) {
  const bounded = pruneSnapshots(next);
  snapshots = bounded;
  notifyListeners();
  try {
    const result = appStorage.syncStorage.setObject(
      EAppSyncStorageKeys.onekey_earn_desktop_home_snapshot_v1,
      bounded,
    );
    if (result) void Promise.resolve(result).catch(() => undefined);
  } catch {
    // Keep in-memory state if syncStorage is unavailable in tests
  }
}

export function getEarnDesktopHomeSnapshotScope({
  accountId,
  indexedAccountId,
  accountMarketsScope,
  currencyId,
}: {
  accountId?: string;
  indexedAccountId?: string;
  accountMarketsScope?: string;
  currencyId?: string;
}): string {
  const isExternal =
    Boolean(accountId) &&
    accountUtils.isExternalAccount({ accountId: accountId ?? '' });
  const ownerPart = isExternal ? '' : indexedAccountId || accountId || '';
  const marketScope = accountMarketsScope || '';
  if (!ownerPart && !marketScope) {
    return '';
  }
  return JSON.stringify([ownerPart, marketScope, currencyId || 'usd']);
}

export const earnDesktopHomeSnapshotStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => snapshots,
  save(
    scope: string,
    patch: {
      hasPositions?: boolean;
      shares?: IEarnDesktopShares | null;
      holdRows?: IEarnDesktopHoldRow[] | null;
    },
  ) {
    if (!scope) return;
    const prev = snapshots[scope];
    const nextHasPositions = patch.hasPositions ?? prev?.hasPositions ?? false;
    let nextShares = prev?.shares;
    if (patch.shares === null) {
      nextShares = undefined;
    } else if (patch.shares !== undefined) {
      nextShares = patch.shares;
    }
    let nextHoldRows = prev?.holdRows;
    if (patch.holdRows === null) {
      nextHoldRows = undefined;
    } else if (patch.holdRows !== undefined) {
      nextHoldRows = patch.holdRows;
    }

    if (
      prev &&
      prev.hasPositions === nextHasPositions &&
      stableStringify(prev.shares ?? null) ===
        stableStringify(nextShares ?? null) &&
      stableStringify(prev.holdRows ?? null) ===
        stableStringify(nextHoldRows ?? null)
    ) {
      return;
    }

    persistSnapshots({
      ...snapshots,
      [scope]: {
        hasPositions: nextHasPositions,
        shares: nextShares,
        holdRows: nextHoldRows,
        updatedAt: Date.now(),
      },
    });
  },
  resetForTest() {
    persistSnapshots({});
  },
  reloadFromStorageForTest() {
    snapshots = readSavedSnapshots();
    notifyListeners();
  },
};

export function useEarnDesktopHomeSnapshot(
  scope: string,
): IEarnDesktopHomeAccountSnapshot | undefined {
  const all = useSyncExternalStore(
    earnDesktopHomeSnapshotStore.subscribe,
    earnDesktopHomeSnapshotStore.getSnapshot,
    earnDesktopHomeSnapshotStore.getSnapshot,
  );
  return scope ? all[scope] : undefined;
}
