import { startTransition, useEffect, useState } from 'react';

import { View } from 'react-native';

import { globalColdStartHydrationReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/coldStartReady';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import {
  clearDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { primeHomeTokenListCellsFromColdStart } from '../../states/jotai/contexts/tokenList/cells/coldStart';

// Web/desktop gate the React mount on BOTH:
//   - globalJotaiStorageReadyHandler: source-of-truth atoms have been
//     reconciled from JotaiStorage IDB into the jotai store, so first render
//     sees real values rather than defaults.
//   - globalColdStartHydrationReadyHandler: cold-start hydration has
//     populated globalThis.__ONEKEY_CTX_ATOM_SNAPSHOT__ (L2). Without this,
//     a JotaiContextStore Provider that mounts immediately after React
//     mount would call hydrateContextColdStartCacheForProvider before the
//     snapshot is in globalThis and silently no-op.
// L1 (per-atom mirror) was removed, so there is no "happy path early
// release" — both gates are simply awaited in parallel under a single
// safety timer.
// Native/extension keep the existing single-handler gate to preserve their
// current boot semantics.
const isWebOrDesktop = platformEnv.isWeb || platformEnv.isDesktop;

// Stop waiting for the optional display snapshot after five seconds. Desktop
// still needs a verified wallet DB and persisted atom state before mounting.
const GATE_SAFETY_TIMEOUT_MS = 5000;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T | 'timeout'> {
  return new Promise<T | 'timeout'>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve('timeout');
    }, ms);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve('timeout');
      },
    );
  });
}

async function waitForJotaiReadyOnWebOrDesktop(): Promise<boolean> {
  const result = await withTimeout(
    Promise.all([
      globalColdStartHydrationReadyHandler.ready,
      globalJotaiStorageReadyHandler.ready,
    ]),
    GATE_SAFETY_TIMEOUT_MS,
  );
  if (result !== 'timeout') return true;

  const persistentStateReady = globalJotaiStorageReadyHandler.isReady;
  const ready = !platformEnv.isDesktop || persistentStateReady;
  defaultLogger.app.bootRecovery.coldStartGateTimeout(
    `[GlobalJotaiReady] cold-start gate exceeded ${GATE_SAFETY_TIMEOUT_MS}ms; ${ready ? 'mounting without all startup state' : 'waiting for desktop persistent state'}`,
  );
  (globalThis as Record<string, unknown>).__ONEKEY_COLD_START_GATE_TIMEOUT__ =
    true;

  return ready;
}

const jsEntryStart: number =
  (globalThis as any).__ONEKEY_MAIN_ENTRY_START__ || Date.now();

function logGlobalJotaiReady(message: string) {
  if (
    platformEnv.isNativeMainThread &&
    platformEnv.enableNativeBackgroundThread
  ) {
    const elapsed = Date.now() - jsEntryStart;
    defaultLogger.app.appUpdate.log(
      `[GlobalJotaiReady] ${message} (+${elapsed}ms)`,
    );
  }
}

function isReadySync(): boolean {
  if (isWebOrDesktop) {
    // Both gates must have settled before we can claim sync-ready. Without
    // L1 there is no "fast happy path" — the source-of-truth handler is
    // required for atom correctness, the cold-start handler is required so
    // the L2 ctx snapshot is in globalThis before any Provider mounts.
    return (
      globalColdStartHydrationReadyHandler.isReady &&
      globalJotaiStorageReadyHandler.isReady
    );
  }
  return globalJotaiStorageReadyHandler.isReady;
}

export function GlobalJotaiReady({ children }: { children: any }) {
  const [isReady, setIsReady] = useState(() => {
    const ready = isReadySync();
    if (ready) {
      primeHomeTokenListCellsFromColdStart();
    }
    return ready;
  });
  logGlobalJotaiReady(`render isReady=${isReady}, syncReady=${isReadySync()}`);
  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog(
      'GlobalJotaiReady render',
      `isReady=${isReady}, syncReady=${isReadySync()}`,
    );
  }
  useEffect(() => {
    if (isReadySync()) {
      logGlobalJotaiReady('effect sees ready=true, rendering children');
      primeHomeTokenListCellsFromColdStart();
      setIsReady(true);
      return;
    }
    logGlobalJotaiReady('effect waiting for ready promise');
    let isMounted = true;
    const release = () => {
      if (!isMounted) return;
      logGlobalJotaiReady('gate releasing');
      primeHomeTokenListCellsFromColdStart();
      startTransition(() => {
        if (process.env.NODE_ENV !== 'production') {
          debugLandingLog('GlobalJotaiReady resolved', 'released');
        }
        setIsReady(true);
      });
    };
    if (isWebOrDesktop) {
      void waitForJotaiReadyOnWebOrDesktop().then(async (ready) => {
        if (!ready) {
          // A slow migration is not a storage failure. Keep the wallet gated,
          // and offer a retry only if startup remains stalled.
          const result = await withTimeout(
            globalJotaiStorageReadyHandler.ready,
            25_000,
          );
          if (result === 'timeout' && isMounted) {
            const stalled = reportDesktopIndexedDbStartupFault(
              'OneKeyGlobalStates',
              'open',
              new DOMException(
                'Persistent startup state is still unavailable',
                'TimeoutError',
              ),
              undefined,
              { provisional: true },
            );
            await globalJotaiStorageReadyHandler.ready;
            if (stalled) clearDesktopIndexedDbStartupFault(stalled);
          }
        }
        release();
      });
    } else {
      // Native/extension: single handler, always resolves with `true`.
      void globalJotaiStorageReadyHandler.ready.then(release, release);
    }
    return () => {
      isMounted = false;
    };
  }, []);

  if (!isReady) {
    logGlobalJotaiReady('returning placeholder');
    return <View testID="GlobalJotaiReady-not-ready-placeholder" />;
  }

  logGlobalJotaiReady('rendering children');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return children;
}
