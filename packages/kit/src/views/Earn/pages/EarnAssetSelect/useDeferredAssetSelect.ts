import { useCallback, useEffect, useRef, useState } from 'react';

import { useNavigation } from '@react-navigation/native';

// Opening a nested modal blurs the form. Its account and market reads only
// publish while focused, so wait here and open using the latest catalog.
export function useDeferredAssetSelect<T extends string>({
  scope,
  ready,
  open,
}: {
  scope: string;
  ready: (side: T) => boolean;
  open: (side: T) => void;
}) {
  const navigation = useNavigation();
  const [pending, setPending] = useState<{ scope: string; side: T }>();
  const current = useRef(pending);
  const clear = useCallback(() => {
    current.current = undefined;
    setPending(undefined);
  }, []);
  useEffect(() => navigation.addListener('blur', clear), [clear, navigation]);
  useEffect(() => {
    if (!pending || current.current !== pending) return;
    if (pending.scope !== scope || !navigation.isFocused()) {
      clear();
    } else if (ready(pending.side)) {
      clear();
      open(pending.side);
    }
  }, [clear, navigation, open, pending, ready, scope]);
  const request = useCallback(
    (side: T) => {
      if (!navigation.isFocused()) return;
      if (ready(side)) {
        clear();
        open(side);
      } else {
        const next = { scope, side };
        current.current = next;
        setPending(next);
      }
    },
    [clear, navigation, open, ready, scope],
  );
  return {
    pending: pending?.scope === scope ? pending.side : undefined,
    request,
  };
}
