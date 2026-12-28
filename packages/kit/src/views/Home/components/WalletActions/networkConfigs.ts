import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  TRON_SCAN_STAKING_URL,
  TRON_SCAN_VOTE_URL,
} from '@onekeyhq/shared/src/consts/chainConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  openUrlExternal,
  openUrlInDiscovery,
} from '@onekeyhq/shared/src/utils/openUrlUtils';

import type { INetworkWalletActionsConfig } from './types';

const networkIds = getNetworkIdsMap();

const isExtPopupOrSidePanel =
  platformEnv.isExtensionUiPopup || platformEnv.isExtensionUiSidePanel;

export const defaultWalletActionsConfig: INetworkWalletActionsConfig = {
  mainActions: isExtPopupOrSidePanel
    ? ['send', 'receive', 'swap']
    : ['send', 'receive', 'buy'],
  moreActions: isExtPopupOrSidePanel
    ? [
        'buy',
        'dustSweep',
        'explorer',
        'copy',
        'addressList',
        'coins',
        'approvals',
        'bulkSend',
        'sign',
        'reward',
        'export',
      ]
    : [
        'swap',
        'dustSweep',
        'explorer',
        'copy',
        'addressList',
        'coins',
        'approvals',
        'bulkSend',
        'sign',
        'reward',
        'export',
      ],
  moreActionGroups: [
    {
      type: 'trading',
      // Dust sweep swaps small balances away, so it sits with the trades.
      actions: isExtPopupOrSidePanel
        ? ['buy', 'dustSweep']
        : ['swap', 'dustSweep'],
      order: 1,
    },
    {
      type: 'tools',
      actions: [
        'explorer',
        'copy',
        'addressList',
        'coins',
        'approvals',
        'bulkSend',
        'sign',
        'reward',
      ],
      order: 2,
    },
    {
      type: 'developer',
      actions: ['export'],
      order: 3,
    },
  ],
};

export const detailedNetworkConfigs: Record<
  string,
  Partial<INetworkWalletActionsConfig>
> = {
  [networkIds.trx]: {
    mainActions: ['send', 'receive', 'staking'],
    moreActions: [
      'buy',
      'swap',
      'dustSweep',
      'explorer',
      'copy',
      'approvals',
      'bulkSend',
      'sign',
      'vote',
      'reward',
      'export',
    ],
    moreActionGroups: [
      {
        type: 'trading',
        // The item still shows only where Dust sweep supports the network.
        actions: ['buy', 'swap', 'dustSweep'],
        order: 1,
      },
      {
        type: 'tools',
        actions: [
          'explorer',
          'copy',
          'approvals',
          'bulkSend',
          'sign',
          'vote',
          'reward',
        ],
        order: 2,
      },
      {
        type: 'developer',
        actions: ['export'],
        order: 3,
      },
    ],
    actionCustomization: {
      staking: {
        labelId: ETranslations.wallet_tron_trx_staking,
        onPress: () => {
          if (platformEnv.isDesktop || platformEnv.isNative) {
            setTimeout(() => {
              openUrlInDiscovery({
                url: TRON_SCAN_STAKING_URL,
              });
            });
          } else {
            openUrlExternal(TRON_SCAN_STAKING_URL);
          }
        },
      },
      vote: {
        labelId: ETranslations.wallet_tron_votes_management,
        onPress: () => {
          if (platformEnv.isDesktop || platformEnv.isNative) {
            setTimeout(() => {
              openUrlInDiscovery({
                url: TRON_SCAN_VOTE_URL,
              });
            });
          } else {
            openUrlExternal(TRON_SCAN_VOTE_URL);
          }
        },
      },
    },
  },
};

// for feature user custom actions
export const userCustomConfigs: Record<
  string,
  Partial<INetworkWalletActionsConfig>
> = {};
