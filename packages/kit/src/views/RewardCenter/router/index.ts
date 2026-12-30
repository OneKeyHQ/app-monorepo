import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import { primePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalRewardCenterParamList } from '@onekeyhq/shared/src/routes';
import { EModalRewardCenterRoutes } from '@onekeyhq/shared/src/routes';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

const SubsidyCenterModal = LazyLoadPage(
  () => import('../pages/SubsidyCenter/SubsidyCenter'),
);

const SubsidyBenefitDetails = LazyLoadPage(
  () => import('../pages/SubsidyCenter/SubsidyBenefitDetails'),
);

const SubsidyHistoryModal = LazyLoadPage(
  () => import('../pages/SubsidyCenter/SubsidyHistory'),
);

const subsidyModalSize = {
  modalContentMaxWidth: 800,
  modalContentMaxHeight: 520,
};

const subsidyGuestModalSize = {
  modalContentMaxWidth: 440,
  modalContentMaxHeight: 440,
};

export const RewardCenterStack: IModalFlowNavigatorConfig<
  EModalRewardCenterRoutes,
  IModalRewardCenterParamList
>[] = [
  {
    name: EModalRewardCenterRoutes.RewardCenter,
    component: SubsidyCenterModal,
    rewrite: '/reward-center',
    exact: true,
    // Resolve the wider member layout before the lazy page mounts.
    options: () => {
      if (platformEnv.isNative) return subsidyModalSize;
      const user = jotaiDefaultStore.get(primePersistAtom.atom());
      return user.isLoggedIn && user.isLoggedInOnServer
        ? subsidyModalSize
        : subsidyGuestModalSize;
    },
  },
  {
    name: EModalRewardCenterRoutes.SubsidyBenefitDetails,
    component: SubsidyBenefitDetails,
    ...subsidyGuestModalSize,
  },
  {
    name: EModalRewardCenterRoutes.SubsidyHistory,
    component: SubsidyHistoryModal,
    ...subsidyModalSize,
  },
];
