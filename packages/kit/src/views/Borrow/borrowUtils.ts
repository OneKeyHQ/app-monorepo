import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  WEB_APP_URL,
  WEB_APP_URL_DEV,
} from '@onekeyhq/shared/src/config/appConfig';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ETabEarnRoutes,
} from '@onekeyhq/shared/src/routes';
import type {
  IBorrowReserveSide,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { safePushToEarnRoute } from '../Earn/earnUtils';
import { isEarnDesktopDesignPlatform } from '../Earn/hooks/useEarnLayout';

import type { IAppNavigation } from '../../hooks/useAppNavigation';
import type { EManagePositionType } from '../Staking/pages/ManagePosition/hooks/useManagePage';

export { getBorrowTxTitle } from './borrowTxTitle';

export const BorrowNavigation = {
  // Borrow is its own page on every platform; `market` opens that market
  // instead of the remembered one.
  pushToBorrowHome(
    navigation: IAppNavigation,
    market?: { provider: string; networkId: string; marketAddress: string },
  ) {
    void safePushToEarnRoute(
      navigation,
      ETabEarnRoutes.BorrowHome,
      market
        ? {
            provider: market.provider,
            networkId: market.networkId,
            marketAddress: market.marketAddress,
          }
        : undefined,
    );
  },

  // Navigate from deep link (when user clicks a borrow share link)
  async pushToBorrowReserveDetailsFromDeeplink(
    navigation: IAppNavigation,
    params: {
      networkId: string;
      provider: string;
      marketAddress: string;
      reserveAddress: string;
      symbol: string;
      logoURI?: string;
    },
  ) {
    await safePushToEarnRoute(navigation, ETabEarnRoutes.BorrowReserveDetails, {
      networkId: params.networkId,
      provider: params.provider,
      marketAddress: params.marketAddress,
      reserveAddress: params.reserveAddress,
      symbol: params.symbol,
      logoURI: params.logoURI,
    });
  },

  pushToBorrowReserveDetails(
    navigation: IAppNavigation,
    params: {
      networkId: string;
      provider: string;
      marketAddress: string;
      reserveAddress: string;
      symbol: string;
      logoURI?: string;
      isModal?: boolean;
      accountId?: string;
      indexedAccountId?: string;
      // The side the page opens on (12-04)
      tab?: IBorrowReserveSide;
      /**
       * @deprecated Ignored: the reserve page holds no form (12-04), so no
       * amount is carried to it (G4.5)
       */
      amount?: string;
    },
  ) {
    const routeParams = {
      networkId: params.networkId,
      provider: params.provider,
      marketAddress: params.marketAddress,
      reserveAddress: params.reserveAddress,
      symbol: params.symbol,
      logoURI: params.logoURI,
      accountId: params.accountId,
      indexedAccountId: params.indexedAccountId,
      tab: params.tab,
    };

    if (params.isModal) {
      navigation.push(EModalStakingRoutes.BorrowReserveDetails, routeParams);
    } else {
      void safePushToEarnRoute(
        navigation,
        ETabEarnRoutes.BorrowReserveDetails,
        routeParams,
      );
    }
  },

  pushToBorrowHistory(
    navigation: IAppNavigation,
    params: {
      accountId: string;
      networkId: string;
      provider: string;
      marketAddress: string;
      title?: string;
      type?: string;
      isModal?: boolean;
    },
  ) {
    const historyParams = {
      accountId: params.accountId,
      networkId: params.networkId,
      provider: params.provider,
      marketAddress: params.marketAddress,
      title: params.title,
      type: params.type,
    };

    // A window's History opens over it, as its pickers and the confirmation
    // do: pushed in the window's own stack it took the window's place and
    // resized it (QA 072). A phone's sheet takes it as its next page
    if (params.isModal && !isEarnDesktopDesignPlatform()) {
      navigation.push(EModalStakingRoutes.BorrowHistoryList, historyParams);
    } else {
      navigation.pushModal(EModalRoutes.StakingModal, {
        screen: EModalStakingRoutes.BorrowHistoryList,
        params: historyParams,
      });
    }
  },

  pushToStakingHistory(
    navigation: IAppNavigation,
    params: {
      accountId: string;
      networkId: string;
      symbol: string;
      provider: string;
      stakeTag?: string;
      protocolVault?: string;
      isModal?: boolean;
    },
  ) {
    const historyParams = {
      accountId: params.accountId,
      networkId: params.networkId,
      symbol: params.symbol,
      provider: params.provider,
      stakeTag: params.stakeTag,
      protocolVault: params.protocolVault,
    };

    // Over the window, as above (QA 072)
    if (params.isModal && !isEarnDesktopDesignPlatform()) {
      navigation.navigate(EModalStakingRoutes.HistoryList, historyParams);
    } else {
      navigation.pushModal(EModalRoutes.StakingModal, {
        screen: EModalStakingRoutes.HistoryList,
        params: historyParams,
      });
    }
  },

  pushToBorrowManagePosition(
    navigation: IAppNavigation,
    params: {
      accountId: string;
      indexedAccountId?: string;
      networkId: string;
      provider: string;
      marketAddress: string;
      reserveAddress: string;
      symbol: string;
      logoURI?: string;
      providerDisplayName?: string;
      providerLogoURI?: string;
      type: EManagePositionType;
      withdrawOnly?: boolean;
      depositOnly?: boolean;
    },
  ) {
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.BorrowManagePosition,
      params: {
        accountId: params.accountId,
        indexedAccountId: params.indexedAccountId,
        networkId: params.networkId,
        provider: params.provider,
        marketAddress: params.marketAddress,
        reserveAddress: params.reserveAddress,
        symbol: params.symbol,
        logoURI: params.logoURI,
        providerDisplayName: params.providerDisplayName,
        providerLogoURI: params.providerLogoURI,
        type: params.type,
        withdrawOnly: params.withdrawOnly,
        depositOnly: params.depositOnly,
      },
    });
  },

  pushToBorrowTokenSelect(
    navigation: IAppNavigation,
    params: IModalStakingParamList[EModalStakingRoutes.BorrowTokenSelect],
  ) {
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.BorrowTokenSelect,
      params,
    });
  },

  pushToBorrowEModeSwitch(
    navigation: IAppNavigation,
    params: {
      accountId: string;
      indexedAccountId?: string;
      networkId: string;
      provider: string;
      marketAddress: string;
      providerLogoURI?: string;
    },
  ) {
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.BorrowEModeSwitch,
      params,
    });
  },

  generateBorrowShareLink({
    networkId,
    symbol,
    provider,
    marketAddress,
    reserveAddress,
    logoURI,
    isDevMode = false,
  }: {
    networkId: string;
    symbol: string;
    provider: string;
    marketAddress: string;
    reserveAddress: string;
    logoURI?: string;
    isDevMode?: boolean;
  }): string {
    let origin = WEB_APP_URL;
    if (platformEnv.isWeb) {
      origin = globalThis.location.origin;
    }
    if (!platformEnv.isWeb && isDevMode) {
      origin = WEB_APP_URL_DEV;
    }

    // URL Format: /borrow/{networkId}/{symbol}/{provider}?marketAddress=xxx&reserveAddress=xxx&logoURI=xxx
    // Example: https://app.onekey.so/borrow/evm--1/USDC/aave?marketAddress=0x...&reserveAddress=0x...&logoURI=https%3A%2F%2F...
    //
    // Deep link route is configured in packages/kit/src/routes/Tab/Earn/router.ts
    // as BorrowReserveDetailsShare with rewrite: '/borrow/:networkId/:symbol/:provider'
    const baseUrl = `/borrow/${networkId}/${symbol}/${provider.toLowerCase()}`;
    const queryParams = new URLSearchParams();

    queryParams.append('marketAddress', marketAddress);
    queryParams.append('reserveAddress', reserveAddress);
    if (logoURI) {
      queryParams.append('logoURI', logoURI);
    }

    const queryString = queryParams.toString();
    return `${origin}${baseUrl}?${queryString}`;
  },
};

export const isBorrowTx = (unsignedTx: IUnsignedTxPro | undefined) => {
  if (!unsignedTx) return false;
  return unsignedTx?.stakingInfo?.tags?.includes(EEarnLabels.Borrow);
};
