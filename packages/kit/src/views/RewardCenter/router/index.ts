import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import { primePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalRewardCenterParamList } from '@onekeyhq/shared/src/routes';
import { EModalRewardCenterRoutes } from '@onekeyhq/shared/src/routes';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

import { subsidyGuestModalSize, subsidyModalSize } from './subsidyModalSize';

const SubsidyCenterModal = LazyLoadPage(
  () => import('../pages/SubsidyCenter/SubsidyCenter'),
);

const SubsidyHistoryModal = LazyLoadPage(
  () => import('../pages/SubsidyCenter/SubsidyHistory'),
);

export const RewardCenterStack: IModalFlowNavigatorConfig<
  EModalRewardCenterRoutes,
  IModalRewardCenterParamList
>[] = [
  {
    name: EModalRewardCenterRoutes.RewardCenter,
    component: SubsidyCenterModal,
    rewrite: '/reward-center',
    exact: true,
    // Size the lazy page on entry. Once mounted, Page.Header keeps the size
    // in sync with the visible layout while the login dialog closes.
    options: () => {
      if (platformEnv.isNative) return subsidyModalSize;
      const user = jotaiDefaultStore.get(primePersistAtom.atom());
      return user.isLoggedIn && user.isLoggedInOnServer
        ? subsidyModalSize
        : subsidyGuestModalSize;
    },
  },
  {
    name: EModalRewardCenterRoutes.SubsidyHistory,
    component: SubsidyHistoryModal,
    ...subsidyModalSize,
  },
];
