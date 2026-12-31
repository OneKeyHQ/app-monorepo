// Every account there is, by wallet, with what each holds. The app's own window asks for one wallet's at a time; here all
// of them come at once, from the same services, so that they can be shown and searched together.
import { useEffect, useMemo } from 'react';

import type {
  IDBAccount,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  useAccountSelectorValuesMapAtom,
  useActiveAccountValueAtom,
  useCurrencyPersistAtom,
  useExternalWalletDisconnectedAccountIdsAtom,
  useIndexedAccountAddressCreationStateAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IAccountSelectorValueItem } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useWalletLocalSecretEnvelopeStatusAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/walletLocalSecretEnvelopeStatus';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useSelectedAccount } from '../../states/jotai/contexts/accountSelector';
import { useAccountSelectorValuesLoaderV2 } from '../../views/AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/useAccountSelectorValuesLoaderV2';
import { useAccountSelectorWallets } from '../../views/AccountManagerStacks/pages/AccountSelectorStack/WalletList/useAccountSelectorWallets';
import { getWalletLocalSecretEnvelopeIssueFromStatus } from '../LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';

import { readEach } from './readEach';
import { useDeriveType } from './useDeriveType';
import { worthOf } from './worth';

import type { IGroup, IPerson, IPickParams } from './types';
import type BigNumber from 'bignumber.js';

const { serviceAccountSelector, serviceAllNetwork, serviceNetwork } =
  backgroundApiProxy;

type ILoaded = {
  wallet: IDBWallet;
  parent?: IDBWallet;
  // None where it could not be read.
  data?: Awaited<
    ReturnType<
      typeof serviceAccountSelector.buildAccountSelectorAccountsListData
    >
  >;
  networks?: Awaited<
    ReturnType<typeof serviceAllNetwork.getEnabledNetworksAccountCompatibility>
  >;
};

// What was last shown, so it is there in the first frame next time.
const seen = new Map<string, ILoaded[]>();
// Whose worth was asked for, so a missing one is only said to be so once that is known, and at once the next time.
const asked = new Set<string>();
// A wallet that was taken away, or a hidden one that was put away, is not to show up for a moment the next time.
const forget = () => seen.clear();
let isWatched = false;
const watch = () => {
  if (isWatched) return;
  isWatched = true;
  appEventBus.on(EAppEventBusNames.WalletUpdate, forget);
  appEventBus.on(EAppEventBusNames.AccountUpdate, forget);
};

// The app wallets and devices, each followed by the wallets under it.
type IListed = NonNullable<
  ReturnType<typeof useAccountSelectorWallets>['walletsResult']
>['wallets'];
const flatOf = (wallets: IListed) =>
  wallets.flatMap((parent) => {
    const { hiddenWallets, botWallets } = parent as {
      hiddenWallets?: IDBWallet[];
      botWallets?: IDBWallet[];
    };
    return [
      { wallet: parent as IDBWallet, parent: undefined },
      ...[...(hiddenWallets ?? []), ...(botWallets ?? [])].map((wallet) => ({
        wallet,
        parent: parent as IDBWallet,
      })),
    ];
  });

function useLoaded(params: IPickParams) {
  const {
    num,
    linkNetwork,
    linkNetworkId,
    keepAllOtherAccounts,
    hideNonBackedUpWallet,
  } = params;
  const { selectedAccount } = useSelectedAccount({ num });
  const { walletsResult } = useAccountSelectorWallets({
    hideNonBackedUpWallet,
  });
  const { networkId } = selectedAccount;
  const deriveType = useDeriveType(params);
  const linkedNetworkId =
    linkNetworkId || (linkNetwork ? networkId : undefined);
  const wallets = walletsResult?.wallets;
  const key = [
    num,
    networkId,
    deriveType,
    linkedNetworkId,
    keepAllOtherAccounts,
    hideNonBackedUpWallet,
  ].join();

  const { result, run } = usePromiseResult(
    async () => {
      if (!wallets || !deriveType) return undefined;
      const isOnAll =
        networkId && networkUtils.isAllNetwork({ networkId }) ? true : null;
      const loaded: ILoaded[] = await readEach(
        flatOf(wallets),
        async ({ wallet }) => {
          const [data, networks] = await Promise.all([
            serviceAccountSelector.buildAccountSelectorAccountsListData({
              focusedWallet: wallet.id,
              linkedNetworkId,
              selectedNetworkId: networkId,
              deriveType,
              othersNetworkId: networkId,
              keepAllOtherAccounts,
            }),
            isOnAll
              ? serviceAllNetwork.getEnabledNetworksAccountCompatibility({
                  walletId: wallet.id,
                  withNetworksInfo: true,
                })
              : undefined,
          ]);
          return { data, networks };
        },
      );
      watch();
      if (loaded.every(({ data }) => data)) seen.set(key, loaded);
      return { key, loaded };
    },
    [
      deriveType,
      keepAllOtherAccounts,
      key,
      linkedNetworkId,
      networkId,
      wallets,
    ],
    { checkIsFocused: false },
  );
  useEffect(() => {
    const reload = () => void run();
    appEventBus.on(EAppEventBusNames.AccountUpdate, reload);
    appEventBus.on(EAppEventBusNames.WalletUpdate, reload);
    return () => {
      appEventBus.off(EAppEventBusNames.AccountUpdate, reload);
      appEventBus.off(EAppEventBusNames.WalletUpdate, reload);
    };
  }, [run]);
  return {
    // Until those of another address type are read, the ones there were stay.
    loaded:
      result?.key === key ? result.loaded : (seen.get(key) ?? result?.loaded),
    linkedNetworkId,
    deriveType,
    selectedAccount,
    reload: run,
  };
}

// What each account holds, said in the currency that is on.
function useMoney({
  num,
  loaded,
  linkedNetworkId,
}: {
  num: number;
  loaded?: ILoaded[];
  linkedNetworkId?: string;
}) {
  const query = useMemo(
    () => loaded?.flatMap(({ data }) => data?.accountsForValuesQuery ?? []),
    [loaded],
  );
  const { valuesLoaded } = useAccountSelectorValuesLoaderV2({
    num,
    accountsForValuesQuery: query,
    linkedNetworkId,
  });
  const [valuesMap] = useAccountSelectorValuesMapAtom();
  const [activeValue] = useActiveAccountValueAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const values = valuesMap?.[num];
  return useMemo(() => {
    const askedKey = (id: string) => `${linkedNetworkId ?? ''}:${id}`;
    if (valuesLoaded) {
      // One that is not even asked for has none to come either.
      loaded?.forEach(({ data }) =>
        data?.sectionData?.forEach((section) =>
          section.data.forEach(({ id }) => asked.add(askedKey(id))),
        ),
      );
    }
    const say = (worth: BigNumber) =>
      hideValue
        ? '****'
        : numberFormat(worth.toFixed(), {
            formatter: 'price',
            formatterOptions: { currency: currencyMap[currencyInfo.id]?.unit },
          });
    return (
      id: string,
      linkedAccountId: string,
      { wallet, data, networks }: ILoaded,
    ) => {
      const worth = worthOf({
        item: values?.[id] as IAccountSelectorValueItem | undefined,
        active: activeValue?.accountId === id ? activeValue : undefined,
        walletId: wallet.id,
        linkedAccountId,
        linkedNetworkId,
        mergeDeriveAssetsEnabled: data?.mergeDeriveAssetsEnabled,
        networks,
        currencyMap,
        targetCurrency: currencyInfo.id,
      });
      return {
        money: worth ? say(worth) : undefined,
        unread: !worth && asked.has(askedKey(id)),
      };
    };
  }, [
    activeValue,
    currencyInfo.id,
    currencyMap,
    hideValue,
    linkedNetworkId,
    loaded,
    values,
    valuesLoaded,
  ]);
}

export function useAccounts(params: IPickParams) {
  const { num, linkNetwork } = params;
  const { loaded, linkedNetworkId, deriveType, selectedAccount, reload } =
    useLoaded(params);
  const { focusedWallet, indexedAccountId, othersWalletAccountId } =
    selectedAccount;
  const moneyOf = useMoney({ num, loaded, linkedNetworkId });
  const [creation] = useIndexedAccountAddressCreationStateAtom();
  const [away] = useExternalWalletDisconnectedAccountIdsAtom();
  const [secrets] = useWalletLocalSecretEnvelopeStatusAtom();
  const creatingId = creation?.indexedAccountId;

  const groups = useMemo(() => {
    // An account of its own: watched, imported, or of a connected wallet.
    const otherOf = (account: IDBAccount) => ({
      account,
      avatarNetworkId: accountUtils.getAccountCompatibleNetwork({
        account,
        networkId: linkNetwork ? linkedNetworkId : account.createAtNetwork,
      }),
      address: account.address,
      noAddress: false,
      unreadable: getWalletLocalSecretEnvelopeIssueFromStatus(
        secrets,
        account.id,
      ),
      away: Boolean(
        accountUtils.isExternalAccount({ accountId: account.id }) &&
        away[account.id],
      ),
      creating: false,
      current: account.id === othersWalletAccountId,
    });
    const indexedOf = (indexedAccount: IDBIndexedAccount) => {
      const associate = indexedAccount.associateAccount;
      const detail = associate?.addressDetail;
      return {
        indexedAccount,
        avatarNetworkId: (linkNetwork && linkedNetworkId) || undefined,
        address: associate?.address || '',
        noAddress: Boolean(
          linkedNetworkId &&
          !associate?.address &&
          !(detail?.isValid && detail.normalizedAddress),
        ),
        creating: creatingId === indexedAccount.id,
        current: indexedAccount.id === indexedAccountId,
      };
    };
    return loaded?.flatMap((entry): IGroup[] => {
      const { wallet, parent, data } = entry;
      const others = accountUtils.isOthersWallet({ walletId: wallet.id });
      if (!data) {
        return [
          {
            id: wallet.id,
            name: wallet.name,
            wallet,
            parent,
            missing: Boolean(wallet.isMocked),
            failed: true,
            others,
            people: [],
          },
        ];
      }
      return (data.sectionData ?? []).map((section, index) => ({
        id: index ? `${wallet.id}:${index}` : wallet.id,
        name: others ? section.title || wallet.name : wallet.name,
        wallet,
        device: data.focusedWalletInfo?.device,
        parent,
        missing: Boolean(wallet.isMocked),
        others,
        section,
        people: section.data.map((item): IPerson => {
          const own = others
            ? otherOf(item as IDBAccount)
            : indexedOf(item as IDBIndexedAccount);
          const linkedAccountId = others
            ? item.id
            : (item as IDBIndexedAccount).associateAccount?.id;
          return {
            key: item.id,
            name: item.name,
            ...own,
            needsAddress: Boolean(linkNetwork && own.noAddress),
            ...moneyOf(item.id, linkedAccountId ?? '', entry),
          };
        }),
      }));
    });
  }, [
    away,
    creatingId,
    indexedAccountId,
    linkNetwork,
    linkedNetworkId,
    loaded,
    moneyOf,
    othersWalletAccountId,
    secrets,
  ]);

  // Said where a wallet has nothing on it.
  const { result: network } = usePromiseResult(
    async () =>
      linkedNetworkId
        ? serviceNetwork.getNetworkSafe({ networkId: linkedNetworkId })
        : undefined,
    [linkedNetworkId],
    { checkIsFocused: false },
  );
  return {
    groups,
    linkedNetworkId,
    networkName: network?.name,
    deriveType,
    // What the app does elsewhere still asks for another wallet to be shown through it.
    focusedWallet,
    // Reads them again, where one could not be.
    reload,
  };
}
