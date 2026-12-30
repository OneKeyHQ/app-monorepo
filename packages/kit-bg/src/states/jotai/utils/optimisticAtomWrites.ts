import { isEqual } from 'lodash';

// Bookkeeping for `JotaiCrossAtom.setOptimistic` / `updateOptimistic` on split
// runtimes (extension UI, native main with the background thread). RPC
// settlement (`pending`) and bg broadcast observation (`unobserved`) are
// tracked separately because broadcasts can arrive before or after RPC reply
// and may coalesce multiple writes.

type IPendingOptimisticWrite = {
  seq: number;
  value: unknown;
  updater?: (prev: unknown) => unknown;
};

type IUnobservedWrite = {
  seq: number;
  keys: ReadonlyArray<string>;
  sentValue: Record<string, unknown>;
};

type IOptimisticAtomState = {
  pending: IPendingOptimisticWrite[];
  unobserved: IUnobservedWrite[];
  authoritativeValue: unknown;
  lastObservedBgValue: unknown;
  uiValue: unknown;
};

// Bound retained snapshots if the bridge stops broadcasting. Normally each
// echo retires its entry before the next tap.
const MAX_UNOBSERVED_WRITES = 8;
const stateByAtom = new Map<string, IOptimisticAtomState>();
let seqCounter = 0;

const identity = (value: unknown) => value;
const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasOwn = (record: Record<string, unknown>, key: string) =>
  Object.prototype.hasOwnProperty.call(record, key);
const matchesKeys = (
  left: Record<string, unknown>,
  right: Record<string, unknown>,
  keys: ReadonlyArray<string>,
) =>
  keys.every(
    (k) => hasOwn(left, k) === hasOwn(right, k) && isEqual(left[k], right[k]),
  );

// A store reset can replace an idle atom while echoes are still outstanding.
// Read lazily so unrelated broadcasts never have to read the backing atom.
function getActiveState(name: string, readCurrent: () => unknown) {
  const state = stateByAtom.get(name);
  if (!state || state.pending.length) return state;
  const currentValue = readCurrent();
  if (
    !(currentValue instanceof Promise) &&
    currentValue !== state.uiValue &&
    currentValue !== state.authoritativeValue
  ) {
    stateByAtom.delete(name);
    return undefined;
  }
  return state;
}

function getExpectedValue(state: IOptimisticAtomState) {
  return state.pending.length
    ? state.pending[state.pending.length - 1].value
    : state.authoritativeValue;
}

function applyBaseAndReplay(
  name: string,
  state: IOptimisticAtomState,
  base: Record<string, unknown>,
): { ignore: true } | { ignore: false; payload: unknown } {
  state.authoritativeValue = base;
  let nextValue: unknown = base;
  for (const write of state.pending) {
    if (write.updater) {
      nextValue = write.updater(nextValue);
      write.value = nextValue;
    }
  }
  if (!state.pending.length && !state.unobserved.length) {
    stateByAtom.delete(name);
  }
  if (isEqual(nextValue, state.uiValue)) return { ignore: true };
  state.uiValue = nextValue;
  return { ignore: false, payload: nextValue };
}

export function beginOptimisticAtomWrite({
  name,
  value,
  updater,
  currentValue,
  keys,
}: {
  name: string;
  value?: unknown;
  updater?: (prev: unknown) => unknown;
  currentValue: unknown;
  keys?: ReadonlyArray<string>;
}) {
  const existing = getActiveState(name, () => currentValue);
  const nextValue = updater
    ? updater(existing ? getExpectedValue(existing) : currentValue)
    : value;
  const state = existing ?? {
    pending: [],
    unobserved: [],
    authoritativeValue: currentValue,
    lastObservedBgValue: currentValue,
    uiValue: currentValue,
  };
  if (!existing) stateByAtom.set(name, state);
  seqCounter += 1;
  state.pending.push({
    seq: seqCounter,
    value: nextValue,
    ...(updater ? { updater } : undefined),
  });
  if (updater && keys?.length && isPlainRecord(nextValue)) {
    state.unobserved.push({
      seq: seqCounter,
      keys: [...keys],
      sentValue: nextValue,
    });
    if (state.unobserved.length > MAX_UNOBSERVED_WRITES) {
      state.unobserved.shift();
    }
  } else {
    state.unobserved.length = 0;
  }
  state.uiValue = nextValue;
  return { seq: seqCounter, value: nextValue };
}

// Returns the value the UI should show once this forward has settled, so the
// caller can restore it when the optimistic value is no longer right.
export function settleOptimisticAtomWrite({
  name,
  seq,
  resolved,
}: {
  name: string;
  seq: number;
  resolved: boolean;
}): { expectedValue: unknown } | undefined {
  const state = stateByAtom.get(name);
  const index = state?.pending.findIndex((write) => write.seq === seq) ?? -1;
  if (!state || index === -1) return undefined;
  const [write] = state.pending.splice(index, 1);
  if (resolved) {
    state.authoritativeValue = write.value;
    // A scoped write sends a full snapshot including earlier taps; an older RPC
    // finishing late must not restore its superseded snapshot.
    if (write.updater) {
      for (const earlier of state.pending.slice(0, index)) {
        earlier.value = write.value;
        earlier.updater = identity;
      }
    } else {
      state.unobserved.length = 0;
    }
  } else {
    const echoIndex = state.unobserved.findIndex((entry) => entry.seq === seq);
    const [dropped] =
      echoIndex !== -1 ? state.unobserved.splice(echoIndex, 1) : [];
    // Fold a rejected write's transition into the newer pending snapshot built on it.
    const next = write.updater ? state.pending[index] : undefined;
    if (write.updater && next?.updater) {
      const prevUpdater = write.updater;
      const nextUpdater = next.updater;
      next.updater = (prev) => nextUpdater(prevUpdater(prev));
      const successor = dropped
        ? state.unobserved.find((entry) => entry.seq === next.seq)
        : undefined;
      if (dropped && successor) {
        successor.keys = [...new Set([...successor.keys, ...dropped.keys])];
      }
    }
  }
  const expectedValue = getExpectedValue(state);
  if (!isEqual(state.uiValue, expectedValue)) state.uiValue = expectedValue;
  if (!state.pending.length && !state.unobserved.length) {
    stateByAtom.delete(name);
  }
  return { expectedValue };
}

// Whole-value writes drop non-matching echoes while in flight. Scoped writes
// track unobserved echoes separately from RPC settlement, shield superseded
// echoes (including sibling-merged ones), and replay pending updaters over
// bg broadcasts so sibling and derived fields stay consistent.
export function resolveBgEchoForOptimisticWrite(
  name: string,
  payload: unknown,
  readCurrent: () => unknown,
): { ignore: true } | { ignore: false; payload: unknown } {
  const state = getActiveState(name, readCurrent);
  if (!state) return { ignore: false, payload };
  const prevExpected = getExpectedValue(state);
  if (
    state.pending.some((write) => !write.updater) ||
    !isPlainRecord(payload) ||
    !isPlainRecord(state.authoritativeValue)
  ) {
    if (!state.pending.length) stateByAtom.delete(name);
    else if (!isEqual(payload, prevExpected)) return { ignore: true };
    state.uiValue = payload;
    return { ignore: false, payload };
  }

  const prevBg = isPlainRecord(state.lastObservedBgValue)
    ? state.lastObservedBgValue
    : state.authoritativeValue;
  state.lastObservedBgValue = payload;

  // Match earliest unobserved exact echo so A-B-A does not prematurely clear a
  // newer identical write while coalesced echoes still retire earlier ones.
  const exactIndex = state.unobserved.findIndex((entry) =>
    isEqual(entry.sentValue, payload),
  );
  if (exactIndex !== -1) {
    const { seq } = state.unobserved[exactIndex];
    state.unobserved.splice(0, exactIndex + 1);
    // A later completed write supersedes this echo, unless the same snapshot
    // could also be the last broadcast of a coalesced batch (A → B → A).
    for (let i = state.unobserved.length - 1; i >= 0; i -= 1) {
      const entry = state.unobserved[i];
      if (isEqual(entry.sentValue, payload)) break;
      if (!state.pending.some((w) => w.seq === entry.seq)) {
        return { ignore: true };
      }
    }
    for (const write of state.pending) {
      if (write.seq <= seq) write.updater = identity;
    }
    return applyBaseAndReplay(name, state, payload);
  }

  // The background can coalesce writes with a change to another field.
  // Match the earliest remaining scope and replay only newer local edits.
  const matchIndex = state.unobserved.findIndex(({ keys, sentValue }) =>
    matchesKeys(payload, sentValue, keys),
  );
  // A new value not present in the last bg broadcast or any sent snapshot
  // supersedes that scope.
  for (const { seq, keys } of state.unobserved) {
    if (seq === state.unobserved[matchIndex]?.seq) break;
    if (
      !matchesKeys(prevBg, payload, keys) &&
      !state.unobserved.some((entry) =>
        matchesKeys(payload, entry.sentValue, keys),
      )
    ) {
      const pending = state.pending.find((write) => write.seq === seq);
      if (pending) pending.updater = identity;
    }
  }

  let base = payload;
  if (matchIndex >= 0) {
    const { seq, keys, sentValue } = state.unobserved[matchIndex];
    state.unobserved.splice(0, matchIndex + 1);
    for (const write of state.pending) {
      if (write.seq <= seq) write.updater = identity;
    }
    // Pending edits will be replayed below. A newer accepted edit to these
    // keys must survive even if its broadcast is still in transit.
    let lastForKeys: IUnobservedWrite | undefined;
    for (let i = state.unobserved.length - 1; i >= 0; i -= 1) {
      if (state.unobserved[i].keys.some((k) => keys.includes(k))) {
        lastForKeys = state.unobserved[i];
        break;
      }
    }
    if (
      lastForKeys &&
      !state.pending.some((w) => w.seq === lastForKeys.seq) &&
      !matchesKeys(lastForKeys.sentValue, sentValue, keys)
    ) {
      base = { ...payload };
      for (const key of keys) {
        if (hasOwn(lastForKeys.sentValue, key)) {
          base[key] = lastForKeys.sentValue[key];
        } else {
          delete base[key];
        }
      }
    }
  }
  return applyBaseAndReplay(name, state, base);
}
