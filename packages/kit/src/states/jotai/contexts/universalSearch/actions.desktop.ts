import { useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IIUniversalRecentSearchItem } from '@onekeyhq/shared/types/search';

// The desktop search lists no recent searches, so nothing opened from it is
// kept, and what an earlier version kept is cleared.
const actions = {
  addIntoRecentSearchList: (_: IIUniversalRecentSearchItem) => undefined,
  clearAllRecentSearch: async () => {
    const { universalSearch } = backgroundApiProxy.simpleDb;
    const { recentSearch } = await universalSearch.getData();
    if (recentSearch.length) {
      await universalSearch.setRawData({ recentSearch: [] });
    }
  },
};

export function useUniversalSearchActions() {
  return useRef(actions);
}
