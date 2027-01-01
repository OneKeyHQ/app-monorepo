import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import { noop, unionBy } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Empty,
  IconButton,
  Notice,
  Page,
  ScrollView,
  SizableText,
  Toast,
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
import { ETranslations, ETranslationsMock } from '@onekeyhq/shared/src/locale';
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
import {
  HistoryFilterLoadMore,
  HistoryFilterLoading,
} from '../../Home/components/HistoryFilter/HistoryFilterStates';
import { NativeHistoryList } from '../../Home/components/HomeHistoryListView/NativeHistoryList';
import { useHistoryListLoadMore } from '../../Home/pages/hooks/useHistoryListLoadMore';
import { ReceiveTestIDs } from '../testIDs';
import { filterReceiveHistory } from '../utils/receiveHistory';
import { receiptMessage } from '../utils/receiveHistoryMessages';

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
    isUtxo,
  } = params;
  const [settings] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const { updateAddressesInfo } = useHistoryListActions().current;
  const query = useMemo(
    () => ({
      accountId,
      networkId,
      tokenIdOnNetwork,
      filterScam: settings.isFilterScamHistoryEnabled,
      filterLowValue: settings.isFilterLowValueHistoryEnabled,
      sourceCurrency: settings.currencyInfo.id,
      currencyMap,
    }),
    [
      accountId,
      networkId,
      tokenIdOnNetwork,
      settings.isFilterScamHistoryEnabled,
      settings.isFilterLowValueHistoryEnabled,
      settings.currencyInfo.id,
      currencyMap,
    ],
  );
  const {
    appendedTxs,
    isLoadingMore,
    hasMore,
    loadMore,
    reset,
    onFirstPageResponse,
  } = useHistoryListLoadMore({
    enabled: true,
    ...query,
    onAddressMap: (data) => updateAddressesInfo({ data, merge: true }),
    onLoadMoreError: () =>
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.subsidy_records_partial__msg,
        }),
      }),
  });
  const [lastPage, setLastPage] = useState<IAccountHistoryTx[]>([]);
  useEffect(() => {
    reset();
    setLastPage([]);
  }, [query, reset]);

  const forceRefresh = useRef(true);
  const { result, run, isLoading } = usePromiseResult(
    async () => {
      const isManualRefresh = forceRefresh.current;
      forceRefresh.current = false;
      try {
        const response =
          await backgroundApiProxy.serviceHistory.fetchAccountHistory({
            ...query,
            isManualRefresh,
          });
        return { query, response };
      } catch {
        return { query, response: null };
      }
    },
    [query],
    {
      watchLoading: true,
      pollingInterval: POLLING_INTERVAL_FOR_HISTORY,
      runImmediatelyOnMount: true,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  // Only the latest completed request for these exact filters can advance
  // pagination. A failed refresh must not discard earlier pages or their cursor.
  const response = result?.query === query ? result.response : undefined;
  useEffect(() => {
    if (!response) return;
    setLastPage(response.txs);
    onFirstPageResponse({
      txs: response.txs,
      next: response.next,
      hasMore: response.hasMoreOnChainHistory,
      isIndexer: response.isIndexer,
    });
    if (response.addressMap) updateAddressesInfo({ data: response.addressMap });
    if (response.accountsWithChangedTxs.length) {
      appEventBus.emit(EAppEventBusNames.RefreshTokenList, {
        accounts: response.accountsWithChangedTxs,
      });
    }
  }, [response, onFirstPageResponse, updateAddressesInfo]);

  const refresh = useCallback(() => {
    forceRefresh.current = true;
    void run();
  }, [run]);
  const firstPage = response?.txs ?? lastPage;
  const transactions = useMemo(
    () => unionBy(firstPage, appendedTxs, 'id'),
    [firstPage, appendedTxs],
  );
  const rows = useMemo(
    () => filterReceiveHistory(transactions, params),
    [transactions, params],
  );
  const openDetails = useCallback(
    (row: IAccountHistoryTx) => {
      const historyTx = transactions.find((tx) => tx.id === row.id);
      if (!historyTx) return;
      navigation.pushModal(EModalRoutes.MainModal, {
        screen: EModalAssetDetailRoutes.HistoryDetails,
        params: { accountId, networkId, historyTx, isAllNetworks: false },
      });
    },
    [accountId, networkId, navigation, transactions],
  );

  const retry = intl.formatMessage({ id: ETranslations.global_retry });
  const footer = (
    <YStack alignItems="center" px="$pagePadding" py="$4" gap="$2">
      {hasMore ? (
        <HistoryFilterLoadMore isLoading={isLoadingMore} onPress={loadMore} />
      ) : null}
      {rows.length ? (
        <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
          {intl.formatMessage({
            id: ETranslations.wallet_history_footer_view_full_history_in_explorer,
          })}
        </SizableText>
      ) : null}
      {isUtxo ? (
        <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
          {receiptMessage(
            intl,
            ETranslationsMock.receive_history_address_scope__desc,
          )}
        </SizableText>
      ) : null}
      <Button
        testID="receive-history-explorer"
        size="small"
        iconAfter="OpenOutline"
        onPress={() => openExplorerAddressUrl({ networkId, address })}
      >
        {intl.formatMessage({ id: ETranslations.global_block_explorer })}
      </Button>
    </YStack>
  );

  let content;
  if (response === undefined) {
    content = <HistoryFilterLoading />;
  } else if (!rows.length) {
    content = (
      <ScrollView>
        {response === null ? (
          <Empty
            title={receiptMessage(
              intl,
              ETranslationsMock.receive_history_failed__msg,
            )}
            button={
              <Button
                testID={ReceiveTestIDs.HistoryRetry}
                mt="$4"
                onPress={refresh}
                loading={isLoading}
              >
                {retry}
              </Button>
            }
          />
        ) : (
          <Empty
            title={receiptMessage(
              intl,
              ETranslationsMock.receive_history_empty__title,
            )}
            description={receiptMessage(
              intl,
              ETranslationsMock.receive_history_empty__desc,
            )}
            button={footer}
          />
        )}
      </ScrollView>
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
          ListFooterComponent={footer}
        />
      </AccountSelectorProviderMirror>
    );
  }
  return (
    <Page testID={ReceiveTestIDs.HistoryPage}>
      <Page.Header
        title={receiptMessage(intl, ETranslationsMock.receive_history__title)}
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
              {addressType ? `${addressType} · ` : ''}
              {accountUtils.shortenAddress({ address })}
            </SizableText>
          </YStack>
          {symbol ? (
            <SizableText size="$bodyMdMedium" flexShrink={1} numberOfLines={1}>
              {symbol}
            </SizableText>
          ) : null}
        </XStack>
        {response === null && rows.length ? (
          <Notice
            type="warning"
            mx="$pagePadding"
            mb="$2"
            title={receiptMessage(
              intl,
              ETranslationsMock.receive_history_stale__msg,
            )}
            action={{ primary: retry, onPrimaryPress: refresh }}
          />
        ) : null}
        {content}
      </Page.Body>
    </Page>
  );
}

export default withHistoryListProvider(ReceiveHistory);
