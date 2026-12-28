import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { EPageType } from '@onekeyhq/components';
import {
  SwapFromTokenHighlightContext,
  createSwapFromTokenHighlight,
} from '@onekeyhq/kit/src/components/SwapFromTokenHighlight';
import type { ITokenSwapHandoffParams } from '@onekeyhq/kit/src/components/TokenListView/TokenListViewContext';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapInitParams } from '@onekeyhq/shared/types/swap/types';

import SwapMainLand from './pages/components/SwapMainLand';

export type ITradeHandoff = {
  params: ITokenSwapHandoffParams;
  at: number;
  highlight: boolean;
  homeNetworkId?: string;
};

type IHomeTradeFormProps = {
  formKey: string;
  handoff?: ITradeHandoff;
  homeNetworkName?: string;
  homeNetworkId?: string;
  importAccountKey?: string;
};

export default function HomeTradeForm({
  formKey,
  handoff,
  importAccountKey,
  homeNetworkId,
  homeNetworkName,
}: IHomeTradeFormProps) {
  const intl = useIntl();
  const swapInitParams = useMemo<ISwapInitParams>(
    () =>
      handoff?.params ?? {
        importAccountKey,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.WALLET_HOME_TRADE_PANEL,
      },
    [handoff?.params, importAccountKey],
  );
  const highlight = useMemo(() => {
    const target = handoff?.params.importFromToken;
    return target &&
      handoff.highlight &&
      (platformEnv.isDesktop ||
        platformEnv.isWeb ||
        platformEnv.isExtensionUiExpandTab)
      ? createSwapFromTokenHighlight(target)
      : undefined;
  }, [handoff]);
  return (
    <SwapFromTokenHighlightContext.Provider value={highlight}>
      <SwapMainLand
        // Its own store: the token-row Swap modal can be open below
        // 1280 when the window grows and mounts the column.
        storeName={EJotaiContextStoreNames.swapHomeTradePanel}
        pageType={EPageType.modal}
        singleSwapBridgeHeader
        // Swap & Bridge only: no Market / Limit selector, and history
        // offers no trade again for Limit, TWAP or Stock orders.
        swapBridgeOnly
        singleSwapBridgeTitle={intl.formatMessage({
          id: ETranslations.global_swap,
        })}
        swapInitParams={swapInitParams}
        reviewContextKey={`home-trade-panel:${formKey}`}
        // The store outlives the form, so another home account has to
        // clear the amounts it left. The pair stays, until the home
        // network changes.
        draftOwnerKey={importAccountKey}
        draftNetworkName={homeNetworkName}
        draftNetworkId={homeNetworkId}
      />
    </SwapFromTokenHighlightContext.Provider>
  );
}
