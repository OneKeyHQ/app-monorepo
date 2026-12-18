import type { IGlobalStatesSyncBroadcastParams } from '@onekeyhq/shared/src/background/backgroundUtils';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EAtomNames } from './atomNames';
import { globalJotaiStorageReadyHandler } from './jotaiStorage';
import { globalAtomRegistry } from './utils';
import { jotaiDefaultStore } from './utils/jotaiDefaultStore';

import type { IJotaiAtomSetWithoutProxy, IJotaiWritableAtomPro } from './types';

async function syncJotaiContextStoreMemoMap(payload: unknown) {
  const { syncJotaiContextTrackerMap } =
    await import('./atoms/jotaiContextStoreMap');
  syncJotaiContextTrackerMap(
    payload as import('./atoms/jotaiContextStoreMap').IJotaiContextStoreMap,
  );
}

function isCrossAtomLike(
  value: unknown,
): value is { atom: () => unknown; name?: string } {
  return !!(
    value &&
    typeof value === 'object' &&
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    typeof (value as any).atom === 'function'
  );
}

export async function jotaiUpdateFromUiByBgBroadcast(
  params: IGlobalStatesSyncBroadcastParams,
) {
  if (
    params.name === EAtomNames.jotaiContextStoreMapAtom &&
    platformEnv.isExtensionUi
  ) {
    await syncJotaiContextStoreMemoMap(params.payload);
  }
  // Try registry first (no barrel import needed)
  const registeredAtom = globalAtomRegistry.get(params.name);
  if (registeredAtom) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    const atomObj = registeredAtom.atom() as IJotaiWritableAtomPro<
      any,
      any,
      any
    >;
    await jotaiDefaultStore.set(atomObj, params);
    return;
  }
  // Fallback: barrel import for atoms not yet in registry
  const allAtoms = await import('./atoms');
  // @ts-ignore
  // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
  const atomInfo = allAtoms[params.name] as unknown;
  if (!isCrossAtomLike(atomInfo)) {
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
  const atomObj = atomInfo.atom() as IJotaiWritableAtomPro<any, any, any>;
  await jotaiDefaultStore.set(atomObj, params);
}

/**
 * Hydrate main-thread jotai store with cached/RPC states.
 *
 * Fast path (MMKV cache): stores snapshot on globalThis and resolves immediately.
 * Each atom picks up its value from the snapshot when it's first created
 * (in crossAtomBuilder via initialValue override).
 *
 * Slow path (RPC fallback): barrel-imports all atoms and sets values directly.
 */
export async function jotaiInitFromUi({
  states,
  useSnapshotInjection,
  lockStateHydrated,
}: {
  states: Partial<Record<EAtomNames, any>>;
  useSnapshotInjection?: boolean;
  lockStateHydrated?: boolean;
}) {
  // Native main owns the mounted mirrors' reference counts. A background RPC
  // snapshot can predate a mount, but still needs to hydrate the render atom below.
  const isNativeRpcHydration =
    platformEnv.isNativeMainThread &&
    platformEnv.enableNativeBackgroundThread &&
    !useSnapshotInjection;
  if (!isNativeRpcHydration && EAtomNames.jotaiContextStoreMapAtom in states) {
    await syncJotaiContextStoreMemoMap(
      states[EAtomNames.jotaiContextStoreMapAtom],
    );
  }
  if (useSnapshotInjection) {
    // Store snapshot on globalThis for atoms to read at creation time.
    // Each atom in crossAtomBuilder checks this and uses the cached value
    // as initialValue instead of the hardcoded default.
    (globalThis as any).__ONEKEY_JOTAI_INIT_STATES__ = states;
    globalJotaiStorageReadyHandler.isLockStateHydrated =
      Boolean(lockStateHydrated);
    globalJotaiStorageReadyHandler.resolveReady(true);
    return;
  }

  // Slow path: barrel import + set each atom (used for RPC fallback / extension UI)
  const allAtoms = await import('./atoms');
  await Promise.all(
    Object.entries(states).map(async ([key, value]) => {
      // @ts-ignore
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      const atomInfo = allAtoms[key] as unknown;
      if (!isCrossAtomLike(atomInfo)) {
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const atomObj = atomInfo.atom() as IJotaiWritableAtomPro<any, any, any>;
      const data: IJotaiAtomSetWithoutProxy = {
        $$isForceSetAtomWithoutProxy: true,
        name: key,
        payload: value,
      };
      await jotaiDefaultStore.set(atomObj, data);
    }),
  );
  globalJotaiStorageReadyHandler.resolveReady(true);
}
