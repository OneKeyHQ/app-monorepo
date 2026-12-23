/* eslint-disable @typescript-eslint/no-unused-vars */
import { useCallback } from 'react';

// oxlint-disable-next-line no-restricted-imports -- Write-only tracker map update avoids subscribing to atom changes.
import { useSetAtom } from 'jotai';
import { cloneDeep, isEqual } from 'lodash';

import type { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { EAtomNames } from '../atomNames';
import { globalAtom } from '../utils';

export enum EJotaiContextStoreNames {
  accountSelector = 'accountSelector',
  homeAccountOverview = 'homeAccountOverview',
  urlAccountOverview = 'urlAccountOverview',
  urlAccountHomeTokenList = 'urlAccountHomeTokenList',
  homeTokenList = 'homeTokenList',
  discoveryBrowser = 'discoveryBrowser',
  swap = 'swap',
  swapModal = 'swapModal',
  swapStockFunding = 'swapStockFunding',
  swapHomeMore = 'swapHomeMore',
  swapHomeToken = 'swapHomeToken',
  // The home's docked trade column, apart from the token-row Swap modal.
  swapHomeTradePanel = 'swapHomeTradePanel',
  swapTokenSelector = 'swapTokenSelector',
  marketSwap = 'marketSwap',
  marketSwapReview = 'marketSwapReview',
  earnSwapReview = 'earnSwapReview',
  marketWatchList = 'marketWatchList',
  marketWatchListV2 = 'marketWatchListV2',
  universalSearch = 'universalSearch',
  earn = 'earn',
  sendConfirm = 'sendConfirm',
  signatureConfirm = 'signatureConfirm',
  perps = 'perps',
}
export type IJotaiContextStoreData = {
  storeName: EJotaiContextStoreNames;
  accountSelectorInfo?: {
    sceneName: EAccountSelectorSceneName;
    sceneUrl?: string;
    enabledNum: number[];
  };
};
export type IJotaiContextStoreMapValue = IJotaiContextStoreData & {
  count: number; // provider mirror counts
};
export type IJotaiContextStoreMap = {
  // check buildJotaiContextStoreId()
  [storeId: string]: IJotaiContextStoreMapValue;
};
export const JOTAI_CONTEXT_STORE_REGISTRATION_HEARTBEAT_MS = 20_000;
// Hidden extension tabs may only run chained timers once per minute. Keep the
// lease beyond two throttled heartbeat slots so another active runtime cannot
// prune a live tab before its delayed heartbeat runs.
export const JOTAI_CONTEXT_STORE_REGISTRATION_LEASE_MS = 150_000;
export const EXT_JOTAI_RUNTIME_PORT_PREFIX = 'onekey@EXT_JOTAI_RUNTIME:';

export type IJotaiContextStoreRuntimeRegistration = {
  data: IJotaiContextStoreData;
  registrationId: string;
  storeId: string;
};
export type IJotaiContextStoreRegistrationUpdate =
  | (IJotaiContextStoreRuntimeRegistration & {
      action: 'add' | 'remove';
      revision: number;
      runtimeId?: string;
    })
  | {
      action: 'reconcile-runtime';
      registrations: IJotaiContextStoreRuntimeRegistration[];
      revision: number;
      runtimeId: string;
      // The initiating mirror's store, used only to return its aggregate count.
      storeId: string;
    };
export type IJotaiContextStoreRegistrationUpdateResult = {
  map: IJotaiContextStoreMap;
  mapChanged: boolean;
  registrationCount: number;
};

type IJotaiContextStoreRegistration = {
  data: IJotaiContextStoreData;
  expiresAt: number;
  revision: number;
  runtimeId: string;
  storeId: string;
};

type IJotaiContextStoreRuntimeRevision = {
  expiresAt: number;
  revision: number;
};

export class JotaiContextStoreRegistrationRegistry {
  private readonly registrations = new Map<
    string,
    IJotaiContextStoreRegistration
  >();

  private readonly runtimeRevisions = new Map<
    string,
    IJotaiContextStoreRuntimeRevision
  >();

  private lastMapFingerprint = JSON.stringify({});

  constructor(
    private readonly options: {
      leaseMs?: number;
      now?: () => number;
    } = {},
  ) {}

  private get leaseMs() {
    return this.options.leaseMs ?? JOTAI_CONTEXT_STORE_REGISTRATION_LEASE_MS;
  }

  private get now() {
    return this.options.now ?? Date.now;
  }

  private pruneExpired(now: number) {
    for (const [registrationId, registration] of this.registrations) {
      if (registration.expiresAt <= now) {
        this.registrations.delete(registrationId);
      }
    }
    for (const [runtimeId, runtimeRevision] of this.runtimeRevisions) {
      if (runtimeRevision.expiresAt <= now) {
        this.runtimeRevisions.delete(runtimeId);
      }
    }
  }

  private buildMap(): IJotaiContextStoreMap {
    const map: IJotaiContextStoreMap = {};
    const registrations = [...this.registrations.entries()].toSorted(
      ([registrationIdA], [registrationIdB]) =>
        registrationIdA.localeCompare(registrationIdB),
    );
    for (const [, { data, storeId }] of registrations) {
      const current = map[storeId];
      const enabledNum = new Set([
        ...(current?.accountSelectorInfo?.enabledNum ?? []),
        ...(data.accountSelectorInfo?.enabledNum ?? []),
      ]);
      map[storeId] = {
        storeName: data.storeName,
        accountSelectorInfo: data.accountSelectorInfo
          ? {
              ...data.accountSelectorInfo,
              enabledNum: [...enabledNum].toSorted((a, b) => a - b),
            }
          : current?.accountSelectorInfo,
        count: (current?.count ?? 0) + 1,
      };
    }
    return map;
  }

  private buildUpdateResult(
    storeId?: string,
  ): IJotaiContextStoreRegistrationUpdateResult {
    const map = this.buildMap();
    const mapFingerprint = JSON.stringify(map);
    const mapChanged = mapFingerprint !== this.lastMapFingerprint;
    this.lastMapFingerprint = mapFingerprint;
    return {
      map,
      mapChanged,
      registrationCount: storeId ? (map[storeId]?.count ?? 0) : 0,
    };
  }

  getNextExpirationDelayMs() {
    let nextExpiresAt: number | undefined;
    for (const registration of this.registrations.values()) {
      nextExpiresAt = Math.min(
        nextExpiresAt ?? registration.expiresAt,
        registration.expiresAt,
      );
    }
    for (const runtimeRevision of this.runtimeRevisions.values()) {
      nextExpiresAt = Math.min(
        nextExpiresAt ?? runtimeRevision.expiresAt,
        runtimeRevision.expiresAt,
      );
    }
    return nextExpiresAt === undefined
      ? undefined
      : Math.max(0, nextExpiresAt - this.now());
  }

  pruneExpiredRegistrations() {
    this.pruneExpired(this.now());
    return this.buildUpdateResult();
  }

  removeRuntime(runtimeId: string): IJotaiContextStoreRegistrationUpdateResult {
    this.pruneExpired(this.now());
    if (runtimeId) {
      for (const [registrationId, registration] of this.registrations) {
        if (registration.runtimeId === runtimeId) {
          this.registrations.delete(registrationId);
        }
      }
      this.runtimeRevisions.delete(runtimeId);
    }
    return this.buildUpdateResult();
  }

  update(
    update: IJotaiContextStoreRegistrationUpdate,
  ): IJotaiContextStoreRegistrationUpdateResult {
    const now = this.now();
    this.pruneExpired(now);
    if (update.action === 'reconcile-runtime') {
      const runtimeRevision = this.runtimeRevisions.get(update.runtimeId);
      const latestRuntimeRevision = runtimeRevision?.revision ?? -1;
      if (update.revision > latestRuntimeRevision) {
        for (const [registrationId, registration] of this.registrations) {
          if (registration.runtimeId === update.runtimeId) {
            this.registrations.delete(registrationId);
          }
        }
        update.registrations.forEach((registration) => {
          this.registrations.set(registration.registrationId, {
            data: {
              ...registration.data,
              accountSelectorInfo: registration.data.accountSelectorInfo
                ? {
                    ...registration.data.accountSelectorInfo,
                    enabledNum: [
                      ...registration.data.accountSelectorInfo.enabledNum,
                    ],
                  }
                : undefined,
            },
            expiresAt: now + this.leaseMs,
            revision: update.revision,
            runtimeId: update.runtimeId,
            storeId: registration.storeId,
          });
        });
        this.runtimeRevisions.set(update.runtimeId, {
          expiresAt: now + this.leaseMs,
          revision: update.revision,
        });
      } else if (runtimeRevision && update.revision === latestRuntimeRevision) {
        runtimeRevision.expiresAt = now + this.leaseMs;
        for (const registration of this.registrations.values()) {
          if (registration.runtimeId === update.runtimeId) {
            registration.expiresAt = now + this.leaseMs;
          }
        }
      }
    } else {
      const latestRevision =
        this.registrations.get(update.registrationId)?.revision ?? -1;
      if (update.revision > latestRevision) {
        if (update.action === 'add') {
          this.registrations.set(update.registrationId, {
            data: {
              ...update.data,
              accountSelectorInfo: update.data.accountSelectorInfo
                ? {
                    ...update.data.accountSelectorInfo,
                    enabledNum: [...update.data.accountSelectorInfo.enabledNum],
                  }
                : undefined,
            },
            expiresAt: now + this.leaseMs,
            revision: update.revision,
            runtimeId:
              update.runtimeId ?? update.registrationId.split(':')[0] ?? '',
            storeId: update.storeId,
          });
        } else {
          this.registrations.delete(update.registrationId);
        }
      }
    }

    return this.buildUpdateResult(update.storeId);
  }
}

export const {
  target: jotaiContextStoreMapAtom,
  use: useJotaiContextStoreMapAtom,
} = globalAtom<IJotaiContextStoreMap>({
  name: EAtomNames.jotaiContextStoreMapAtom,
  initialValue: {},
});

let memoMap: IJotaiContextStoreMap = {};

export function syncJotaiContextTrackerMap(map: IJotaiContextStoreMap) {
  memoMap = map;
}

// Every Provider mount and unmount rewrites this map, and on split-runtime
// targets each write to the global atom is a request to the background
// runtime. Opening a screen mounts a run of Providers in one commit, so those
// writes arrive as a burst whose intermediate maps nobody reads: consumers in
// this runtime take the map from `getJotaiContextTrackerMap()` synchronously,
// and the atom itself only drives the root Providers rendered from the settled
// map. Send the final map of each batch instead, and nothing at all when a
// Provider mounts and unmounts within the same batch.
let pendingWrite: ((map: IJotaiContextStoreMap) => void) | undefined;
// A snapshot, never `memoMap` itself: the tracker edits the live map in place
// (`count -= 1`, `delete map[key]`) before handing over a shallow copy, so a
// comparison against the live object would find the removal already applied on
// both sides and drop the write, leaving the store listed in the atom and its
// root Provider mounted after the last mirror is gone.
let lastWrittenMap: IJotaiContextStoreMap = {};

function flushContextTrackerMapWrite() {
  const write = pendingWrite;
  pendingWrite = undefined;
  if (!write || isEqual(memoMap, lastWrittenMap)) {
    return;
  }
  // The atom gets the snapshot too, so it never holds an object that is later
  // edited under it without a write.
  const snapshot = cloneDeep(memoMap);
  lastWrittenMap = snapshot;
  write(snapshot);
}

export function useJotaiContextTrackerMap() {
  const setMap = useSetAtom(jotaiContextStoreMapAtom.atom());

  const setMapFinal = useCallback(
    (mapUpdate: IJotaiContextStoreMap) => {
      syncJotaiContextTrackerMap(mapUpdate);
      const wasScheduled = Boolean(pendingWrite);
      // Any instance's setter writes the same global atom; keep the newest so
      // a batch is never flushed through a Provider that has since unmounted.
      pendingWrite = setMap;
      if (!wasScheduled) {
        void Promise.resolve().then(flushContextTrackerMapWrite);
      }
    },
    [setMap],
  );
  return { setMap: setMapFinal };
}

export function getJotaiContextTrackerMap() {
  return memoMap;
}

const backgroundRegistrationRegistry =
  new JotaiContextStoreRegistrationRegistry();
let backgroundRegistrationUpdateQueue = Promise.resolve();
let backgroundRegistrationExpiryTimer:
  | ReturnType<typeof setTimeout>
  | undefined;

async function publishBackgroundRegistrationMap(
  result: IJotaiContextStoreRegistrationUpdateResult,
) {
  syncJotaiContextTrackerMap(result.map);
  if (result.mapChanged) {
    await jotaiContextStoreMapAtom.set(result.map);
  }
}

function scheduleBackgroundRegistrationExpiry() {
  if (backgroundRegistrationExpiryTimer) {
    clearTimeout(backgroundRegistrationExpiryTimer);
    backgroundRegistrationExpiryTimer = undefined;
  }
  const delayMs = backgroundRegistrationRegistry.getNextExpirationDelayMs();
  if (delayMs === undefined) {
    return;
  }
  backgroundRegistrationExpiryTimer = setTimeout(() => {
    backgroundRegistrationExpiryTimer = undefined;
    const expiryTask = backgroundRegistrationUpdateQueue.then(async () => {
      try {
        await publishBackgroundRegistrationMap(
          backgroundRegistrationRegistry.pruneExpiredRegistrations(),
        );
      } finally {
        scheduleBackgroundRegistrationExpiry();
      }
    });
    backgroundRegistrationUpdateQueue = expiryTask.then(
      () => undefined,
      () => undefined,
    );
  }, delayMs);
}

export function updateJotaiContextStoreRegistration(
  update: IJotaiContextStoreRegistrationUpdate,
): Promise<IJotaiContextStoreRegistrationUpdateResult> {
  const updateTask = backgroundRegistrationUpdateQueue.then(async () => {
    const result = backgroundRegistrationRegistry.update(update);
    try {
      await publishBackgroundRegistrationMap(result);
    } finally {
      scheduleBackgroundRegistrationExpiry();
    }
    return result;
  });
  backgroundRegistrationUpdateQueue = updateTask.then(
    () => undefined,
    () => undefined,
  );
  return updateTask;
}

export function removeJotaiContextStoreRuntimeRegistrations(
  runtimeId: string,
): Promise<IJotaiContextStoreRegistrationUpdateResult> {
  const removeTask = backgroundRegistrationUpdateQueue.then(async () => {
    const result = backgroundRegistrationRegistry.removeRuntime(runtimeId);
    try {
      await publishBackgroundRegistrationMap(result);
    } finally {
      scheduleBackgroundRegistrationExpiry();
    }
    return result;
  });
  backgroundRegistrationUpdateQueue = removeTask.then(
    () => undefined,
    () => undefined,
  );
  return removeTask;
}
