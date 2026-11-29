import { useSyncExternalStore } from 'react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';

import {
  deriveGuideDisplayState,
  deriveGuideState,
  getPreviewGuideState,
  hasGuideGas,
  shouldShowGuide,
} from './earnGuide.utils';

import type {
  IEarnGuideDisplayState,
  IEarnGuideSaved,
  IEarnGuideState,
  IEarnGuideStep,
} from './earnGuide.utils';

/** What the home knows about the account, for the card and the modal */
export type IEarnGuideLive = {
  scope: string;
  hasWallet: boolean;
  isWatching: boolean;
  hasPositions: boolean;
  isLoading: boolean;
  hasGas: boolean;
};

export type IEarnGuideRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Where the card is, and whether the pointer is over it (its ink lit) */
export type IEarnGuideCardPlace = IEarnGuideRect & { isHovered?: boolean };

/** Takes the guide out: covers the modal, has `leave` remove it, and goes
 * back into the card or fades. False when it draws no way out (narrow
 * windows, where the modal slides away by itself). `leaveRendersPage`: the
 * leave brings a page to render (the hero once the guide ends, the
 * positions page), which would stall a way out already moving */
export type IEarnGuideCloseDrawer = (
  leave: () => void,
  shownStep: IEarnGuideStep,
  leaveRendersPage?: boolean,
) => boolean;

type IEarnGuideSnapshot = {
  saved: Record<string, IEarnGuideSaved>;
  pendingSubmitted?: Record<string, IPendingSubmitted>;
  pendingReconciliation?: Record<
    string,
    { token: string; status: 'checking' | 'pending' }
  >;
  live?: IEarnGuideLive;
  /** The modal's own check of ETH on Base while step 1 waits */
  polledGas?: { scope: string; amount: number };
  /** The preview key's step; nothing in it is saved or sent */
  previewStep?: IEarnGuideStep;
  /** What was typed in the preview's deposit, for its step 4 */
  previewAmount?: string;
  /** The guide modal is up: the preview key works over it too */
  isModalOpen?: boolean;
  /** The modal's ink header, where the growing card's ink ends */
  headerHeight?: number;
  /** The modal closed on a finish (Done, My portfolio), not
      back to the card */
  closesOnFinish?: boolean;
};

type ISubmittedPatch = Required<
  Pick<IEarnGuideSaved, 'depositedAt' | 'amount' | 'vaultKey'>
>;
type IPendingSubmitted = {
  receiptId: string;
  patch: ISubmittedPatch;
  status: 'saving' | 'failed';
};

const EMPTY_SAVED: IEarnGuideSaved = {};

function readSaved(): Record<string, IEarnGuideSaved> {
  try {
    return (
      appStorage.syncStorage.getObject<Record<string, IEarnGuideSaved>>(
        EAppSyncStorageKeys.onekey_earn_desktop_guide_v1,
      ) ?? {}
    );
  } catch {
    return {};
  }
}

let snapshot: IEarnGuideSnapshot = { saved: readSaved() };
const listeners = new Set<() => void>();
const ordinaryWrites = new Set<Promise<void>>();
let submittedWrite: Promise<void> | undefined;
// Where the card is now, set by the card while it shows: the guide goes back
// into it there, wherever a resize has moved it since the press
let cardMeasurer: (() => IEarnGuideCardPlace | undefined) | undefined;
// Set by the home while it shows the guide: the modal's way out is drawn
// there, around the card
let closeDrawer: IEarnGuideCloseDrawer | undefined;

function update(next: Partial<IEarnGuideSnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

function updateSubmitted(next: Partial<IEarnGuideSnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      /* Keep the submitted receipt recoverable. */
    }
  });
}

function writeSaved(saved: Record<string, IEarnGuideSaved>) {
  update({ saved });
  if (submittedWrite) return;
  const result = appStorage.syncStorage.setObject(
    EAppSyncStorageKeys.onekey_earn_desktop_guide_v1,
    saved,
  );
  if (result) {
    const tracked = Promise.resolve(result).catch(() => undefined);
    ordinaryWrites.add(tracked);
    void tracked.finally(() => ordinaryWrites.delete(tracked));
  }
}

function startSubmittedWrite(): Promise<void> {
  if (submittedWrite) return submittedWrite;
  const write = async () => {
    try {
      await Promise.all(ordinaryWrites);
      let needsWrite = true;
      while (needsWrite) {
        needsWrite = false;
        const saved = snapshot.saved;
        try {
          await appStorage.syncStorage.setObject(
            EAppSyncStorageKeys.onekey_earn_desktop_guide_v1,
            saved,
          );
          const raw = appStorage.syncStorage.getString(
            EAppSyncStorageKeys.onekey_earn_desktop_guide_v1,
          );
          if (
            !raw ||
            JSON.stringify(JSON.parse(raw) as unknown) !== JSON.stringify(saved)
          )
            throw new OneKeyLocalError(
              'Submitted guide storage was not confirmed',
            );
          if (snapshot.saved === saved) {
            const pending = { ...snapshot.pendingSubmitted };
            for (const [scope, item] of Object.entries(pending)) {
              const value = saved[scope];
              if (
                item.status === 'saving' &&
                value?.submissionId === item.receiptId &&
                value.depositedAt === item.patch.depositedAt &&
                value.amount === item.patch.amount &&
                value.vaultKey === item.patch.vaultKey
              )
                delete pending[scope];
            }
            updateSubmitted({ pendingSubmitted: pending });
          }
          needsWrite =
            snapshot.saved !== saved ||
            Object.values(snapshot.pendingSubmitted ?? {}).some(
              (item) => item.status === 'saving',
            );
        } catch {
          const pending = { ...snapshot.pendingSubmitted };
          for (const [scope, item] of Object.entries(pending)) {
            if (
              item.status === 'saving' &&
              saved[scope]?.submissionId === item.receiptId &&
              saved[scope]?.depositedAt === item.patch.depositedAt &&
              saved[scope]?.amount === item.patch.amount &&
              saved[scope]?.vaultKey === item.patch.vaultKey
            )
              pending[scope] = { ...item, status: 'failed' };
          }
          updateSubmitted({ pendingSubmitted: pending });
          // A newer snapshot was not part of the failed write. It may include
          // another account's preferences or a later submitted receipt.
          needsWrite =
            snapshot.saved !== saved ||
            Object.values(snapshot.pendingSubmitted ?? {}).some(
              (item) => item.status === 'saving',
            );
        }
      }
    } finally {
      // Release ownership before the async function resolves so writes queued
      // by subscribers can start their own flush after this loop stops.
      submittedWrite = undefined;
    }
  };
  submittedWrite = write();
  return submittedWrite;
}

function saveScope(scope: string, patch: IEarnGuideSaved) {
  const pending = snapshot.pendingSubmitted?.[scope];
  writeSaved({
    ...snapshot.saved,
    [scope]: {
      ...snapshot.saved[scope],
      ...patch,
      ...(pending ? { ...pending.patch, submissionId: pending.receiptId } : {}),
    },
  });
}

// One store for the home's card and the guide modal: desktop and web run both
// in one JS runtime, the only places this layout renders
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
      ...(platformEnv.isDesktop && current?.scope !== live.scope
        ? { polledGas: undefined }
        : {}),
    });
  },
  setPolledGas(polledGas: IEarnGuideSnapshot['polledGas']) {
    update({ polledGas });
  },
  setCardMeasurer(
    measure: (() => IEarnGuideCardPlace | undefined) | undefined,
  ) {
    cardMeasurer = measure;
  },
  measureCard: () => cardMeasurer?.(),
  setCloseDrawer(drawer: IEarnGuideCloseDrawer | undefined) {
    closeDrawer = drawer;
  },
  /** Has the home draw the guide's way out, then `leave` remove the modal.
   * False: nothing drawn, the modal goes as it does */
  drawClose: (
    leave: () => void,
    shownStep: IEarnGuideStep,
    leaveRendersPage?: boolean,
  ) => closeDrawer?.(leave, shownStep, leaveRendersPage) ?? false,
  setModalOpen(isModalOpen: boolean) {
    if (Boolean(snapshot.isModalOpen) !== isModalOpen) {
      update({ isModalOpen });
    }
  },
  setHeaderHeight(headerHeight: number) {
    if (headerHeight !== snapshot.headerHeight) {
      update({ headerHeight });
    }
  },
  setClosesOnFinish(closesOnFinish: boolean) {
    if (Boolean(snapshot.closesOnFinish) !== closesOnFinish) {
      update({ closesOnFinish });
    }
  },
  save(scope: string, patch: IEarnGuideSaved) {
    saveScope(scope, patch);
  },
  saveSubmitted(
    scope: string,
    patch: ISubmittedPatch,
    receiptId: string,
  ): Promise<boolean> {
    const pendingSubmitted = {
      ...snapshot.pendingSubmitted,
      [scope]: { receiptId, patch: { ...patch }, status: 'saving' as const },
    };
    const saved = {
      ...snapshot.saved,
      [scope]: { ...snapshot.saved[scope], ...patch, submissionId: receiptId },
    };
    updateSubmitted({ saved, pendingSubmitted });
    return startSubmittedWrite().then(
      () =>
        snapshot.saved[scope]?.submissionId === receiptId &&
        !snapshot.pendingSubmitted?.[scope],
    );
  },
  retrySubmitted(scope: string): Promise<boolean> {
    const item = snapshot.pendingSubmitted?.[scope];
    if (!item) return Promise.resolve(true);
    updateSubmitted({
      pendingSubmitted: {
        ...snapshot.pendingSubmitted,
        [scope]: { ...item, status: 'saving' },
      },
    });
    return startSubmittedWrite().then(
      () =>
        snapshot.saved[scope]?.submissionId === item.receiptId &&
        !snapshot.pendingSubmitted?.[scope],
    );
  },
  setReconciliationStatus(
    scope: string,
    token: string,
    status: 'checking' | 'pending',
  ) {
    const current = snapshot.pendingReconciliation?.[scope];
    if (current && current.token !== token) return false;
    updateSubmitted({
      pendingReconciliation: {
        ...snapshot.pendingReconciliation,
        [scope]: { token, status },
      },
    });
    return true;
  },
  clearReconciliation(scope: string, token: string) {
    if (snapshot.pendingReconciliation?.[scope]?.token !== token) return;
    const pending = { ...snapshot.pendingReconciliation };
    delete pending[scope];
    updateSubmitted({ pendingReconciliation: pending });
  },
  setSkipped(scope: string, skipped: boolean) {
    saveScope(scope, { skipped });
  },
  setCollapsed(scope: string, collapsed: boolean) {
    saveScope(scope, { collapsed });
  },
  /** Starts the account's progress over without changing its display choices. */
  reset(scope: string) {
    if (
      snapshot.pendingSubmitted?.[scope] ||
      snapshot.pendingReconciliation?.[scope]
    )
      return;
    const { [scope]: _, ...rest } = snapshot.saved;
    const previous = snapshot.saved[scope];
    const { skipped, collapsed } = previous ?? {};
    writeSaved(
      skipped === undefined && collapsed === undefined
        ? rest
        : { ...rest, [scope]: { skipped, collapsed } },
    );
    update({ polledGas: undefined });
  },
  setPreview(previewStep: IEarnGuideStep | undefined, previewAmount?: string) {
    update({
      previewStep,
      previewAmount: previewStep
        ? (previewAmount ?? snapshot.previewAmount)
        : '',
    });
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
  state: IEarnGuideState;
  displayState: IEarnGuideDisplayState;
  isShown: boolean;
  isSkipped: boolean;
  isCollapsed: boolean;
  persistenceStatus?: 'saving' | 'failed';
  reconciliationStatus?: 'checking' | 'pending';
  isPreview: boolean;
  /** What the preview's deposit took, for its step 4 */
  previewAmount?: string;
  live?: IEarnGuideLive;
};

/** The guide as the card and the modal show it */
export function useEarnGuide(): IEarnGuide {
  const snap = useEarnGuideSnapshot();
  const { live, previewStep } = snap;
  const scope = live?.scope ?? 'none';
  const saved = snap.saved[scope] ?? EMPTY_SAVED;
  const hasGas =
    Boolean(live?.hasGas) ||
    (snap.polledGas?.scope === scope && hasGuideGas(snap.polledGas.amount));
  const state = previewStep
    ? getPreviewGuideState(previewStep)
    : deriveGuideState({ hasGas, saved });
  return {
    scope,
    saved,
    state,
    displayState: deriveGuideDisplayState(state),
    isShown: live
      ? shouldShowGuide({
          ...live,
          saved,
          previewStep,
          isDesktop: platformEnv.isDesktop,
        })
      : Boolean(previewStep),
    isSkipped: Boolean(platformEnv.isDesktop && saved.skipped),
    isCollapsed: Boolean(platformEnv.isDesktop && saved.collapsed),
    persistenceStatus: platformEnv.isDesktop
      ? snap.pendingSubmitted?.[scope]?.status
      : undefined,
    reconciliationStatus: platformEnv.isDesktop
      ? snap.pendingReconciliation?.[scope]?.status
      : undefined,
    isPreview: Boolean(previewStep),
    previewAmount: snap.previewAmount,
    live,
  };
}
