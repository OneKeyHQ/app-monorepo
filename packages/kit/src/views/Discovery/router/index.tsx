import type { IModalFlowNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IDiscoveryModalParamList } from '@onekeyhq/shared/src/routes';
import { EDiscoveryModalRoutes } from '@onekeyhq/shared/src/routes';

const SearchModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Discovery/pages/SearchModal'),
);

const MobileTabListModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Discovery/pages/MobileTabListModal'),
);

const BookmarkListModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Discovery/pages/BookmarkListModal'),
);

const HistoryListModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Discovery/pages/HistoryListModal'),
);

export const ModalDiscoveryStack: IModalFlowNavigatorConfig<
  EDiscoveryModalRoutes,
  IDiscoveryModalParamList
>[] = [
  ...(platformEnv.isNative && platformEnv.isDev
    ? [
        {
          name: EDiscoveryModalRoutes.GachaDemo,
          component: LazyLoadPage(() => import('../pages/GachaDemo')),
        },
        {
          name: EDiscoveryModalRoutes.GachaAllPacks,
          component: LazyLoadPage(() => import('../pages/GachaDemo/AllPacks')),
        },
        {
          name: EDiscoveryModalRoutes.GachaCollection,
          component: LazyLoadPage(
            () => import('../pages/GachaDemo/Collection'),
          ),
        },
        {
          name: EDiscoveryModalRoutes.GachaPack,
          component: LazyLoadPage(
            () => import('../pages/GachaDemo/PackDetails'),
          ),
        },
      ]
    : []),
  {
    name: EDiscoveryModalRoutes.MobileTabList,
    component: MobileTabListModal,
  },
  {
    name: EDiscoveryModalRoutes.SearchModal,
    component: SearchModal,
  },

  {
    name: EDiscoveryModalRoutes.BookmarkListModal,
    component: BookmarkListModal,
  },

  {
    name: EDiscoveryModalRoutes.HistoryListModal,
    component: HistoryListModal,
  },
];
