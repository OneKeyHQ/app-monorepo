import { useCallback, useMemo, useState } from 'react';

import { isMigrationSubmitted } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import type {
  IKeylessMigrationAssetItem,
  IKeylessMigrationPlan,
} from '@onekeyhq/shared/types/keylessMigration';

import { isSelectable } from './migrationPreview';

export function usePreviewSelection(plan?: IKeylessMigrationPlan) {
  const [filterRequest, setFilterRequest] = useState({
    key: 0,
    blocked: false,
  });
  const resetFilter = useCallback((blocked = false) => {
    setFilterRequest(({ key }) => ({ key: key + 1, blocked }));
  }, []);
  const [edit, setEdit] = useState<{
    plan: IKeylessMigrationPlan;
    excluded: Set<string>;
    previous?: Set<string>;
  }>();
  const saved = useMemo(
    () => new Set(plan?.excludedItemIds),
    [plan?.excludedItemIds],
  );
  const excluded = edit && edit.plan === plan ? edit.excluded : saved;
  const items = useMemo(() => {
    const history = new Map(
      plan?.previousItems?.map((asset) => [asset.id, asset]),
    );
    return (plan?.chains.flatMap((chain) => chain.items) ?? []).flatMap(
      (asset) => {
        const previousFailure = history.get(asset.id);
        if (previousFailure && isMigrationSubmitted(previousFailure)) return [];
        return [previousFailure ? { ...asset, previousFailure } : asset];
      },
    );
  }, [plan]);
  const unavailable = useMemo(
    () => items.filter((item) => !isSelectable(item)),
    [items],
  );
  const { selected, skipped } = useMemo(() => {
    const included: IKeylessMigrationAssetItem[] = [];
    const removed: IKeylessMigrationAssetItem[] = [];
    for (const item of items) {
      if (isSelectable(item)) {
        (excluded.has(item.id) ? removed : included).push(item);
      }
    }
    return { selected: included, skipped: removed };
  }, [items, excluded]);

  const change = useCallback(
    (assets: IKeylessMigrationAssetItem[], checked: boolean) => {
      if (!plan) return;
      setEdit((current) => {
        const previous = current?.plan === plan ? current.excluded : saved;
        const next = new Set(previous);
        for (const asset of assets) {
          if (isSelectable(asset)) {
            if (checked) next.delete(asset.id);
            else next.add(asset.id);
          }
        }
        return { plan, excluded: next, previous };
      });
    },
    [plan, saved],
  );

  const undo = useCallback(() => {
    if (plan)
      setEdit({
        plan,
        excluded:
          edit?.plan === plan && edit.previous ? edit.previous : new Set(),
      });
  }, [edit, plan]);
  const canUndo = Boolean(edit?.plan === plan && edit?.previous);
  return {
    items,
    selected,
    skipped,
    unavailable,
    excluded,
    change,
    undo,
    canUndo,
    filterRequest,
    resetFilter,
  };
}

export type IPreviewSelection = ReturnType<typeof usePreviewSelection>;
