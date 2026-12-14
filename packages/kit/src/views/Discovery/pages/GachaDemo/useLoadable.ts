import { useCallback, useEffect, useRef, useState } from 'react';

export function useLoadable<T>(
  load: (signal: AbortSignal) => Promise<T>,
  onSuccess?: (value: T) => void,
) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void load(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        onSuccessRef.current?.(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [load, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { data, failed, retry };
}
