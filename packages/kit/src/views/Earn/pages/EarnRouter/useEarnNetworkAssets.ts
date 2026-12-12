import { useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import type {
  IEarnAssetContractBalance,
  IEarnAssetContractResolver,
} from '@onekeyhq/shared/types/earn/earnAssetSelect';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  collectLendingOffers,
  collectNetworkOffers,
} from '../../components/desktopHome/earnDesktopHome.utils';
import {
  useEarnDesktopMarkets,
  useEarnDesktopWalletHoldings,
} from '../../components/desktopHome/useEarnDesktopHomeData';
import { isEarnDesktopDesignPlatform } from '../../hooks/useEarnLayout';
import {
  getEarnAssetType,
  listAssetSelectNetworks,
  matchesAssetPickContract,
} from '../EarnAssetSelect/earnAssetSelect.utils';

import {
  getEarnContractBalance,
  listEarnNetworkIds,
  listPayTokens,
} from './earnRouter.utils';
import { readEarnAssetProtocols } from './readEarnAssetProtocols';
import {
  getProtocolTokenKey,
  matchEarnProtocolContracts,
  mergeEarnContractMatches,
  readEarnProtocolTokenAddresses,
} from './readEarnProtocolTokenAddresses';
import { resolveEarnAssetContracts } from './resolveEarnAssetContracts';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopLendingOffer,
} from '../../components/desktopHome/earnDesktopHome.utils';
import type {
  IEarnAssetPick,
  IEarnAssetSelectNetwork,
  IEarnAssetSelectToken,
  IEarnAssetSelectTokenNetwork,
} from '../EarnAssetSelect/earnAssetSelect.utils';

const NO_PROTOCOLS: IStakeProtocolListItem[] = [];
const NO_ASSETS: IEarnAvailableAsset[] = [];
const NO_TOKEN_ADDRESSES = new Map<string, string>();

export type IEarnNetworkAssets = {
  resolveContract?: IEarnAssetContractResolver;
  getContractBalance?: IEarnAssetContractBalance;
  catalogSettled?: boolean;
  hasCatalogError?: boolean;
  incompleteCatalogNetworks?: string[] | 'all';
  retryCatalog?: () => Promise<void>;
  // Every token Earn pays on, as the selector lists them: once each, with
  // its figures on each network it is offered on
  tokens: IEarnAssetSelectToken[];
  // What each pays, the best rate first, keyed by lowercased symbol: on the
  // one network asked for, else on every network
  offersBySymbol: Map<string, IEarnDesktopHoldOffer[]>;
  // Where the wallet holds each token, keyed by lowercased symbol: every
  // network it sits on, Earn's or not, the most valuable first, as Pay with
  // ranks them for its default
  heldNetworkIdsBySymbol: Map<string, string[]>;
  // The networks Earn pays on, those the wallet holds any of first: the
  // selector's network column
  networks: IEarnAssetSelectNetwork[];
  networkById: Map<string, IEarnAssetSelectNetwork>;
  stableSymbols: Set<string>;
  // The one network asked for
  networkName?: string;
  networkLogoURI?: string;
  isLoaded: boolean;
};

/** The network an offer takes deposits on */
export const getOfferNetworkId = (offer: IEarnDesktopHoldOffer) =>
  offer.kind === 'lending'
    ? offer.offer.market.networkId
    : offer.item.network.networkId;

export function matchesOfferAssetPick(
  offer: IEarnDesktopHoldOffer,
  pick?: IEarnAssetPick,
) {
  const networkId = getOfferNetworkId(offer);
  if (pick?.networkId && pick.networkId !== networkId) return false;
  if (pick?.kind !== 'token' || !pick.contractAddress) return true;
  if (pick.networkId !== networkId) return false;
  if (offer.kind === 'lending') {
    return matchesAssetPickContract(pick, networkId, offer.offer.tokenAddress);
  }
  return (
    offer.item.symbol?.toLowerCase() === pick.symbol.toLowerCase() &&
    Boolean(pick.protocolOfferKeys?.includes(offer.key))
  );
}

/** The network an offer takes deposits on, named, from the offer itself */
export const getOfferNetwork = (
  offer: IEarnDesktopHoldOffer,
): IEarnAssetSelectNetwork =>
  offer.kind === 'lending'
    ? {
        id: offer.offer.market.networkId,
        name: offer.offer.market.network.name,
        logoURI: offer.offer.market.network.logoURI,
      }
    : {
        id: offer.item.network.networkId,
        name: offer.item.network.name,
        logoURI: offer.item.network.logoURI,
      };

type IHeldOnNetwork = {
  amount: BigNumber;
  fiatValueUsd: BigNumber;
  name: string;
  logoURI: string;
};

/**
 * Everything Earn pays on, token by token: the full protocol list (one
 * request the Protocols page shares) and the lending markets' supply, with
 * what the wallet holds of each. Given a network, that network's alone; else
 * every network, each token once with its figures per network (11-05: Pay
 * with bridges what the wallet holds elsewhere). The deposit modal's
 * selector lists it, and comparing a kind of token reads its offers from it
 */
export function useEarnNetworkAssets({
  networkId,
  enabled = true,
}: {
  // Unset: every network
  networkId?: string;
  enabled?: boolean;
}): IEarnNetworkAssets {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = activeAccount.account?.id;
  const accountNetworkId = activeAccount.network?.id;
  const [{ availableAssetsByType = {} }] = useEarnAtom();
  const assets = useMemo(
    () =>
      Object.values(availableAssetsByType).flatMap((list) => list ?? NO_ASSETS),
    [availableAssetsByType],
  );

  // The full list in one answer; where the server can't give it, each token
  // Earn lists here is asked for, as the Protocols page falls back
  const assetSymbolsKey = useMemo(
    () =>
      Array.from(
        new Set(
          assets
            .filter((asset) =>
              asset.protocols.some(
                (item) => !networkId || item.networkId === networkId,
              ),
            )
            .map((asset) => asset.symbol),
        ),
      )
        .toSorted()
        .join(','),
    [assets, networkId],
  );
  const catalogScope = JSON.stringify([
    accountId,
    accountNetworkId,
    assetSymbolsKey,
  ]);
  const { result: catalog, run: retryProtocols } =
    usePromiseResult(async () => {
      if (!enabled) return undefined;
      const data = await readEarnAssetProtocols(
        assetSymbolsKey ? assetSymbolsKey.split(',') : [],
        accountId,
        accountNetworkId,
      );
      return { ...data, scope: catalogScope };
    }, [accountId, accountNetworkId, assetSymbolsKey, catalogScope, enabled]);
  const protocolResult = catalog?.scope === catalogScope ? catalog : undefined;
  const protocols = protocolResult?.items ?? NO_PROTOCOLS;
  // The contract each protocol takes, for the row's menu and an exact
  // contract search, as a lending market names its own
  const depositProtocols = useMemo(
    () =>
      protocols.filter(
        (item) =>
          item.symbol &&
          item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly,
      ),
    [protocols],
  );
  const [partialProtocolTokenAddresses, setPartialProtocolTokenAddresses] =
    useState<Map<string, string>>();
  const { result: settledProtocolTokenAddresses } = usePromiseResult(
    async () =>
      enabled && depositProtocols.length
        ? readEarnProtocolTokenAddresses(
            depositProtocols,
            setPartialProtocolTokenAddresses,
          )
        : NO_TOKEN_ADDRESSES,
    [depositProtocols, enabled],
  );
  const protocolTokenAddresses =
    settledProtocolTokenAddresses ??
    partialProtocolTokenAddresses ??
    NO_TOKEN_ADDRESSES;
  const {
    offerMarkets,
    marketList,
    isLoaded: isMarketsLoaded,
    hasListError,
    hasFailedReserves,
    retryList,
    retryFailedReserves,
  } = useEarnDesktopMarkets({
    isActive: enabled,
    useStrictDesktop: true,
  });
  const lendingOffers = useMemo(
    () => collectLendingOffers({ markets: offerMarkets }),
    [offerMarkets],
  );
  const { result: stableAssets } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceStaking.getAvailableAssets({
        type: EAvailableAssetsTypeEnum.StableCoins,
      }),
    [],
    { undefinedResultIfError: true },
  );
  const stableSymbols = useMemo(
    () =>
      new Set((stableAssets ?? []).map((asset) => asset.symbol.toUpperCase())),
    [stableAssets],
  );
  const { result: network } = usePromiseResult(
    async () =>
      networkId
        ? backgroundApiProxy.serviceNetwork.getNetworkSafe({ networkId })
        : undefined,
    [networkId],
  );
  // The wallet on the network, read fresh unless the home just did; across
  // networks, on every one Earn offers on, as the home reads it
  const refreshNetworkIds = useMemo(
    () =>
      networkId
        ? [networkId]
        : listEarnNetworkIds({
            assets,
            marketNetworkIds: marketList.map((market) => market.networkId),
          }),
    [assets, marketList, networkId],
  );
  const wallet = useEarnDesktopWalletHoldings({
    isActive: enabled,
    refreshNetworkIds,
  });
  const { hasError: walletHasError, refresh: refreshWallet } = wallet;
  const hasCatalogError = Boolean(
    protocolResult?.hasError ||
    hasListError ||
    hasFailedReserves ||
    walletHasError,
  );
  const incompleteCatalogNetworks = useMemo(() => {
    if (protocolResult?.hasError || hasListError) {
      return networkId ? [networkId] : ('all' as const);
    }
    // Only the strict market source (off native) can retry a market whose
    // reserves failed; without that retry, native keeps the short list
    if (!isEarnDesktopDesignPlatform()) return undefined;
    const missing = offerMarkets
      .filter((entry) => !entry.reserves)
      .map((entry) => entry.market.networkId)
      .filter((id) => !networkId || id === networkId);
    return missing.length ? [...new Set(missing)] : undefined;
  }, [hasListError, networkId, offerMarkets, protocolResult?.hasError]);
  const retryCatalog = useCallback(async () => {
    await Promise.all([
      protocolResult?.hasError ? retryProtocols() : undefined,
      hasListError ? retryList() : undefined,
      hasFailedReserves ? retryFailedReserves() : undefined,
      walletHasError ? refreshWallet() : undefined,
    ]);
  }, [
    hasFailedReserves,
    hasListError,
    protocolResult?.hasError,
    retryFailedReserves,
    retryList,
    retryProtocols,
    walletHasError,
    refreshWallet,
  ]);
  // What the wallet holds, by lowercased symbol, then network
  const held = useMemo(() => {
    const bySymbol = new Map<string, Map<string, IHeldOnNetwork>>();
    wallet.networkGroups.forEach((group) => {
      if (networkId && group.networkId !== networkId) {
        return;
      }
      listPayTokens({ group, depositSymbol: '' }).forEach((item) => {
        const key = item.token.symbol.toLowerCase();
        const byNetwork =
          bySymbol.get(key) ?? new Map<string, IHeldOnNetwork>();
        const kept = byNetwork.get(group.networkId);
        byNetwork.set(group.networkId, {
          amount: (kept?.amount ?? new BigNumber(0)).plus(item.amount),
          fiatValueUsd: (kept?.fiatValueUsd ?? new BigNumber(0)).plus(
            item.fiatValueUsd,
          ),
          name: kept?.name || item.token.name,
          logoURI: kept?.logoURI || item.token.logoURI || '',
        });
        bySymbol.set(key, byNetwork);
      });
    });
    return bySymbol;
  }, [networkId, wallet.networkGroups]);

  // Every network: the ones the wallet has an account on, as the home's
  // rows count a token's best rate (an EVM-only wallet gets no Solana offer
  // it can't deposit in), so the window's pick is the row's
  const { accountNetworkIds, isLoaded: isWalletLoaded } = wallet;
  return useMemo(() => {
    const accountScope =
      !networkId && accountNetworkIds.length
        ? new Set(accountNetworkIds)
        : undefined;
    const isInScope = (id: string) =>
      (!networkId || id === networkId) &&
      (!accountScope || accountScope.has(id));
    // A withdraw-only protocol (Lido, Babylon) takes no deposits, as the
    // Earn table's and the tiles' window offers leave it out
    const inScope = protocols.filter(
      (item) =>
        item.symbol &&
        item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly &&
        isInScope(item.network.networkId),
    );
    // Each symbol's protocol rows, then the networks they are on
    const protocolsBySymbol = new Map<string, IStakeProtocolListItem[]>();
    inScope.forEach((item) => {
      const key = (item.symbol ?? '').toLowerCase();
      protocolsBySymbol.set(key, [...(protocolsBySymbol.get(key) ?? []), item]);
    });
    const lendingInScope = new Map<string, IEarnDesktopLendingOffer[]>();
    lendingOffers.forEach((offers, key) => {
      const kept = offers.filter((offer) => isInScope(offer.market.networkId));
      if (kept.length) {
        lendingInScope.set(key, kept);
      }
    });
    const symbols = new Set<string>([
      ...protocolsBySymbol.keys(),
      ...lendingInScope.keys(),
    ]);
    const assetBySymbol = new Map(
      assets.map((asset) => [asset.symbol.toLowerCase(), asset]),
    );
    const offersBySymbol = new Map<string, IEarnDesktopHoldOffer[]>();
    const tokens: IEarnAssetSelectToken[] = [];
    symbols.forEach((key) => {
      const symbolProtocols = protocolsBySymbol.get(key) ?? [];
      const lending = lendingInScope.get(key) ?? [];
      const networkIds = new Set<string>([
        ...symbolProtocols.map((item) => item.network.networkId),
        ...lending.map((offer) => offer.market.networkId),
      ]);
      const offers: IEarnDesktopHoldOffer[] = [];
      const networks: IEarnAssetSelectTokenNetwork[] = [];
      const inWallet = held.get(key);
      const addresses: IEarnAssetSelectToken['addresses'] = [];
      networkIds.forEach((id) => {
        const onNetwork = collectNetworkOffers({
          networkId: id,
          protocols: symbolProtocols,
          lendingOffers: lending,
        });
        if (!onNetwork.length) {
          return;
        }
        offers.push(...onNetwork);
        const named = getOfferNetwork(onNetwork[0]);
        const heldHere = inWallet?.get(id);
        networks.push({
          ...named,
          rate: onNetwork[0].apr,
          balance: heldHere?.amount.gt(0)
            ? heldHere.amount.toFixed()
            : undefined,
          fiatValue: heldHere?.fiatValueUsd.gt(0)
            ? heldHere.fiatValueUsd.toNumber()
            : undefined,
        });
        // A wallet may hold a namesake. Only an offer's own token (a market's
        // reserve, a protocol's configured token) can bind an exact contract
        // search to a deposit offer.
        const seenAddresses = new Set<string>();
        onNetwork.forEach((offer) => {
          const address =
            offer.kind === 'lending'
              ? offer.offer.tokenAddress
              : protocolTokenAddresses.get(getProtocolTokenKey(offer.item));
          if (!address) return;
          const keyAddress = normalizeTokenContractAddress({
            networkId: id,
            contractAddress: address,
          });
          // collectNetworkOffers is sorted by descending APR.
          if (keyAddress && !seenAddresses.has(keyAddress)) {
            seenAddresses.add(keyAddress);
            addresses.push({ networkId: id, address, rate: offer.apr });
          }
        });
      });
      if (!offers.length) {
        return;
      }
      offers.sort((a, b) => b.apr - a.apr);
      offersBySymbol.set(key, offers);
      const asset = assetBySymbol.get(key);
      const anyHeld = inWallet ? [...inWallet.values()][0] : undefined;
      const symbol =
        symbolProtocols[0]?.symbol ??
        lending[0]?.symbol ??
        asset?.symbol ??
        key.toUpperCase();
      // The wallet's total on every network it holds it on, an offer there
      // or not, as the home's row counts it: Earn bridges it from any of
      // them (11-05). On one network, held is that network's alone
      let balance = new BigNumber(0);
      let fiatValue = 0;
      inWallet?.forEach((item) => {
        if (item.amount.gt(0)) {
          balance = balance.plus(item.amount);
        }
        if (item.fiatValueUsd.gt(0)) {
          fiatValue += item.fiatValueUsd.toNumber();
        }
      });
      tokens.push({
        symbol,
        name: anyHeld?.name || lending[0]?.tokenName || asset?.name || symbol,
        logoURI:
          anyHeld?.logoURI || asset?.logoURI || lending[0]?.logoURI || '',
        type: getEarnAssetType(symbol, stableSymbols),
        networks: networks.toSorted((a, b) => (b.rate ?? 0) - (a.rate ?? 0)),
        addresses,
        rate: offers[0]?.apr,
        balance: balance.gt(0) ? balance.toFixed() : undefined,
        fiatValue: fiatValue > 0 ? fiatValue : undefined,
      });
    });
    const networks = listAssetSelectNetworks(tokens);
    const heldNetworkIdsBySymbol = new Map<string, string[]>();
    held.forEach((byNetwork, key) => {
      const ids = Array.from(byNetwork)
        .filter(([, item]) => item.amount.gt(0))
        .toSorted(
          (a, b) => b[1].fiatValueUsd.comparedTo(a[1].fiatValueUsd) ?? 0,
        )
        .map(([id]) => id);
      if (ids.length) {
        heldNetworkIdsBySymbol.set(key, ids);
      }
    });
    return {
      tokens,
      hasCatalogError,
      incompleteCatalogNetworks,
      catalogSettled:
        protocols !== NO_PROTOCOLS &&
        (isMarketsLoaded || hasListError) &&
        (Boolean(networkId) || isWalletLoaded || wallet.hasError),
      getContractBalance: (id: string, address: string) =>
        getEarnContractBalance(wallet.networkGroups, id, address),
      retryCatalog,
      resolveContract: async (
        address: string,
        selectedNetworkId: string | undefined,
        signal: AbortSignal,
      ) => {
        const resolved = await resolveEarnAssetContracts({
          address,
          selectedNetworkId,
          signal,
          offersBySymbol,
          holdings: wallet.networkGroups,
        });
        // A configured token binds its protocol offers, as the list's own
        // contract does, even when their details can't be read
        return {
          ...resolved,
          matches: mergeEarnContractMatches(
            resolved.matches,
            matchEarnProtocolContracts({
              address,
              selectedNetworkId,
              offersBySymbol,
              tokenAddresses: protocolTokenAddresses,
            }),
          ),
        };
      },
      offersBySymbol,
      heldNetworkIdsBySymbol,
      networks,
      networkById: new Map(networks.map((item) => [item.id, item])),
      stableSymbols,
      networkName: network?.name,
      networkLogoURI: network?.logoURI,
      // Across networks, once the wallet says which networks it has
      isLoaded:
        protocols !== NO_PROTOCOLS &&
        isMarketsLoaded &&
        (Boolean(networkId) || isWalletLoaded),
    };
  }, [
    accountNetworkIds,
    assets,
    held,
    wallet.networkGroups,
    incompleteCatalogNetworks,
    hasCatalogError,
    hasListError,
    wallet.hasError,
    retryCatalog,
    isMarketsLoaded,
    isWalletLoaded,
    lendingOffers,
    network,
    networkId,
    protocolTokenAddresses,
    protocols,
    stableSymbols,
  ]);
}
