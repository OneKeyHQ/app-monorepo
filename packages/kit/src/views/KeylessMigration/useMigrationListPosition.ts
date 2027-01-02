import { useCallback, useRef } from 'react';

import type { IListViewRef } from '@onekeyhq/components';

export const MIGRATION_ROW_HEIGHT = 60;

// Scroll after layout. A nonzero initialScrollIndex can leave preceding rows
// blank when the entire list fits in the viewport on web.
export function useMigrationListPosition<T extends { id: string }>(
  items: T[],
  selectedId: string | null | undefined,
) {
  const ref = useRef<IListViewRef<T>>(null);
  const onContentSizeChange = useCallback(() => {
    if (!selectedId) return;
    const index = items.findIndex((item) => item.id === selectedId);
    if (index > 0) {
      ref.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
    }
  }, [items, selectedId]);

  return { ref, onContentSizeChange, estimatedItemSize: MIGRATION_ROW_HEIGHT };
}
