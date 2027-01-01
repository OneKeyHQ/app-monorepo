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
  useMedia,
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
import { EAggregateTokenStatus } from '@onekeyhq/shared/types/token';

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
import { historyFilterTokenKey } from '../../Home/components/HistoryFilter/historyFilterUtils';
import { NativeHistoryList } from '../../Home/components/HomeHistoryListView/NativeHistoryList';
import { useHistoryListLoadMore } from '../../Home/pages/hooks/useHistoryListLoadMore';
import { ReceiveTestIDs } from '../testIDs';
import { filterReceiveHistory } from '../utils/receiveHistory';

import type { RouteProp } from '@react-navigation/core';

const HistoryList = withBrowserProvider(NativeHistoryList);

function ReceiveHistory() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { gtSm } = useMedia();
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
  const { result: officialTokens } = usePromiseResult(
    async () => {
      if (tokenIdOnNetwork !== undefined) return undefined;
      const config =
        await backgroundApiProxy.serviceToken.getAggregateTokenConfigMap();
      const keys = new Set<string>();
      // The aggregate map lowercases every address. Use its original members
      // so case-sensitive contracts (e.g. TRON and Solana) stay distinct.
      for (const member of Object.values(config)) {
        const id = member.address || member.assetType;
        if (
          id &&
          member.networkId === networkId &&
          member.isOfficial === true &&
          member.status === EAggregateTokenStatus.Active
        ) {
          keys.add(historyFilterTokenKey(networkId, id));
        }
      }
      return keys;
    },
    [networkId, tokenIdOnNetwork],
    { undefinedResultIfError: true },
  );
  const receiptOptions = useMemo(
    () => ({
      compact: !gtSm,
      pendingTitle: intl.formatMessage({
        id: ETranslations.receive_history_pending__title,
      }),
      getUnpricedTokenTitle:
        tokenIdOnNetwork === undefined
          ? (id: string) =>
              officialTokens?.has(historyFilterTokenKey(networkId, id))
                ? undefined
                : intl.formatMessage({
                    id: ETranslations.receive_history_verify_token__title,
                  })
          : undefined,
    }),
    [gtSm, intl, networkId, officialTokens, tokenIdOnNetwork],
  );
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
    }),
    [
      accountId,
      networkId,
      tokenIdOnNetwork,
      settings.isFilterScamHistoryEnabled,
      settings.isFilterLowValueHistoryEnabled,
      settings.currencyInfo.id,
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
    preserveExhaustedPage: true,
    ...query,
    currencyMap,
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
            currencyMap,
            isManualRefresh,
          });
        // The background already updated shared history. Notify home even
        // when this screen has since closed or another request took over.
        if (response.accountsWithChangedTxs.length) {
          appEventBus.emit(EAppEventBusNames.RefreshTokenList, {
            accounts: response.accountsWithChangedTxs,
          });
        }
        return { query, response, isManualRefresh };
      } catch {
        return { query, response: null, isManualRefresh };
      }
    },
    [query, currencyMap],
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
  const isManualRefresh = result?.isManualRefresh;
  useEffect(() => {
    if (!response) return;
    if (isManualRefresh) reset();
    setLastPage(response.txs);
    onFirstPageResponse({
      txs: response.txs,
      next: response.next,
      hasMore: response.hasMoreOnChainHistory,
      isIndexer: response.isIndexer,
    });
    if (response.addressMap) updateAddressesInfo({ data: response.addressMap });
  }, [
    response,
    isManualRefresh,
    reset,
    onFirstPageResponse,
    updateAddressesInfo,
  ]);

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
  const failed = response === null;
  const footer = (
    <YStack alignItems="center" px="$pagePadding" py="$4" gap="$2">
      {rows.length ? (
        <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
          {intl.formatMessage({
            id: ETranslations.wallet_history_footer_view_full_history_in_explorer,
          })}
        </SizableText>
      ) : (
        <Button
          testID={ReceiveTestIDs.HistoryRetry}
          variant="primary"
          loading={isLoading}
          onPress={refresh}
        >
          {failed
            ? retry
            : intl.formatMessage({ id: ETranslations.global_refresh })}
        </Button>
      )}
      {isUtxo ? (
        <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
          {intl.formatMessage({
            id: ETranslations.receive_history_address_scope__desc,
          })}
        </SizableText>
      ) : null}
      <Button
        testID={ReceiveTestIDs.HistoryExplorer}
        variant="secondary"
        size="small"
        iconAfter="OpenOutline"
        onPress={() => openExplorerAddressUrl({ networkId, address })}
      >
        {intl.formatMessage({ id: ETranslations.global_block_explorer })}
      </Button>
      {hasMore ? (
        <HistoryFilterLoadMore
          isLoading={isLoadingMore}
          onPress={loadMore}
          variant="tertiary"
          label={intl.formatMessage({
            id: ETranslations.receive_history_older__action,
          })}
        />
      ) : null}
    </YStack>
  );

  let content;
  if (response === undefined) {
    content = <HistoryFilterLoading />;
  } else if (!rows.length) {
    content = (
      <ScrollView>
        <Empty
          title={intl.formatMessage({
            id: failed
              ? ETranslations.receive_history_failed__title
              : ETranslations.receive_history_empty__title,
          })}
          description={intl.formatMessage({
            id: failed
              ? ETranslations.receive_history_failed__desc
              : ETranslations.receive_history_empty__desc,
          })}
          button={footer}
        />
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
          receiveHistory={receiptOptions}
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
        title={intl.formatMessage({ id: ETranslations.receive_history__title })}
        headerRight={() => (
          <IconButton
            icon="RefreshCcwOutline"
            variant="tertiary"
            title={intl.formatMessage({ id: ETranslations.global_refresh })}
            testID={ReceiveTestIDs.HistoryRefresh}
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
            title={intl.formatMessage({
              id: ETranslations.receive_history_stale__msg,
            })}
            action={{ primary: retry, onPrimaryPress: refresh }}
          />
        ) : null}
        {content}
      </Page.Body>
    </Page>
  );
}

export default withHistoryListProvider(ReceiveHistory);
