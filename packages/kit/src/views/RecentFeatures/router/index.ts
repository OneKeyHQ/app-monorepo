import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import type { IModalRecentFeaturesParamList } from '@onekeyhq/shared/src/routes';
import { EModalRecentFeaturesRoutes } from '@onekeyhq/shared/src/routes';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

const RecentFeatures = LazyLoadPage(() => import('../pages/RecentFeatures'));

export const RecentFeaturesStack: IModalFlowNavigatorConfig<
  EModalRecentFeaturesRoutes,
  IModalRecentFeaturesParamList
>[] = [
  {
    name: EModalRecentFeaturesRoutes.RecentFeatures,
    component: RecentFeatures,
  },
];
