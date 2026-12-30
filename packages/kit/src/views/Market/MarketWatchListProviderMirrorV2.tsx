import { type PropsWithChildren, memo } from 'react';

import type { IJotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/createJotaiContext';
import { jotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import { JotaiContextStoreMirrorTracker } from '@onekeyhq/kit/src/states/jotai/utils/JotaiContextStoreMirrorTracker';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { ProviderJotaiContextMarketV2 } from '../../states/jotai/contexts/marketV2';

import { useMarketWatchListV2ContextStoreInitData } from './MarketWatchListProviderV2';

export const MarketWatchListProviderMirrorV2 = memo(
  (
    props: PropsWithChildren & {
      storeName: EJotaiContextStoreNames;
      detailStore?: IJotaiContextStore;
    },
  ) => {
    const { children, storeName, detailStore } = props;

    const data = useMarketWatchListV2ContextStoreInitData(storeName);
    const store = jotaiContextStore.getOrCreateStore(data);

    return (
      <>
        <JotaiContextStoreMirrorTracker {...data} />
        <ProviderJotaiContextMarketV2 store={store} detailStore={detailStore}>
          {children}
        </ProviderJotaiContextMarketV2>
      </>
    );
  },
);
MarketWatchListProviderMirrorV2.displayName = 'MarketWatchListProviderMirrorV2';
