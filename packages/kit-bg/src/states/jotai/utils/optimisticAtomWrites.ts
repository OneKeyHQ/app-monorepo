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
  keys?: ReadonlyArray<string>;
};

type IUnobservedWrite = {
  seq: number;
  keys: ReadonlyArray<string>;
  sentValue: Record<string, unknown>;
  maybeCoalescedWith?: Record<string, unknown>;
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
const matchesKey = (
  left: Record<string, unknown>,
  right: Record<string, unknown>,
  key: string,
) => hasOwn(left, key) === hasOwn(right, key) && isEqual(left[key], right[key]);
const matchesKeys = (
  left: Record<string, unknown>,
  right: Record<string, unknown>,
  keys: ReadonlyArray<string>,
) => keys.every((key) => matchesKey(left, right, key));
const isPending = (state: IOptimisticAtomState, seq: number) =>
  state.pending.some((write) => write.seq === seq);
const isStaleAfterCoalesce = (
  entry: IUnobservedWrite,
  payload: Record<string, unknown>,
) => {
  const baseline = entry.maybeCoalescedWith;
  return Boolean(
    baseline &&
    Object.keys({ ...baseline, ...entry.sentValue }).some(
      (key) =>
        !entry.keys.includes(key) &&
        !matchesKey(baseline, entry.sentValue, key) &&
        matchesKey(payload, baseline, key),
    ),
  );
};

function copyKeys(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  keys: ReadonlyArray<string>,
) {
  const next = { ...target };
  for (const key of keys) {
    if (hasOwn(source, key)) next[key] = source[key];
    else delete next[key];
  }
  return next;
}

function applyAcceptedWrites(
  state: IOptimisticAtomState,
  payload: Record<string, unknown>,
) {
  let base = payload;
  for (const entry of state.unobserved) {
    if (!isPending(state, entry.seq)) {
      base = copyKeys(base, entry.sentValue, entry.keys);
    }
  }
  return base;
}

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
  bgPayload?: Record<string, unknown>,
): { ignore: true } | { ignore: false; payload: unknown } {
  state.authoritativeValue = base;
  let nextValue: unknown = base;
  for (const write of state.pending) {
    if (write.updater) {
      const entry =
        write.updater !== identity
          ? state.unobserved.find((e) => e.seq === write.seq)
          : undefined;
      if (!bgPayload && entry) {
        // Later unobserved pending writes already carry full snapshots sent
        // after this earlier exact echo; preserve them while authoritativeValue
        // still tracks the rollback base.
        nextValue = entry.sentValue;
      } else {
        nextValue = write.updater(nextValue);
        // Preserve bg keys when a pending write's sent keys already match
        // bgPayload (e.g. a coalesced Recipient off -> on round-trip).
        if (
          bgPayload &&
          entry &&
          write.keys &&
          isPlainRecord(nextValue) &&
          !matchesKeys(nextValue, bgPayload, write.keys) &&
          matchesKeys(bgPayload, entry.sentValue, write.keys)
        ) {
          nextValue = copyKeys(nextValue, bgPayload, write.keys);
        }
      }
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
  const scopeKeys =
    updater && keys?.length && isPlainRecord(nextValue) ? [...keys] : undefined;
  state.pending.push({
    seq: seqCounter,
    value: nextValue,
    ...(updater ? { updater } : undefined),
    ...(scopeKeys ? { keys: scopeKeys } : undefined),
  });
  if (scopeKeys && isPlainRecord(nextValue)) {
    state.unobserved.push({
      seq: seqCounter,
      keys: scopeKeys,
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
      state.pending.splice(0, index);
    } else {
      state.unobserved.length = 0;
    }
  } else {
    const echoIndex = state.unobserved.findIndex((entry) => entry.seq === seq);
    const [dropped] =
      echoIndex !== -1 ? state.unobserved.splice(echoIndex, 1) : [];
    // Fold a rejected write's transition into the newer pending snapshot built on it.
    const next = write.updater ? state.pending[index] : undefined;
    if (write.updater && write.updater !== identity && next?.updater) {
      const prevUpdater = write.updater;
      const nextUpdater = next.updater;
      next.updater = (prev) => nextUpdater(prevUpdater(prev));
      const mergedKeys =
        write.keys?.length && next.keys?.length
          ? [...new Set([...next.keys, ...write.keys])]
          : undefined;
      if (mergedKeys) next.keys = mergedKeys;
      const successor = dropped
        ? state.unobserved.find((entry) => entry.seq === next.seq)
        : undefined;
      if (dropped && successor) {
        successor.keys = mergedKeys ?? [
          ...new Set([...successor.keys, ...dropped.keys]),
        ];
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
    const exact = state.unobserved[exactIndex];
    const { seq, keys } = exact;
    state.unobserved.splice(0, exactIndex + 1);
    for (const entry of state.unobserved) {
      entry.maybeCoalescedWith = undefined;
    }
    for (const write of state.pending) {
      if (write.seq <= seq) write.updater = identity;
    }
    // A new save plus an account reset can match an older coalesced echo.
    // Replay only the keys owned by the later edits so the reset survives.
    if (
      exact.maybeCoalescedWith &&
      !matchesKeys(prevBg, payload, keys) &&
      state.unobserved.some(
        (later) =>
          keys.every((key) => later.keys.includes(key)) &&
          matchesKeys(payload, later.sentValue, keys) &&
          isStaleAfterCoalesce(exact, later.sentValue),
      )
    ) {
      return applyBaseAndReplay(
        name,
        state,
        applyAcceptedWrites(state, payload),
        payload,
      );
    }
    // A later accepted write already replaced the full atom on bg; rebase on
    // its sent snapshot rather than ignoring this echo and keeping a stale
    // replayed cache.
    let base = payload;
    for (let i = state.unobserved.length - 1; i >= 0; i -= 1) {
      const entry = state.unobserved[i];
      if (!isPending(state, entry.seq)) {
        base = entry.sentValue;
        break;
      }
    }
    return applyBaseAndReplay(name, state, base);
  }

  // The background can coalesce writes with changes to other fields. Advance
  // `witnessSeq` when a key change proves bg moved past earlier live writes,
  // confirm externally-superseded scopes inside any causally consistent prefix,
  // and mark remaining consistent writes against `payload` so delayed echoes
  // still match while post-`payload` external edits retire them.
  const original = state.unobserved;
  const liveEntries = original.filter(
    (entry) => !isStaleAfterCoalesce(entry, payload),
  );
  let witnessSeq = -1;
  const matchedKeys = new Set<string>();
  for (const entry of liveEntries) {
    if (
      !entry.keys.every((key) => matchedKeys.has(key)) &&
      matchesKeys(payload, entry.sentValue, entry.keys) &&
      !matchesKeys(prevBg, payload, entry.keys)
    ) {
      for (const key of entry.keys) matchedKeys.add(key);
      witnessSeq = entry.seq;
    }
  }
  // An account reset can agree with one field of a pending recipient edit.
  // Only a field that changed away from the sent value proves a conflict.
  const superseded = new Set(
    original.filter(
      ({ keys, sentValue }) =>
        keys.some(
          (key) =>
            !matchesKey(prevBg, payload, key) &&
            !matchesKey(sentValue, payload, key),
        ) &&
        !liveEntries.some((entry) =>
          matchesKeys(payload, entry.sentValue, keys),
        ),
    ),
  );

  let consistentSeq = witnessSeq;
  let prefixSnapshot: Record<string, unknown> = {};
  const prefixKeys = new Set<string>();
  for (const entry of original) {
    if (entry.seq > witnessSeq) {
      if (superseded.has(entry)) {
        for (const key of entry.keys) prefixKeys.delete(key);
      } else {
        prefixSnapshot = copyKeys(prefixSnapshot, entry.sentValue, entry.keys);
        for (const key of entry.keys) prefixKeys.add(key);
      }
      if (
        !prefixKeys.size ||
        matchesKeys(payload, prefixSnapshot, [...prefixKeys])
      ) {
        consistentSeq = entry.seq;
      }
    }
  }
  const supersededSeqByKey = new Map<string, number>();
  // While a later snapshot is outstanding, a reset only supersedes the
  // fields it changed. The later snapshot still carries the other edits.
  const latest = original[original.length - 1];
  for (const entry of original) {
    if (entry.seq <= consistentSeq && superseded.has(entry)) {
      for (const key of entry.keys) {
        if (entry === latest || !matchesKey(prevBg, payload, key)) {
          supersededSeqByKey.set(key, entry.seq);
        }
      }
    }
  }
  const isKeyConfirmed = (seq: number, key: string) =>
    seq <= witnessSeq || (supersededSeqByKey.get(key) ?? -1) >= seq;

  state.unobserved = original.filter((entry) => {
    entry.keys = entry.keys.filter((key) => !isKeyConfirmed(entry.seq, key));
    return entry.keys.length > 0;
  });
  for (const entry of state.unobserved) {
    if (entry.seq <= consistentSeq) entry.maybeCoalescedWith = payload;
    else if (witnessSeq !== -1) entry.maybeCoalescedWith = undefined;
  }
  for (const write of state.pending) {
    if (
      write.keys &&
      (write.keys.every((key) => isKeyConfirmed(write.seq, key)) ||
        (!original.length && !matchesKeys(prevBg, payload, write.keys)))
    ) {
      write.updater = identity;
    }
  }
  return applyBaseAndReplay(
    name,
    state,
    applyAcceptedWrites(state, payload),
    payload,
  );
}
