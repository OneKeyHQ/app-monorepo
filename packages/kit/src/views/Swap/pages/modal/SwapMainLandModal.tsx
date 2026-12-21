import { useEffect, useRef } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import { EPageType, Page } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  EJotaiContextStoreNames,
  useSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  EModalSwapRoutes,
  IModalSwapParamList,
} from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import SwapMainLandWithPageType from '../components/SwapMainLand';

import type { RouteProp } from '@react-navigation/core';

const SwapMainLandModalPage = () => {
  const intl = useIntl();
  const route =
    useRoute<
      RouteProp<
        IModalSwapParamList,
        EModalSwapRoutes.SwapMainLand | EModalSwapRoutes.SwapStockFunding
      >
    >();
  const {
    stockFunding,
    stockFundingTopUp,
    stockFundingBuyToken,
    swapBridgeOnly,
    importAccountKey,
    importFromAccount,
    importFromToken,
    importNetworkId,
    importToToken,
    swapTabSwitchType,
    fromAmount,
    clearInputAmounts,
    importDeriveType,
    swapSource,
    tradeAgainFromHistory,
    marketPresetToken,
    marketSwapDirection,
    marketStockTrade,
    marketNonStockTrade,
    closeModalAfterSwapBroadcast,
    onSwapBroadcast,
    onSwapModalClose,
  } = route.params ?? {};
  const onSwapModalCloseRef = useRef(onSwapModalClose);
  onSwapModalCloseRef.current = onSwapModalClose;
  const isModalMountedRef = useRef(false);
  useEffect(() => {
    isModalMountedRef.current = true;
    return () => {
      isModalMountedRef.current = false;
      queueMicrotask(() => {
        if (!isModalMountedRef.current) {
          onSwapModalCloseRef.current?.();
        }
      });
    };
  }, []);
  const { activeAccount } = useActiveAccount({
    num: 0,
  });
  const [{ swapToAnotherAccountSwitchOn }, setSettings] = useSettingsAtom();
  useEffect(() => {
    // when modal swap open, reset swapToAnotherAccountSwitchOn
    if (!stockFunding && swapToAnotherAccountSwitchOn) {
      setSettings((v) => ({
        ...v,
        swapToAnotherAccountSwitchOn: false,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setSettings, stockFunding]);
  useEffect(() => {
    if (importDeriveType && importNetworkId && activeAccount.ready) {
      void backgroundApiProxy.serviceNetwork.saveGlobalDeriveTypeForNetwork({
        networkId: importNetworkId,
        deriveType: importDeriveType,
      });
    }
  }, [importDeriveType, importNetworkId, activeAccount.ready]);

  useEffect(() => {
    if (swapSource) {
      defaultLogger.swap.enterSwap.enterSwap({
        enterFrom: swapSource,
      });
    }
  }, [swapSource]);

  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.global_trade })}
      />
      <SwapMainLandWithPageType
        storeName={
          stockFunding ? EJotaiContextStoreNames.swapStockFunding : undefined
        }
        pageType={EPageType.modal}
        clearInputAmounts={clearInputAmounts}
        marketStockTrade={marketStockTrade}
        marketNonStockTrade={marketNonStockTrade}
        swapBridgeOnly={swapBridgeOnly}
        swapInitParams={{
          stockFunding,
          stockFundingTopUp,
          stockFundingBuyToken,
          importAccountKey,
          importFromAccount,
          importFromToken,
          importNetworkId,
          importToToken,
          swapTabSwitchType,
          fromAmount,
          marketPresetToken,
          marketSwapDirection,
          swapSource,
          tradeAgainFromHistory,
          closeModalAfterSwapBroadcast,
          onSwapBroadcast,
        }}
      />
    </Page>
  );
};

export default function SwapMainLandModal() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.swap,
      }}
      e2eContextProbeName="swap-main-modal"
      enabledNum={[0, 1]}
    >
      <SwapMainLandModalPage />
    </AccountSelectorProviderMirror>
  );
}
