import { useEffect } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { IPageScreenProps } from '@onekeyhq/components';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { SEPERATOR } from '@onekeyhq/shared/src/engine/engineConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EChainSelectorPages,
  IChainSelectorParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { PureChainSelector } from '../components/PureChainSelector';

export default function ChainSelectorPage({
  route,
  navigation,
}: IPageScreenProps<
  IChainSelectorParamList,
  EChainSelectorPages.ChainSelector
>) {
  const intl = useIntl();
  const {
    onSelect,
    defaultNetworkId,
    networkIds,
    disableNetworkIds,
    grouped = true,
    excludeAllNetworkItem = true,
    closeAfterSelect = true,
    title = intl.formatMessage({ id: ETranslations.global_networks }),
    showNetworkValues,
    hideLowValueNetworkValue,
    indexedAccountId,
    accountId,
    networkValues,
    networkValuesRequest,
    networkValueCurrency,
    groupByNetworkValue,
    recentNetworksEnabled,
    highlightSelected,
    featuredNetwork,
  } = route.params ?? {};
  const featuredNetworkId = featuredNetwork?.networkId;
  useEffect(() => {
    if (!networkValuesRequest) {
      return undefined;
    }
    let isMounted = true;
    void networkValuesRequest.then((values) => {
      if (isMounted && values) {
        navigation.setParams({
          networkValues: values,
          networkValuesRequest: undefined,
        });
      }
    });
    return () => {
      isMounted = false;
    };
  }, [navigation, networkValuesRequest]);
  const { result } = usePromiseResult(
    async () => {
      const resp = await backgroundApiProxy.serviceNetwork.getAllNetworks({
        excludeAllNetworkItem,
      });
      let networks: IServerNetwork[] = resp.networks;
      let disableNetwork: IServerNetwork[] | undefined;
      // The featured network stays in the list even when disabled; its row
      // is dimmed through `featuredNetwork.disabled` instead.
      const disabledIds = disableNetworkIds?.filter(
        (id) => id !== featuredNetworkId,
      );
      if (disabledIds && disabledIds.length > 0) {
        disableNetwork = networks.filter((o) => disabledIds.includes(o.id));
      }
      if (networkIds && networkIds.length > 0) {
        const networkIdIndex = networkIds.reduce(
          (acc, item, index) => {
            acc[item] = index;
            return acc;
          },
          {} as Record<string, number>,
        );
        networks = networks.filter((o) => {
          let isOK = networkIds.includes(o.id);
          if (disabledIds && disabledIds.length > 0) {
            isOK = isOK && !disabledIds.includes(o.id);
          }
          return isOK;
        });
        networks.sort((a, b) => networkIdIndex[a.id] - networkIdIndex[b.id]);
      }
      let accountNetworkValues: Record<string, string> | undefined;
      let accountNetworkValueCurrency: string | undefined;
      if (networkValues) {
        accountNetworkValues = networkValues;
        accountNetworkValueCurrency = networkValueCurrency;
      } else if (showNetworkValues) {
        let valueAccountId = indexedAccountId || '';
        if (!valueAccountId && accountId) {
          if (accountUtils.isOthersAccount({ accountId })) {
            valueAccountId = accountId;
          } else {
            // For HD/HW accounts, values are stored under indexedAccountId
            const dbAccount =
              await backgroundApiProxy.serviceAccount.getDBAccountSafe({
                accountId,
              });
            valueAccountId = dbAccount?.indexedAccountId || accountId;
          }
        }
        if (valueAccountId) {
          const accountsValue =
            await backgroundApiProxy.serviceAccountProfile.getAllNetworkAccountsValueByAccountId(
              { accountId: valueAccountId },
            );
          // Raw values use compound keys "accountId_networkId" (via buildAccountValueKey).
          // Multiple concrete accounts can map to the same network (for example BTC
          // address types under one indexed account), so aggregate by networkId here.
          const rawValues = accountsValue?.value ?? {};
          const formattedValues: Record<string, string> = {};
          const walletId = accountUtils.getWalletIdFromAccountId({
            accountId: valueAccountId,
          });
          for (const [key, val] of Object.entries(rawValues)) {
            const keyArray = key.split('_');
            const networkId = keyArray.pop() as string;
            // eslint-disable-next-line @typescript-eslint/no-shadow
            const accountId = keyArray.join('_');
            const [_walletId, _path, _deriveType] = accountId.split(
              SEPERATOR,
            ) as [string, string, string];
            if (walletId === _walletId && networkId) {
              formattedValues[networkId] = new BigNumber(
                formattedValues[networkId] ?? '0',
              )
                .plus(val ?? '0')
                .toFixed();
            }
          }
          accountNetworkValues = formattedValues;
          accountNetworkValueCurrency = accountsValue?.currency;
        }
      }
      const values = accountNetworkValues;
      // The grouped value list orders its "Networks with assets" section
      // itself and keeps the caller's order in the A-Z sections below it.
      if (values && !(grouped && groupByNetworkValue)) {
        // Sort networks by value descending
        networks.sort((a, b) =>
          new BigNumber(values[b.id] || 0).comparedTo(
            new BigNumber(values[a.id] || 0),
          ),
        );
      }

      return {
        networks,
        disableNetwork,
        accountNetworkValues,
        accountNetworkValueCurrency,
      };
    },
    [
      networkIds,
      disableNetworkIds,
      featuredNetworkId,
      excludeAllNetworkItem,
      showNetworkValues,
      indexedAccountId,
      accountId,
      networkValues,
      networkValueCurrency,
      grouped,
      groupByNetworkValue,
    ],
    {
      revalidateOnFocus: showNetworkValues,
    },
  );

  return (
    <PureChainSelector
      title={title}
      networkId={defaultNetworkId}
      networks={result?.networks ?? []}
      unavailable={result?.disableNetwork}
      grouped={grouped}
      accountNetworkValues={result?.accountNetworkValues}
      accountNetworkValueCurrency={result?.accountNetworkValueCurrency}
      hideLowValueNetworkValue={hideLowValueNetworkValue}
      groupByNetworkValue={groupByNetworkValue}
      recentNetworksEnabled={recentNetworksEnabled}
      highlightSelected={highlightSelected}
      featuredNetwork={featuredNetwork}
      onPressItem={(network) => {
        onSelect?.(network);
        if (closeAfterSelect) {
          navigation.goBack();
        }
      }}
    />
  );
}
