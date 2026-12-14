import type {
  IPerpsAssetCtx,
  IWsAllDexsAssetCtxs,
} from '../../types/hyperliquid/sdk';

// The allDexsAssetCtxs push carries every market (~580 ctxs, ~130 KB). On
// split-runtime targets each push is serialized bg -> main and parsed on the
// UI thread, while only the fields that changed are new. bg sends those fields
// as a patch against the snapshot main already holds; `seq` lets main detect a
// gap and ask bg for a full snapshot.

export type IPerpsAssetCtxFieldsPatch = Partial<IPerpsAssetCtx>;

// [dexName, [ctxIndex, changedFields][]][]
export type IPerpsAllDexsAssetCtxsPatch = Array<
  [string, Array<[number, IPerpsAssetCtxFieldsPatch]>]
>;

export type IPerpsAllDexsAssetCtxsUpdate =
  | { kind: 'full'; seq: number; snapshot: IWsAllDexsAssetCtxs }
  | {
      kind: 'patch';
      seq: number;
      baseSeq: number;
      patch: IPerpsAllDexsAssetCtxsPatch;
    };

export type IPerpsAllDexsAssetCtxsSyncState = {
  seq: number;
  snapshot: IWsAllDexsAssetCtxs;
};

type IAssetCtxValue = IPerpsAssetCtx[keyof IPerpsAssetCtx];

function isAssetCtxValueEqual(a: IAssetCtxValue, b: IAssetCtxValue) {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => item === b[i]);
  }
  return false;
}

// Returns undefined when a field disappeared, which a patch cannot express.
function diffAssetCtx(
  prev: IPerpsAssetCtx,
  next: IPerpsAssetCtx,
): IPerpsAssetCtxFieldsPatch | null | undefined {
  const nextKeys = Object.keys(next) as Array<keyof IPerpsAssetCtx>;
  // A count check alone misses a field swapped for another one.
  for (const key of Object.keys(prev)) {
    if (!(key in next)) {
      return undefined;
    }
  }
  let changed: Record<string, IAssetCtxValue> | null = null;
  for (const key of nextKeys) {
    if (!(key in prev) || !isAssetCtxValueEqual(prev[key], next[key])) {
      changed ??= {};
      changed[key] = next[key];
    }
  }
  return changed as IPerpsAssetCtxFieldsPatch | null;
}

/**
 * Field-level diff between two pushes. Returns undefined when the dex list or
 * any market list changed shape, so the caller sends a full snapshot instead.
 */
export function buildPerpsAllDexsAssetCtxsPatch(
  prev: IWsAllDexsAssetCtxs,
  next: IWsAllDexsAssetCtxs,
): IPerpsAllDexsAssetCtxsPatch | undefined {
  const prevDexes = prev.ctxs ?? [];
  const nextDexes = next.ctxs ?? [];
  if (prevDexes.length !== nextDexes.length) {
    return undefined;
  }
  const patch: IPerpsAllDexsAssetCtxsPatch = [];
  for (let d = 0; d < nextDexes.length; d += 1) {
    const [dexName, nextList = []] = nextDexes[d];
    const [prevDexName, prevList = []] = prevDexes[d];
    if (dexName !== prevDexName || nextList.length !== prevList.length) {
      return undefined;
    }
    const entries: Array<[number, IPerpsAssetCtxFieldsPatch]> = [];
    for (let i = 0; i < nextList.length; i += 1) {
      if (nextList[i] !== prevList[i]) {
        const fields = diffAssetCtx(prevList[i], nextList[i]);
        if (fields === undefined) {
          return undefined;
        }
        if (fields) {
          entries.push([i, fields]);
        }
      }
    }
    if (entries.length) {
      patch.push([dexName, entries]);
    }
  }
  return patch;
}

/**
 * Applies a patch without mutating `base`. Unchanged dex lists and ctx objects
 * keep their identity, so memoized readers skip them.
 */
export function applyPerpsAllDexsAssetCtxsPatch(
  base: IWsAllDexsAssetCtxs,
  patch: IPerpsAllDexsAssetCtxsPatch,
): IWsAllDexsAssetCtxs | undefined {
  if (!patch.length) {
    return base;
  }
  const ctxs = [...(base.ctxs ?? [])];
  for (const [dexName, entries] of patch) {
    const dexIndex = ctxs.findIndex(([name]) => name === dexName);
    if (dexIndex < 0) {
      return undefined;
    }
    const list = [...(ctxs[dexIndex][1] ?? [])];
    for (const [ctxIndex, fields] of entries) {
      const ctx = list[ctxIndex];
      if (!ctx) {
        return undefined;
      }
      list[ctxIndex] = { ...ctx, ...fields };
    }
    ctxs[dexIndex] = [dexName, list];
  }
  return { ...base, ctxs };
}

/**
 * Main-side reducer. A full snapshot is merged into the current one so
 * unchanged ctxs keep their identity. Returns undefined when a patch does not
 * follow the snapshot main holds; the caller must then ask bg for a full one.
 */
export function reducePerpsAllDexsAssetCtxsUpdate(
  state: IPerpsAllDexsAssetCtxsSyncState | null,
  update: IPerpsAllDexsAssetCtxsUpdate,
): IPerpsAllDexsAssetCtxsSyncState | undefined {
  if (update.kind === 'full') {
    const sharedPatch = state
      ? buildPerpsAllDexsAssetCtxsPatch(state.snapshot, update.snapshot)
      : undefined;
    const snapshot =
      state && sharedPatch
        ? applyPerpsAllDexsAssetCtxsPatch(state.snapshot, sharedPatch)
        : undefined;
    return { seq: update.seq, snapshot: snapshot ?? update.snapshot };
  }
  if (!state || state.seq !== update.baseSeq) {
    return undefined;
  }
  const snapshot = applyPerpsAllDexsAssetCtxsPatch(
    state.snapshot,
    update.patch,
  );
  return snapshot ? { seq: update.seq, snapshot } : undefined;
}

/**
 * Reads the fields a push carries for one market. A patch only carries the
 * fields that changed, so a missing field means "unchanged".
 */
export function getPerpsAssetCtxFieldsFromAllDexsUpdate(
  update: IPerpsAllDexsAssetCtxsUpdate,
  dexName: string,
  ctxIndex: number,
): IPerpsAssetCtxFieldsPatch | undefined {
  // The main dex is reported as '' or 'perps' depending on the source.
  const isDex = (name: string) =>
    name === dexName || (!dexName && name === 'perps');
  if (update.kind === 'full') {
    return update.snapshot.ctxs?.find(([name]) => isDex(name))?.[1]?.[ctxIndex];
  }
  return update.patch
    .find(([name]) => isDex(name))?.[1]
    .find(([index]) => index === ctxIndex)?.[1];
}
