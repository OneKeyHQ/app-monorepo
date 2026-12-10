import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import BigNumber from 'bignumber.js';

import { Dialog } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useEarnAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

import { useEarnDesktopWalletHoldings } from '../../components/desktopHome/useEarnDesktopHomeData';
import { isEarnOwnerGuardedAccount } from '../../hooks/earnOwnerGuard';

import {
  canFundEarnDepositOnNetwork,
  canPayEarnDepositWithOtherTokens,
  filterPayTokensBySwapNetworks,
  listEarnNetworkIds,
  listPayTokens,
  listPayTokensAcrossNetworks,
  matchesEarnDepositToken,
  mergePickedPayTokens,
  parsePickedPayTokenKey,
  pickDefaultPayToken,
  pickDefaultPayTokenAcrossNetworks,
  withPickedTokenDetails,
} from './earnRouter.utils';

import type {
  IEarnDepositFunding,
  IEarnRouterPayToken,
} from './earnRouter.utils';
import type { IntlShape } from 'react-intl';

// Tokens picked in Pay with's picker that the wallet's list lacks (none
// held, or one Pay with's own list leaves out), by network: a form drawn
// again (another protocol, the details page's tabs) still finds the pick
const pickedPayTokens = new Map<string, Map<string, IEarnRouterPayToken[]>>();
const pickedPayTokenListeners = new Set<() => void>();
const NO_PICKED_PAY_TOKENS: IEarnRouterPayToken[] = [];
const pickedPayTokenRefreshes = new WeakMap<IEarnRouterPayToken, symbol>();

// Swap's networks, which decide what a bridge can bring across networks:
// kept for the next form, read again as each one opens
let payWithSwapNetworks: ISwapNetwork[] | undefined;
let payWithSwapNetworksRead: Promise<ISwapNetwork[] | undefined> | undefined;

function readPayWithSwapNetworks() {
  if (!payWithSwapNetworksRead) {
    payWithSwapNetworksRead = backgroundApiProxy.serviceSwap
      .fetchSwapNetworks({ autoHandleError: false })
      .then((networks) => {
        payWithSwapNetworks = networks;
        return networks;
      })
      .catch(() => payWithSwapNetworks)
      .finally(() => {
        payWithSwapNetworksRead = undefined;
      });
  }
  return payWithSwapNetworksRead;
}

export type IPickedPayOwner = {
  token: string;
  revision: string;
  isCurrent: () => boolean;
  verifyCurrent: () => Promise<boolean>;
  subscribe: (listener: () => void) => () => void;
};

const ownerKey = (owner: IPickedPayOwner | undefined, pickerOwnerKey: string) =>
  owner
    ? `external:${owner.token}`
    : pickerOwnerKey && `internal:${pickerOwnerKey}`;

export function rememberPickedPayToken(
  networkId: string,
  item: IEarnRouterPayToken,
  expectedItem?: IEarnRouterPayToken,
  owner?: IPickedPayOwner,
  pickerOwnerKey = item.accountId ?? '',
) {
  const keyParts = parsePickedPayTokenKey(item.key);
  if (
    !item.accountId ||
    item.networkId !== networkId ||
    keyParts?.accountId !== item.accountId ||
    keyParts.networkId !== networkId ||
    (owner && !owner.isCurrent())
  ) {
    return false;
  }
  const key = ownerKey(owner, pickerOwnerKey);
  if (!key) return false;
  const networks =
    pickedPayTokens.get(key) ?? new Map<string, IEarnRouterPayToken[]>();
  const picks = networks.get(networkId) ?? NO_PICKED_PAY_TOKENS;
  if (expectedItem && !picks.includes(expectedItem)) return false;
  const others = picks.filter((picked) => picked.key !== item.key);
  networks.set(networkId, [...others, item]);
  pickedPayTokens.set(key, networks);
  pickedPayTokenListeners.forEach((listener) => listener());
  return true;
}

export function rememberPickedPayTokenIfMissing(
  networkId: string,
  item: IEarnRouterPayToken,
  owner?: IPickedPayOwner,
  pickerOwnerKey = item.accountId ?? '',
) {
  if (owner && !owner.isCurrent()) return;
  if (
    pickedPayTokens
      .get(ownerKey(owner, pickerOwnerKey))
      ?.get(networkId)
      ?.some((pick) => pick.key === item.key)
  ) {
    return;
  }
  rememberPickedPayToken(networkId, item, undefined, owner, pickerOwnerKey);
}

// A pick carries what the picker had: a popular token chip has no price, and
// the list may be in another currency. Its balance and price in USD are read
// once picked, and the pick takes them when it is still there
export async function refreshPickedPayToken({
  accountId,
  networkId,
  item,
  owner,
  pickerOwnerKey = item.accountId ?? '',
}: {
  accountId: string;
  networkId: string;
  item: IEarnRouterPayToken;
  owner?: IPickedPayOwner;
  pickerOwnerKey?: string;
}) {
  if (
    item.isHoldingFallback ||
    !accountId ||
    item.accountId !== accountId ||
    item.networkId !== networkId
  ) {
    return;
  }
  const request = Symbol('picked pay token refresh');
  pickedPayTokenRefreshes.set(item, request);
  try {
    if (
      owner &&
      (!owner.isCurrent() ||
        !(await owner.verifyCurrent()) ||
        !owner.isCurrent())
    )
      return;
    const accountAddress =
      await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
    if (owner && !owner.isCurrent()) return;
    if (!accountAddress) return;
    const details = await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
      networkId,
      accountAddress,
      accountId,
      contractAddress: item.token.address,
      currency: USD_CURRENCY_ID,
    });
    const detail = details?.[0];
    if (
      owner &&
      (!owner.isCurrent() ||
        !(await owner.verifyCurrent()) ||
        !owner.isCurrent())
    )
      return;
    if (detail && pickedPayTokenRefreshes.get(item) === request) {
      rememberPickedPayToken(
        networkId,
        withPickedTokenDetails(item, detail),
        item,
        owner,
        pickerOwnerKey,
      );
    }
  } catch {
    // The pick keeps what the picker showed
  }
}

function subscribePickedPayTokens(listener: () => void) {
  pickedPayTokenListeners.add(listener);
  return () => {
    pickedPayTokenListeners.delete(listener);
  };
}

// Every network's picks, one list kept until a pick changes, for a Pay with
// that bridges
let everyNetworkPicksVersion = 0;
const everyNetworkPicks = new Map<
  string,
  { version: number; items: IEarnRouterPayToken[] }
>();
// Added first, so the list is stale before any view reads it again
pickedPayTokenListeners.add(() => {
  everyNetworkPicksVersion += 1;
});
function readEveryNetworkPicks(key: string) {
  const cached = everyNetworkPicks.get(key);
  if (cached?.version !== everyNetworkPicksVersion) {
    const all = [...(pickedPayTokens.get(key)?.values() ?? [])].flat();
    const items = all.length ? all : NO_PICKED_PAY_TOKENS;
    everyNetworkPicks.set(key, { version: everyNetworkPicksVersion, items });
    return items;
  }
  return cached.items;
}

// One network's picks, or every network's (`networkId` unset)
function usePickedPayTokens(key?: string, networkId?: string) {
  return useSyncExternalStore(subscribePickedPayTokens, () => {
    if (!key) return NO_PICKED_PAY_TOKENS;
    if (networkId)
      return pickedPayTokens.get(key)?.get(networkId) ?? NO_PICKED_PAY_TOKENS;
    return readEveryNetworkPicks(key);
  });
}

// The wallet's tokens on the deposit's network, for Pay with, and the picks
// they lack. Across networks, every network's (11-05: a token elsewhere is
// bridged to the deposit's network first)
export function usePayTokens({
  accountId,
  indexedAccountId,
  networkId,
  depositSymbol,
  depositToken,
  zapInputs,
  supportsSwapFunding,
  enabled = true,
  acrossNetworks = false,
  payOnDepositNetwork = false,
}: {
  accountId: string;
  indexedAccountId?: string;
  networkId: string;
  depositSymbol: string;
  depositToken?: IEarnDepositFunding['depositToken'];
  // The tokens the provider takes in itself (Pendle, native staking)
  zapInputs?: IEarnDepositFunding['zapInputs'];
  // False where the protocol runs the stake itself: no swap funds it
  supportsSwapFunding?: boolean;
  enabled?: boolean;
  acrossNetworks?: boolean;
  // The Earn deposit window (12-10): Pay with takes only what completes on
  // the deposit's network; every network's holdings stay the ways row's
  // sources (sourceTokens), bridged over as a step of their own
  payOnDepositNetwork?: boolean;
}) {
  const [{ availableAssetsByType = {} }] = useEarnAtom();
  // Fetched again after the cache: the deposit's network; across networks,
  // every one Earn offers on, as the home fetches them, and the ones a
  // bridge paid from, whose balances it moved
  const [paidFromNetworkIds, setPaidFromNetworkIds] = useState<string[]>([]);
  const refreshNetworkIds = useMemo(
    () =>
      acrossNetworks
        ? listEarnNetworkIds({
            assets: Object.values(availableAssetsByType).flatMap(
              (list) => list ?? [],
            ),
            alsoNetworkIds: [networkId, ...paidFromNetworkIds],
          })
        : [networkId],
    [acrossNetworks, availableAssetsByType, networkId, paidFromNetworkIds],
  );
  const payableSymbols = useMemo(
    () =>
      new Set(
        Object.values(availableAssetsByType).flatMap((assets) =>
          (assets ?? []).map((asset) => asset.symbol.toLowerCase()),
        ),
      ),
    [availableAssetsByType],
  );
  const wallet = useEarnDesktopWalletHoldings({
    isActive: enabled,
    refreshNetworkIds,
  });
  const [swapNetworks, setSwapNetworks] = useState(() => payWithSwapNetworks);
  useEffect(() => {
    if (!acrossNetworks || !enabled) return undefined;
    let active = true;
    void readPayWithSwapNetworks().then((networks) => {
      if (active && networks) setSwapNetworks(networks);
    });
    return () => {
      active = false;
    };
  }, [acrossNetworks, enabled]);
  const isExternalOwner =
    wallet.isExternalOwner || isEarnOwnerGuardedAccount(accountId);
  const ownerMatchesForm =
    !isExternalOwner ||
    (wallet.isExternalOwner && wallet.ownerAccountId === accountId);
  const owner = useMemo<IPickedPayOwner | undefined>(
    () =>
      isExternalOwner && ownerMatchesForm && wallet.ownerToken
        ? {
            token: wallet.ownerToken,
            revision: wallet.ownerRevision,
            isCurrent: wallet.isOwnerCurrent,
            verifyCurrent: wallet.verifyOwnerCurrent,
            subscribe: wallet.subscribeOwner,
          }
        : undefined,
    [
      isExternalOwner,
      ownerMatchesForm,
      wallet.ownerToken,
      wallet.ownerRevision,
      wallet.isOwnerCurrent,
      wallet.verifyOwnerCurrent,
      wallet.subscribeOwner,
    ],
  );
  const pickerOwnerKey = isExternalOwner ? '' : indexedAccountId || accountId;
  const picksKey = ownerKey(owner, pickerOwnerKey);
  const group = useMemo(
    () =>
      ownerMatchesForm
        ? wallet.networkGroups.find((item) => item.networkId === networkId)
        : undefined,
    [networkId, ownerMatchesForm, wallet.networkGroups],
  );
  const sourceTokens = useMemo(() => {
    if (!ownerMatchesForm) return NO_PICKED_PAY_TOKENS;
    // Before Earn's lists are in, nothing is filtered out
    const payable = payableSymbols.size ? payableSymbols : undefined;
    return acrossNetworks
      ? filterPayTokensBySwapNetworks({
          tokens: listPayTokensAcrossNetworks({
            groups: wallet.networkGroups,
            depositSymbol,
            depositNetworkId: networkId,
            payableSymbols: payable,
            depositToken,
          }),
          depositNetworkId: networkId,
          swapNetworks,
        })
      : listPayTokens({
          group,
          depositSymbol,
          depositNetworkId: networkId,
          payableSymbols: payable,
          depositToken,
        });
  }, [
    acrossNetworks,
    depositSymbol,
    depositToken,
    group,
    networkId,
    ownerMatchesForm,
    payableSymbols,
    swapNetworks,
    wallet.networkGroups,
  ]);
  // What pays on the deposit's own network, which Pay with starts on before
  // any bridge (EARN-01)
  const funding = useMemo<IEarnDepositFunding>(
    () => ({
      depositNetworkId: networkId,
      depositToken,
      zapInputs,
      supportsSwapFunding,
    }),
    [depositToken, networkId, supportsSwapFunding, zapInputs],
  );
  const isPayAcrossNetworks = acrossNetworks && !payOnDepositNetwork;
  const canPickOtherTokens = useMemo(
    () => canPayEarnDepositWithOtherTokens(funding),
    [funding],
  );
  const heldTokens = useMemo(
    () =>
      payOnDepositNetwork
        ? sourceTokens.filter(
            (item) =>
              item.networkId === networkId &&
              (item.isDepositToken ||
                canFundEarnDepositOnNetwork(item, funding)),
          )
        : sourceTokens,
    [funding, networkId, payOnDepositNetwork, sourceTokens],
  );
  const picked = usePickedPayTokens(
    picksKey,
    isPayAcrossNetworks ? undefined : networkId,
  );
  const tokens = useMemo(
    () =>
      mergePickedPayTokens(
        heldTokens,
        picked.map((item) => {
          const isDepositToken = matchesEarnDepositToken(
            item.token,
            item.networkId,
            depositToken,
            networkId,
          );
          return item.isDepositToken === isDepositToken
            ? item
            : { ...item, isDepositToken };
        }),
      ),
    [heldTokens, picked, depositToken, networkId],
  );
  const defaultToken = useMemo(
    () =>
      isPayAcrossNetworks
        ? pickDefaultPayTokenAcrossNetworks(heldTokens, depositSymbol, funding)
        : pickDefaultPayToken(heldTokens),
    [depositSymbol, funding, heldTokens, isPayAcrossNetworks],
  );
  // The wallet holds nothing at all on the network, of any token; across
  // networks, nothing anywhere
  const emptyGroups = acrossNetworks
    ? wallet.networkGroups
    : [group].filter(Boolean);
  const isNetworkEmpty =
    ownerMatchesForm &&
    wallet.isLoaded &&
    !emptyGroups.some((item) =>
      (item?.tokens ?? []).some((token) =>
        new BigNumber(item?.map[token.$key]?.balanceParsed ?? 0).gt(0),
      ),
    );
  // After a transaction: the wallet's balances, and the picks' own, which
  // the wallet's list doesn't carry
  const { accounts, refresh: refreshWallet } = wallet;
  const refresh = useCallback(
    async (
      alsoNetworkIds?: string[],
      verifiedSource?: { accountId: string; networkId: string },
    ) => {
      if (!ownerMatchesForm) return;
      if (isExternalOwner && !owner) {
        await refreshWallet();
        return;
      }
      if (owner && !owner.isCurrent()) return;
      // A bridge's own network, fetched along with the deposit's from now on
      const extra = Array.isArray(alsoNetworkIds)
        ? alsoNetworkIds.filter((id) => id && id !== networkId)
        : [];
      if (acrossNetworks && extra.length) {
        setPaidFromNetworkIds((prev) => {
          const next = [...new Set([...prev, ...extra])];
          return next.length === prev.length ? prev : next;
        });
      }
      const networks = pickedPayTokens.get(picksKey ?? '');
      const picks = acrossNetworks
        ? [...(networks?.values() ?? [])].flat()
        : (networks?.get(networkId) ?? []);
      const refreshes = picks.flatMap((item) => {
        const pickNetworkId = item.networkId;
        const pickAccountId = item.accountId;
        if (!pickAccountId) return [];
        const isInWallet =
          (pickNetworkId === networkId && pickAccountId === accountId) ||
          (verifiedSource?.networkId === pickNetworkId &&
            verifiedSource.accountId === pickAccountId) ||
          accounts.some(
            (account) =>
              account.networkId === pickNetworkId &&
              account.accountId === pickAccountId,
          );
        return isInWallet
          ? [
              refreshPickedPayToken({
                accountId: pickAccountId,
                networkId: pickNetworkId,
                item,
                owner,
                pickerOwnerKey,
              }),
            ]
          : [];
      });
      await Promise.all([refreshWallet(), ...refreshes]);
    },
    [
      accountId,
      accounts,
      acrossNetworks,
      networkId,
      owner,
      ownerMatchesForm,
      pickerOwnerKey,
      picksKey,
      refreshWallet,
      isExternalOwner,
    ],
  );
  return {
    // The wallet's, then the picks
    tokens,
    heldTokens,
    // Every network's, for the ways row: heldTokens unless Pay with stays on
    // the deposit's network
    sourceTokens,
    // False where the deposit's own token is the only one that pays
    canPickOtherTokens,
    defaultToken,
    // What pays on the deposit's network: a preferred token's own start
    // ranks by it too (pickDefaultPayTokenAcrossNetworks)
    funding,
    isLoaded: ownerMatchesForm && wallet.isLoaded,
    hasError: ownerMatchesForm && wallet.hasError,
    isExternalOwner,
    owner,
    pickerOwnerKey,
    isNetworkEmpty,
    refresh,
  };
}

// Pay with's token chip, which opens the picker
export const PAY_WITH_TRIGGER_TEST_ID = 'earn-pay-with-trigger';

// The swap has settled, but its proceeds cannot be attributed safely. The
// user may finish tracking it and enter a separate deposit from their wallet.
// A swap reported failed is titled so, as Swap history shows it
export function showUnquantifiedSwap(
  intl: IntlShape,
  isCurrent: () => boolean,
  finish: () => Promise<void>,
  { reportedFailed }: { reportedFailed?: boolean } = {},
) {
  if (!isCurrent()) return;
  Dialog.show({
    title: intl.formatMessage({
      id: reportedFailed
        ? ETranslations.swap_page_toast_swap_failed
        : ETranslations.swap_page_toast_swap_successful,
    }),
    description: [
      intl.formatMessage({
        id: ETranslations.buy_order_amount_received__title,
      }),
      intl.formatMessage({ id: ETranslations.global_unknown }),
    ].join(' · '),
    onConfirmText: intl.formatMessage({ id: ETranslations.global_done }),
    onConfirm: async () => {
      if (isCurrent()) await finish();
    },
  });
}
