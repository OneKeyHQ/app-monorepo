import { isEqual, isNil } from 'lodash';

import { jotaiDefaultStore } from './jotaiDefaultStore';
import {
  beginOptimisticAtomWrite,
  settleOptimisticAtomWrite,
} from './optimisticAtomWrites';
import { shouldProxyAtomUpdateFromUiToBg } from './wrapAtomPro';

import type {
  IJotaiAtomPro,
  IJotaiAtomSetWithoutProxy,
  IJotaiWritableAtomPro,
} from '../types';
import type {
  ExtractAtomArgs,
  ExtractAtomResult,
  ExtractAtomValue,
} from 'jotai/vanilla';

type IOptimisticWritableAtom<AtomValue> = IJotaiWritableAtomPro<
  AtomValue,
  [
    update:
      | AtomValue
      | ((prev: AtomValue) => AtomValue)
      | IJotaiAtomSetWithoutProxy,
  ],
  unknown
>;

export class JotaiCrossAtom<T extends () => any> {
  constructor(name: string, atomBuilder: T) {
    this.name = name;
    this.atom = atomBuilder;
  }

  name: string;

  atom: T;

  ready = async () => {
    const a = this.atom() as IJotaiAtomPro<ExtractAtomValue<ReturnType<T>>>;
    await a.storageReady;
    if (isNil(a.storageReady)) {
      console.error('atom does not have storageReady checking: ', this.name);
    }
    return a;
  };

  get = async () => {
    const a = await this.ready();
    return jotaiDefaultStore.get(a);
  };

  set = async <
    AtomValue extends ExtractAtomValue<ReturnType<T>>,
    Args extends ExtractAtomArgs<ReturnType<T>>,
    Result extends ExtractAtomResult<ReturnType<T>>,
  >(
    ...args: Args
  ) => {
    const a = (await this.ready()) as IJotaiWritableAtomPro<
      AtomValue,
      Args,
      Result
    >;
    return jotaiDefaultStore.set(a, ...args);
  };

  // Apply `value` on this UI runtime first, then forward it to bg. A plain
  // `set` on a split runtime only proxies the write and the UI repaints when
  // the bg echo comes back, so any bg backlog (all-networks refresh on
  // Android) shows up as input lag. Only for user-initiated writes whose next
  // value the UI already knows. While the forward is in flight, bg echoes of
  // older writes are dropped (see `optimisticAtomWrites`); if bg rejects the
  // write, the UI goes back to the last value bg accepted and the error is
  // rethrown.
  setOptimistic = async <AtomValue extends ExtractAtomValue<ReturnType<T>>>(
    value: AtomValue,
  ) => this.applyOptimisticWrite({ value });

  // Field-scoped variant of `setOptimistic`: computes the next object from the
  // latest optimistic state so same-tick updates compose, and protects only
  // `keys` while in flight so bg broadcasts for untouched fields still apply.
  updateOptimistic = async <
    AtomValue extends ExtractAtomValue<ReturnType<T>> = ExtractAtomValue<
      ReturnType<T>
    >,
  >(
    updater: (prev: AtomValue) => AtomValue,
    options: {
      keys: ReadonlyArray<Extract<keyof AtomValue, string>>;
    },
  ) => this.applyOptimisticWrite({ updater, keys: options.keys });

  private applyOptimisticWrite = async <
    AtomValue extends ExtractAtomValue<ReturnType<T>>,
  >({
    value,
    updater,
    keys,
  }: {
    value?: AtomValue;
    updater?: (prev: AtomValue) => AtomValue;
    keys?: ReadonlyArray<string>;
  }) => {
    const a = (await this.ready()) as IOptimisticWritableAtom<AtomValue>;
    if (!shouldProxyAtomUpdateFromUiToBg()) {
      return jotaiDefaultStore.set(a, updater ?? (value as AtomValue));
    }
    let currentValue: unknown = jotaiDefaultStore.get(a);
    if (currentValue instanceof Promise) {
      const settled: unknown = await currentValue;
      const latest: unknown = jotaiDefaultStore.get(a);
      currentValue = latest instanceof Promise ? settled : latest;
    }
    const { seq, value: nextValue } = beginOptimisticAtomWrite({
      name: this.name,
      value,
      updater: updater as ((prev: unknown) => unknown) | undefined,
      currentValue,
      keys,
    });
    await this.setWithoutProxy(a, nextValue);
    try {
      const result = await jotaiDefaultStore.set(a, nextValue as AtomValue);
      await this.reconcileOptimisticWrite(a, seq, true);
      return result;
    } catch (error) {
      await this.reconcileOptimisticWrite(a, seq, false);
      throw error;
    }
  };

  sub = (callback: () => void): (() => void) => {
    const a = this.atom();
    return jotaiDefaultStore.sub(a, callback);
  };

  private setWithoutProxy = <AtomValue>(
    a: IOptimisticWritableAtom<AtomValue>,
    value: unknown,
  ) => {
    const localUpdate: IJotaiAtomSetWithoutProxy = {
      $$isForceSetAtomWithoutProxy: true,
      name: this.name,
      payload: value,
    };
    return jotaiDefaultStore.set(a, localUpdate);
  };

  // After a forward settles, the UI should show the newest write still in
  // flight, or the last value bg accepted when nothing is pending. That is
  // already the case unless a write was rejected, so this is a no-op on the
  // happy path.
  private reconcileOptimisticWrite = async <AtomValue>(
    a: IOptimisticWritableAtom<AtomValue>,
    seq: number,
    resolved: boolean,
  ) => {
    const settled = settleOptimisticAtomWrite({
      name: this.name,
      seq,
      resolved,
    });
    if (!settled) {
      return;
    }
    const rawCurrent: unknown = jotaiDefaultStore.get(a);
    const current =
      rawCurrent instanceof Promise ? await rawCurrent : rawCurrent;
    if (isEqual(current, settled.expectedValue)) {
      return;
    }
    await this.setWithoutProxy(a, settled.expectedValue);
  };
}
