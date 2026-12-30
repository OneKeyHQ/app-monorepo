import { useCallback, useId, useSyncExternalStore } from 'react';

import { DEFAULT_MIGRATION_SORT } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';

// Only display preferences follow the plan through the navigation stack.
// Filters, search, collapsed groups and selection belong to each step.
const initial = {
  flat: true,
  threshold: '1',
  sort: DEFAULT_MIGRATION_SORT,
  unquotedSort: DEFAULT_MIGRATION_SORT,
};
type IView = typeof initial;
const views = new Map<string, { view: IView; listeners: Set<() => void> }>();

export function useTransferView(planId?: string) {
  const localId = useId();
  const id = planId ?? localId;
  const subscribe = useCallback(
    (listener: () => void) => {
      const entry = views.get(id) ?? {
        view: initial,
        listeners: new Set<() => void>(),
      };
      views.set(id, entry);
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
        if (!entry.listeners.size) views.delete(id);
      };
    },
    [id],
  );
  const view = useSyncExternalStore(
    subscribe,
    () => views.get(id)?.view ?? initial,
  );
  const update = (patch: Partial<IView>) => {
    const entry = views.get(id);
    if (!entry) return;
    // A fee order can be chosen before estimation. Keep the current asset
    // order in the preview until there are fees to compare.
    const sort = patch.sort ?? entry.view.sort;
    entry.view = {
      ...entry.view,
      ...patch,
      unquotedSort: sort.field === 'fee' ? entry.view.unquotedSort : sort,
    };
    entry.listeners.forEach((listener) => listener());
  };
  return { id, ...view, update };
}
