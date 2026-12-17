import { useCallback, useEffect, useRef } from 'react';

/**
 * Returns `waitForValue`, a promise of `value` once it is defined: for a page
 * opened before its data has loaded. It settles with undefined if the caller
 * unmounts first.
 */
export function useWaitForValue<T>(value: T | undefined) {
  const valueRef = useRef(value);
  valueRef.current = value;
  const pendingRef = useRef<((next: T | undefined) => void)[]>([]);
  useEffect(() => {
    if (value !== undefined) {
      pendingRef.current.splice(0).forEach((resolve) => resolve(value));
    }
  }, [value]);
  useEffect(() => {
    const pending = pendingRef.current;
    return () => {
      pending.splice(0).forEach((resolve) => resolve(undefined));
    };
  }, []);
  return useCallback(
    () =>
      valueRef.current === undefined
        ? new Promise<T | undefined>((resolve) => {
            pendingRef.current.push(resolve);
          })
        : Promise.resolve(valueRef.current),
    [],
  );
}
