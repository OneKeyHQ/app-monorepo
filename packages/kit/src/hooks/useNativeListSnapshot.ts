import { useLayoutEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';

import { planNativeListPatches } from '@onekeyfe/react-native-native-list';

import type {
  NativeListRef,
  NativeListSnapshot,
} from '@onekeyfe/react-native-native-list';

export function useNativeListSnapshot({
  snapshot,
  listRef,
  ownerKey,
  planPatches = planNativeListPatches,
}: {
  snapshot: NativeListSnapshot;
  listRef: RefObject<NativeListRef | null>;
  ownerKey?: string;
  planPatches?: typeof planNativeListPatches;
}) {
  const applied = useRef<
    | {
        ownerKey?: string;
        base: NativeListSnapshot;
        latest: NativeListSnapshot;
      }
    | undefined
  >(undefined);
  const prior = applied.current;
  const previous = prior?.ownerKey === ownerKey ? prior : undefined;
  const patches = useMemo(
    () => previous && planPatches(previous.latest, snapshot),
    [planPatches, previous, snapshot],
  );
  const base = patches === undefined ? snapshot : (previous?.base ?? snapshot);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) {
      applied.current = undefined;
      return;
    }
    if (patches?.length) {
      list.applyPatches(patches);
    }
    applied.current = { ownerKey, base, latest: snapshot };
  }, [base, listRef, ownerKey, patches, snapshot]);

  return base;
}
