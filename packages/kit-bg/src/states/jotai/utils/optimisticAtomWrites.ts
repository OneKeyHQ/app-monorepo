import { isEqual } from 'lodash';

// Bookkeeping for `JotaiCrossAtom.setOptimistic` on split runtimes (extension
// UI, native main with the background thread). The UI applies a value locally
// and forwards it to bg; bg later echoes every accepted write back. Two things
// go wrong without this record: an echo of an older write arrives after the
// user already changed the value again and flips the UI back until the newer
// echo lands, and a rejected forward (Travel Mode, bridge not ready) leaves
// the UI on a value bg never accepted.

type IPendingOptimisticWrite = {
  seq: number;
  value: unknown;
  keys?: ReadonlyArray<string>;
};

type IOptimisticAtomState = {
  // Forwards to bg that have not settled yet, oldest first.
  pending: IPendingOptimisticWrite[];
  // The last value bg is known to hold: the UI value before the first
  // optimistic apply, then the payload of every forward that resolved (and any
  // unprotected fields updated by bg broadcasts during field-scoped writes).
  authoritativeValue: unknown;
};

const stateByAtom = new Map<string, IOptimisticAtomState>();
let seqCounter = 0;

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function copyKeys(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  keys: Iterable<string>,
) {
  const next = { ...target };
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key)) {
      next[key] = source[key];
    } else {
      delete next[key];
    }
  }
  return next;
}

// What the UI should show: the newest write still waiting on bg, otherwise the
// last value bg accepted.
function getExpectedValue(state: IOptimisticAtomState) {
  return state.pending.length
    ? state.pending[state.pending.length - 1].value
    : state.authoritativeValue;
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
  const existing = stateByAtom.get(name);
  const nextValue = updater
    ? updater(existing ? getExpectedValue(existing) : currentValue)
    : value;
  const state = existing ?? { pending: [], authoritativeValue: currentValue };
  if (!existing) {
    stateByAtom.set(name, state);
  }
  seqCounter += 1;
  state.pending.push({
    seq: seqCounter,
    value: nextValue,
    ...(keys?.length ? { keys: [...keys] } : undefined),
  });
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
  if (!state) {
    return undefined;
  }
  const index = state.pending.findIndex((write) => write.seq === seq);
  if (index === -1) {
    return undefined;
  }
  const [write] = state.pending.splice(index, 1);
  if (resolved) {
    state.authoritativeValue = write.value;
    // A scoped write still sends a full snapshot, including earlier taps.
    // An older RPC finishing late must not restore its superseded snapshot.
    if (write.keys) {
      for (const earlier of state.pending.slice(0, index)) {
        earlier.value = write.value;
      }
    }
  }
  const expectedValue = getExpectedValue(state);
  if (!state.pending.length) {
    stateByAtom.delete(name);
  }
  return { expectedValue };
}

// While forwards are in flight, whole-value writes drop bg echoes that do not
// carry the newest local value. Field-scoped writes only protect their owned
// keys, absorbing bg updates to untouched fields without retiring any pending
// write early. Once nothing is pending every echo applies again.
export function resolveBgEchoForOptimisticWrite(
  name: string,
  payload: unknown,
): { ignore: true } | { ignore: false; payload: unknown } {
  const state = stateByAtom.get(name);
  if (!state?.pending.length) {
    return { ignore: false, payload };
  }
  const prevExpected = getExpectedValue(state);
  if (
    state.pending.some((write) => !write.keys) ||
    !isPlainRecord(payload) ||
    !isPlainRecord(state.authoritativeValue)
  ) {
    return isEqual(payload, prevExpected)
      ? { ignore: false, payload }
      : { ignore: true };
  }
  const protectedKeys = new Set(
    state.pending.flatMap((write) => write.keys ?? []),
  );
  // Refresh both the rollback value and the snapshots that may still be
  // accepted. Never mutate the payload already sent across the bridge.
  state.authoritativeValue = copyKeys(
    payload,
    state.authoritativeValue,
    protectedKeys,
  );
  for (const write of state.pending) {
    if (isPlainRecord(write.value)) {
      write.value = copyKeys(payload, write.value, protectedKeys);
    }
  }
  const nextExpected = getExpectedValue(state);
  return isEqual(nextExpected, prevExpected)
    ? { ignore: true }
    : { ignore: false, payload: nextExpected };
}
