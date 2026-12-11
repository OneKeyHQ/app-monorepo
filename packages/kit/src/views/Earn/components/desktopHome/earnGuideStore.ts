import { useSyncExternalStore } from 'react';

import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';

import {
  deriveGuideFlow,
  hasGuideFeeStep,
  hasGuideGas,
  normalizeGuideSaved,
  shouldShowGuide,
} from './earnGuide.utils';

import type {
  IEarnGuideFlow,
  IEarnGuideSaved,
  IEarnGuideSavedStored,
} from './earnGuide.utils';

/** What the home knows about the account, for the guide */
export type IEarnGuideLive = {
  scope: string;
  hasWallet: boolean;
  isWatching: boolean;
  hasPositions: boolean;
  isLoading: boolean;
  hasGas: boolean;
};

type IEarnGuideSnapshot = {
  saved: Record<string, IEarnGuideSaved>;
  live?: IEarnGuideLive;
  /** The guide's own check of ETH on Base while the fee step waits */
  polledGas?: { scope: string; amount: number };
  /** Whether the guide's deposit would be sponsored (B8); none while the read is out */
  sponsor?: { scope: string; sponsored: boolean };
  /** Accounts whose guide the pill's X hid; never saved, so a launch shows it again (GUIDE-07) */
  hiddenScopes: ReadonlySet<string>;
  /** Step cards open in Earn windows: no pill while one shows (D120) */
  windowCards: number;
};

const EMPTY_SAVED: IEarnGuideSaved = {};

function readSaved(): Record<string, IEarnGuideSaved> {
  try {
    const saved =
      appStorage.syncStorage.getObject<Record<string, IEarnGuideSavedStored>>(
        EAppSyncStorageKeys.onekey_earn_desktop_guide_v1,
      ) ?? {};
    return Object.fromEntries(
      Object.entries(saved).map(([scope, entry]) => [
        scope,
        normalizeGuideSaved(entry),
      ]),
    );
  } catch {
    return {};
  }
}

let snapshot: IEarnGuideSnapshot = {
  saved: readSaved(),
  hiddenScopes: new Set(),
  windowCards: 0,
};
const listeners = new Set<() => void>();

function update(next: Partial<IEarnGuideSnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

function writeSaved(saved: Record<string, IEarnGuideSaved>) {
  update({ saved });
  // A failed write keeps the session's state; the next write carries it
  try {
    const result = appStorage.syncStorage.setObject(
      EAppSyncStorageKeys.onekey_earn_desktop_guide_v1,
      saved,
    );
    if (result) void Promise.resolve(result).catch(() => undefined);
  } catch {
    // Kept in memory until the next write
  }
}

function saveScope(scope: string, patch: IEarnGuideSaved) {
  writeSaved({
    ...snapshot.saved,
    [scope]: { ...snapshot.saved[scope], ...patch },
  });
}

// One store for the home's guide and the Earn window it opens, in the UI
// runtime: desktop and web run both there, and on iOS, Android and the
// extension the background never reads it. Progress persists through
// syncStorage (MMKV owned by the background on native, mirrored in the UI)
export const earnGuideStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => snapshot,
  setLive(live: IEarnGuideLive) {
    const current = snapshot.live;
    if (
      current &&
      (Object.keys(live) as (keyof IEarnGuideLive)[]).every(
        (key) => current[key] === live[key],
      )
    ) {
      return;
    }
    update({
      live,
      ...(current?.scope !== live.scope ? { polledGas: undefined } : {}),
    });
  },
  setPolledGas(polledGas: IEarnGuideSnapshot['polledGas']) {
    update({ polledGas });
  },
  setSponsor(sponsor: IEarnGuideSnapshot['sponsor']) {
    const current = snapshot.sponsor;
    if (
      current?.scope === sponsor?.scope &&
      current?.sponsored === sponsor?.sponsored
    )
      return;
    update({ sponsor });
  },
  hideForSession(scope: string) {
    if (snapshot.hiddenScopes.has(scope)) return;
    update({ hiddenScopes: new Set([...snapshot.hiddenScopes, scope]) });
  },
  showForSession(scope: string) {
    if (!snapshot.hiddenScopes.has(scope)) return;
    const hiddenScopes = new Set(snapshot.hiddenScopes);
    hiddenScopes.delete(scope);
    update({ hiddenScopes });
  },
  save(scope: string, patch: IEarnGuideSaved) {
    saveScope(scope, patch);
  },
  /** The entry card folded into the pill, or back (D125, D127) */
  setCollapsed(scope: string, collapsed: boolean) {
    if (Boolean(snapshot.saved[scope]?.collapsed) === collapsed) return;
    saveScope(scope, { collapsed });
  },
  /** A window shows a step card until the returned release runs */
  openWindowCard() {
    update({ windowCards: snapshot.windowCards + 1 });
    let isReleased = false;
    return () => {
      if (isReleased) return;
      isReleased = true;
      update({ windowCards: Math.max(0, snapshot.windowCards - 1) });
    };
  },
};

export function useEarnGuideSnapshot() {
  return useSyncExternalStore(
    earnGuideStore.subscribe,
    earnGuideStore.getSnapshot,
    earnGuideStore.getSnapshot,
  );
}

export type IEarnGuide = {
  scope: string;
  saved: IEarnGuideSaved;
  flow: IEarnGuideFlow;
  /** ETH on Base covers the fee, by the home's balances or the guide's own check */
  hasGas: boolean;
  /** The guide's own check of ETH on Base, when it has one for this account */
  polledGas?: number;
  /** Undefined while the sponsorship read is out */
  sponsored?: boolean;
  isShown: boolean;
  /** Folded into the pill (D125, P402): kept across launches */
  isCollapsed: boolean;
  /** A window shows one of the guide's step cards */
  isCardOpen: boolean;
  live?: IEarnGuideLive;
};

/** The guide for the account the home shows */
export function useEarnGuide(): IEarnGuide {
  const snap = useEarnGuideSnapshot();
  const { live } = snap;
  const scope = live?.scope ?? 'none';
  const saved = snap.saved[scope] ?? EMPTY_SAVED;
  const polledGas =
    snap.polledGas?.scope === scope ? snap.polledGas.amount : undefined;
  const hasGas = Boolean(live?.hasGas) || hasGuideGas(polledGas);
  const sponsored =
    snap.sponsor?.scope === scope ? snap.sponsor.sponsored : undefined;
  const flow = deriveGuideFlow({
    feeStep: hasGuideFeeStep({ saved, hasGas, sponsored }),
    hasGas,
    hasPositions: Boolean(live?.hasPositions),
    completed: saved.completed,
  });
  return {
    scope,
    saved,
    flow,
    hasGas,
    polledGas,
    sponsored,
    isShown: live
      ? shouldShowGuide({
          ...live,
          saved,
          isHidden: snap.hiddenScopes.has(scope),
        })
      : false,
    isCollapsed: Boolean(saved.collapsed),
    isCardOpen: snap.windowCards > 0,
    live,
  };
}
