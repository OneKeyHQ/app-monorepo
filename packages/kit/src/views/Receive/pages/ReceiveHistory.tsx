import { useCallback, useEffect, useMemo, useRef } from 'react';

import { useRoute } from '@react-navigation/core';
import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Empty,
  IconButton,
  Page,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { POLLING_INTERVAL_FOR_HISTORY } from '@onekeyhq/shared/src/consts/walletConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalReceiveRoutes,
  IModalReceiveParamList,
} from '@onekeyhq/shared/src/routes';
import {
  EModalAssetDetailRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { NetworkAvatar } from '../../../components/NetworkAvatar';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import {
  useHistoryListActions,
  withHistoryListProvider,
} from '../../../states/jotai/contexts/historyList';
import { openExplorerAddressUrl } from '../../../utils/explorerUtils';
import { withBrowserProvider } from '../../Discovery/pages/Browser/WithBrowserProvider';
import { HistoryFilterLoading } from '../../Home/components/HistoryFilter/HistoryFilterStates';
import { NativeHistoryList } from '../../Home/components/HomeHistoryListView/NativeHistoryList';
import { ReceiveTestIDs } from '../testIDs';
import { filterReceiveHistory } from '../utils/receiveHistory';

import type { RouteProp } from '@react-navigation/core';

const HistoryList = withBrowserProvider(NativeHistoryList);

function ReceiveHistory() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { params, key } =
    useRoute<
      RouteProp<IModalReceiveParamList, EModalReceiveRoutes.ReceiveHistory>
    >();
  const {
    accountId,
    networkId,
    networkName,
    address,
    tokenIdOnNetwork,
    symbol,
    addressType,
  } = params;
  const [settings] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const { updateAddressesInfo } = useHistoryListActions().current;
  const forceRefresh = useRef(true);
  const { result, run, isLoading } = usePromiseResult(
    async () => {
      const isManualRefresh = forceRefresh.current;
      forceRefresh.current = false;
      try {
        const response =
          await backgroundApiProxy.serviceHistory.fetchAccountHistory({
            accountId,
            networkId,
            tokenIdOnNetwork,
            isManualRefresh,
            filterScam: settings.isFilterScamHistoryEnabled,
            filterLowValue: settings.isFilterLowValueHistoryEnabled,
            sourceCurrency: settings.currencyInfo.id,
            currencyMap,
          });
        if (response.accountsWithChangedTxs.length) {
          appEventBus.emit(EAppEventBusNames.RefreshTokenList, {
            accounts: response.accountsWithChangedTxs,
          });
        }
        return response;
      } catch {
        // A failed lookup is never an empty result.
        return null;
      }
    },
    [
      accountId,
      networkId,
      tokenIdOnNetwork,
      settings.isFilterScamHistoryEnabled,
      settings.isFilterLowValueHistoryEnabled,
      settings.currencyInfo.id,
      currencyMap,
    ],
    {
      watchLoading: true,
      pollingInterval: POLLING_INTERVAL_FOR_HISTORY,
      runImmediatelyOnMount: true,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  useEffect(() => {
    if (result?.addressMap) updateAddressesInfo({ data: result.addressMap });
  }, [result, updateAddressesInfo]);

  const refresh = useCallback(() => {
    forceRefresh.current = true;
    void run();
  }, [run]);
  const rows = useMemo(
    () => filterReceiveHistory(result?.txs ?? [], params, intl),
    [result, params, intl],
  );
  const openDetails = useCallback(
    (historyTx: IAccountHistoryTx) => {
      navigation.pushModal(EModalRoutes.MainModal, {
        screen: EModalAssetDetailRoutes.HistoryDetails,
        params: { accountId, networkId, historyTx, isAllNetworks: false },
      });
    },
    [accountId, networkId, navigation],
  );

  const recentOnly = intl.formatMessage({
    id: ETranslations.wallet_history_footer_view_full_history_in_explorer,
  });
  const explorer = (
    <Button
      testID="receive-history-explorer"
      size="small"
      iconAfter="OpenOutline"
      onPress={() => openExplorerAddressUrl({ networkId, address })}
    >
      {intl.formatMessage({ id: ETranslations.global_block_explorer })}
    </Button>
  );

  let content;
  if (result === undefined) {
    content = <HistoryFilterLoading />;
  } else if (result === null) {
    content = (
      <Empty
        title={intl.formatMessage({
          id: ETranslations.global_unknown_error_retry_message,
        })}
        button={
          <Button
            testID={ReceiveTestIDs.HistoryRetry}
            mt="$4"
            onPress={refresh}
            loading={isLoading}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        }
      />
    );
  } else if (!rows.length) {
    content = (
      <Empty
        title={intl.formatMessage({ id: ETranslations.global_no_results })}
        description={recentOnly}
        button={<YStack mt="$4">{explorer}</YStack>}
      />
    );
  } else {
    content = (
      <AccountSelectorProviderMirror
        config={{ sceneName: EAccountSelectorSceneName.home }}
        enabledNum={[0]}
      >
        <HistoryList
          data={rows}
          receiveHistory
          initialized
          hideValue
          accountId={accountId}
          networkId={networkId}
          isAllNetworks={false}
          isSingleAccount
          tableLayout={false}
          refreshEnabled={false}
          frozenTopEnabled={false}
          frozenTopIdentityKey={key}
          observeFrozenTop={false}
          onAwayFromTopChange={noop}
          onPressHistory={openDetails}
          ListFooterComponent={
            <YStack alignItems="center" px="$pagePadding" py="$6" gap="$2">
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                textAlign="center"
              >
                {recentOnly}
              </SizableText>
              {explorer}
            </YStack>
          }
        />
      </AccountSelectorProviderMirror>
    );
  }
  return (
    <Page testID={ReceiveTestIDs.HistoryPage}>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.global_history })}
        headerRight={() => (
          <IconButton
            icon="RefreshCcwOutline"
            variant="tertiary"
            title={intl.formatMessage({ id: ETranslations.global_refresh })}
            testID="receive-history-refresh"
            onPress={refresh}
            loading={isLoading}
          />
        )}
      />
      <Page.Body>
        <XStack px="$pagePadding" py="$3" alignItems="center" gap="$3">
          <NetworkAvatar networkId={networkId} size="$8" />
          <YStack flex={1} gap="$0.5">
            <SizableText size="$bodyMdMedium">{networkName}</SizableText>
            <SizableText color="$textSubdued" size="$bodySm">
              {addressType || accountUtils.shortenAddress({ address })}
            </SizableText>
          </YStack>
          <SizableText size="$bodyMdMedium" flexShrink={1} numberOfLines={1}>
            {symbol
              ? intl.formatMessage(
                  { id: ETranslations.receive_token__title },
                  { token: symbol },
                )
              : intl.formatMessage({ id: ETranslations.global_receive })}
          </SizableText>
        </XStack>
        {content}
      </Page.Body>
    </Page>
  );
}

export default withHistoryListProvider(ReceiveHistory);
