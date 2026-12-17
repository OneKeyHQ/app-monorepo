import {
  ESpotlightTour,
  type ISpotlightData,
} from '@onekeyhq/shared/src/spotlight';

import { EAtomNames } from '../atomNames';
import { globalAtom } from '../utils';

export const { target: spotlightPersistAtom, use: useSpotlightPersistAtom } =
  globalAtom<ISpotlightData>({
    persist: true,
    name: EAtomNames.spotlightPersistAtom,
    initialValue: {
      data: {
        [ESpotlightTour.createAllNetworks]: 0,
        [ESpotlightTour.switchDappAccount]: 0,
        [ESpotlightTour.allNetworkAccountValue]: 0,
        [ESpotlightTour.showFloatingIconDialog]: 0,
        [ESpotlightTour.referAFriend]: 0,
        [ESpotlightTour.earnRewardAlert]: 0,
        [ESpotlightTour.allNetworksInfo]: 0,
        [ESpotlightTour.earnRewardHistory]: 0,
        [ESpotlightTour.showDevelopmentBuildWarningDialog]: 0,
        [ESpotlightTour.splitViewFirstPrompt]: 0,
        [ESpotlightTour.perpLayoutSettingsMenu]: 0,
        [ESpotlightTour.perpLayoutSettings]: 0,
        [ESpotlightTour.perpDesktopChartResize]: 0,
        [ESpotlightTour.portfolioMoreMenu]: 0,
        [ESpotlightTour.homeDustSweepBanner]: 0,
        [ESpotlightTour.primeOrdersAlert]: 0,
        [ESpotlightTour.swapProviderIntroDemo]: 0,
        [ESpotlightTour.swapTwapIntroDemo]: 0,
      },
    },
  });
