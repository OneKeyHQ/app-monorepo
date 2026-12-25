import type { ITabSubNavigatorConfig } from '@onekeyhq/components';
import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';
import {
  ETabFindMyTestRoutes,
  type ITabFindMyTestParamList,
} from '@onekeyhq/shared/src/routes';

const FindMyTest = LazyLoadPage(
  () => import('../../../views/Setting/pages/Pro2BleFirmwareSwitch'),
);

export const findMyTestRouters: ITabSubNavigatorConfig<
  ETabFindMyTestRoutes,
  ITabFindMyTestParamList
>[] = [
  {
    name: ETabFindMyTestRoutes.TabFindMyTest,
    component: FindMyTest,
    // The page draws its own title under the safe area, like other tabs.
    headerShown: false,
  },
];
