import { useCallback, useEffect, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { ArbitrumUSDC } from '@onekeyhq/shared/src/consts/addresses';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import type {
  IEarnAssetContractBalance,
  IEarnAssetContractResolver,
} from '@onekeyhq/shared/types/earn/earnAssetSelect';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

import {
  collectLendingOffers,
  collectNetworkOffers,
} from '../../components/desktopHome/earnDesktopHome.utils';
import { useDesktopCatalog } from '../../components/desktopHome/useDesktopCatalog';
import {
  useEarnDesktopMarkets,
  useEarnDesktopWalletHoldings,
} from '../../components/desktopHome/useEarnDesktopHomeData';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '../../hooks/useEarnLayout';
import {
  buildUSDaiStrategyOfferKey,
  filterUSDaiOtherStrategyProtocols,
} from '../../utils/usdAiOtherStrategy';
import {
  getEarnAssetType,
  listAssetSelectNetworks,
  matchesAssetPickContract,
} from '../EarnAssetSelect/earnAssetSelect.utils';

import {
  compareCatalogOfferRates,
  groupCatalogDeposits,
} from './earnCatalogAssets';
import {
  createEarnDefaultPaySymbolResolver,
  getEarnContractBalance,
  listEarnNetworkIds,
  listPayTokens,
} from './earnRouter.utils';
import {
  getCachedPayWithSwapNetworks,
  readPayWithSwapNetworks,
} from './EarnRouterPayWith';
import { readEarnAssetProtocols } from './readEarnAssetProtocols';
import {
  getProtocolTokenKey,
  matchEarnProtocolContracts,
  mergeEarnContractMatches,
  readEarnProtocolTokenAddresses,
} from './readEarnProtocolTokenAddresses';
import { resolveEarnAssetContracts } from './resolveEarnAssetContracts';

import type { IEarnDefaultPaySymbolResolver } from './earnRouter.utils';
import type { IDesktopCatalogRow } from '../../components/desktopHome/desktopCatalog';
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

export { getCatalogClassHint } from './earnCatalogAssets';

const NO_PROTOCOLS: IStakeProtocolListItem[] = [];
const NO_ASSETS: IEarnAvailableAsset[] = [];
const NO_TOKEN_ADDRESSES = new Map<string, string>();

export type IEarnNetworkAssets = {
  resolveContract?: IEarnAssetContractResolver;
  getContractBalance?: IEarnAssetContractBalance;
  catalogRows?: IDesktopCatalogRow[];
  // A holding's candidates can include chains the selected wallet cannot use.
  catalogAccountNetworks?: ReadonlySet<string>;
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
  heldFiatBySymbol?: Map<string, Map<string, number>>;
  payableSymbols?: ReadonlySet<string>;
  resolveDefaultPaySymbol?: IEarnDefaultPaySymbolResolver;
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
  if (pick?.kind !== 'token') return true;
  if (
    pick.assetId &&
    offer.catalogAsset &&
    pick.assetId !== offer.catalogAsset.assetId
  )
    return false;
  if (!pick.contractAddress) return true;
  if (pick.networkId !== networkId) return false;
  if (offer.strategyKind === 'usdai-usdc') {
    return matchesAssetPickContract(pick, networkId, ArbitrumUSDC);
  }
  if (offer.catalogOffer) {
    return matchesAssetPickContract(
      pick,
      networkId,
      offer.catalogOffer.token.address,
    );
  }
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
  maxTokenFiatUsd: BigNumber;
  name: string;
  logoURI: string;
};

/**
 * The deposit selector and category comparison share the desktop catalog.
 * Narrow layouts keep their existing protocol and market sources.
 */
export function useEarnNetworkAssets({
  networkId,
  enabled = true,
}: {
  // Unset: every network
  networkId?: string;
  enabled?: boolean;
}): IEarnNetworkAssets {
  const desktop = useIsEarnDesktopDesign();
  const legacyEnabled = enabled && !desktop;
  const {
    rows,
    isLoading: catalogLoading,
    failed: catalogFailed,
    retry: retryDesktop,
  } = useDesktopCatalog({ enabled: enabled && desktop });
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = activeAccount.account?.id;
  const accountNetworkId = activeAccount.network?.id;
  const [{ availableAssetsByType = {} }] = useEarnAtom();
  const payableSymbols = useMemo(
    () =>
      new Set(
        Object.values(availableAssetsByType).flatMap((list) =>
          (list ?? []).map((asset) => asset.symbol.toLowerCase()),
        ),
      ),
    [availableAssetsByType],
  );
  const [swapNetworks, setSwapNetworks] = useState<ISwapNetwork[] | undefined>(
    () =>
      typeof getCachedPayWithSwapNetworks === 'function'
        ? getCachedPayWithSwapNetworks()
        : undefined,
  );
  useEffect(() => {
    if (!enabled || networkId || typeof readPayWithSwapNetworks !== 'function')
      return undefined;
    let active = true;
    void readPayWithSwapNetworks().then((networks) => {
      if (active && networks) setSwapNetworks(networks);
    });
    return () => {
      active = false;
    };
  }, [enabled, networkId]);
  const assets = useMemo(
    () =>
      desktop
        ? rows.map((row) => row.asset)
        : Object.values(availableAssetsByType).flatMap(
            (list) => list ?? NO_ASSETS,
          ),
    [availableAssetsByType, desktop, rows],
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
      if (!legacyEnabled) return undefined;
      const data = await readEarnAssetProtocols(
        assetSymbolsKey ? assetSymbolsKey.split(',') : [],
        accountId,
        accountNetworkId,
      );
      return { ...data, scope: catalogScope };
    }, [
      accountId,
      accountNetworkId,
      assetSymbolsKey,
      catalogScope,
      legacyEnabled,
    ]);
  const protocolResult =
    legacyEnabled && catalog?.scope === catalogScope ? catalog : undefined;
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
  const { result: protocolTokenAddresses = NO_TOKEN_ADDRESSES } =
    usePromiseResult(
      async () =>
        legacyEnabled && depositProtocols.length
          ? readEarnProtocolTokenAddresses(depositProtocols)
          : NO_TOKEN_ADDRESSES,
      [depositProtocols, legacyEnabled],
    );
  const {
    offerMarkets,
    marketList,
    isLoaded: isMarketsLoaded,
    hasListError,
    hasFailedReserves,
    retryList,
    retryFailedReserves,
  } = useEarnDesktopMarkets({
    enabled: legacyEnabled,
    isActive: legacyEnabled,
    useStrictDesktop: true,
  });
  const lendingOffers = useMemo(
    () =>
      desktop ? undefined : collectLendingOffers({ markets: offerMarkets }),
    [desktop, offerMarkets],
  );
  const { result: stableAssets } = usePromiseResult(
    async () =>
      legacyEnabled
        ? backgroundApiProxy.serviceStaking.getAvailableAssets({
            type: EAvailableAssetsTypeEnum.StableCoins,
          })
        : undefined,
    [legacyEnabled],
    { undefinedResultIfError: true },
  );
  const stableSymbols = useMemo(
    () =>
      new Set(
        desktop
          ? rows
              .filter((row) => row.item.category === 'stable')
              .map((row) => row.item.symbol.toUpperCase())
          : (stableAssets ?? []).map((asset) => asset.symbol.toUpperCase()),
      ),
    [desktop, rows, stableAssets],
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
            marketNetworkIds: desktop
              ? []
              : marketList.map((market) => market.networkId),
          }),
    [assets, desktop, marketList, networkId],
  );
  const wallet = useEarnDesktopWalletHoldings({
    isActive: enabled,
    refreshNetworkIds,
    isPaySource: !networkId
      ? (group) =>
          (!swapNetworks?.length ||
            swapNetworks.some(
              (net) =>
                net.networkId === group.networkId && net.supportCrossChainSwap,
            )) &&
          listPayTokens({
            group,
            depositSymbol: '',
            payableSymbols: payableSymbols.size ? payableSymbols : undefined,
          }).length > 0
      : undefined,
  });
  const { hasError: walletHasError, refresh: refreshWallet } = wallet;
  const hasCatalogError = Boolean(
    walletHasError ||
    (desktop
      ? catalogFailed
      : protocolResult?.hasError || hasListError || hasFailedReserves),
  );
  const incompleteCatalogNetworks = useMemo(() => {
    if (desktop ? catalogFailed : protocolResult?.hasError || hasListError) {
      return networkId ? [networkId] : ('all' as const);
    }
    // Only the strict market source (off native) can retry a market whose
    // reserves failed; without that retry, native keeps the short list
    if (desktop || !isEarnDesktopDesignPlatform()) return undefined;
    const missing = offerMarkets
      .filter((entry) => !entry.reserves)
      .map((entry) => entry.market.networkId)
      .filter((id) => !networkId || id === networkId);
    return missing.length ? [...new Set(missing)] : undefined;
  }, [
    catalogFailed,
    desktop,
    hasListError,
    networkId,
    offerMarkets,
    protocolResult?.hasError,
  ]);
  const retryCatalog = useCallback(async () => {
    await Promise.all([
      desktop && catalogFailed ? retryDesktop() : undefined,
      protocolResult?.hasError ? retryProtocols() : undefined,
      !desktop && hasListError ? retryList() : undefined,
      !desktop && hasFailedReserves ? retryFailedReserves() : undefined,
      walletHasError ? refreshWallet() : undefined,
    ]);
  }, [
    desktop,
    catalogFailed,
    retryDesktop,
    hasFailedReserves,
    hasListError,
    protocolResult?.hasError,
    retryFailedReserves,
    retryList,
    retryProtocols,
    walletHasError,
    refreshWallet,
  ]);
  // Keep symbol totals for Pay with. A catalog row binds balances by chain and token.
  const held = useMemo(() => {
    const bySymbol = new Map<string, Map<string, IHeldOnNetwork>>();
    const byAsset = new Map<string, Map<string, IHeldOnNetwork>>();
    const byAddress = new Map<string, string>();
    const addressKey = (id: string, address: string) =>
      JSON.stringify([
        id,
        normalizeTokenContractAddress({
          networkId: id,
          contractAddress: address,
        }),
      ]);
    for (const { item, offers } of rows) {
      for (const offer of item.offers) {
        byAddress.set(
          addressKey(offer.networkId, offer.token.address),
          item.assetId,
        );
      }
      for (const offer of offers) {
        if (offer.strategyKind === 'usdai-usdc') {
          byAddress.set(
            addressKey(getOfferNetworkId(offer), ArbitrumUSDC),
            item.assetId,
          );
        }
      }
    }
    wallet.networkGroups.forEach((group) => {
      if (networkId && group.networkId !== networkId) {
        return;
      }
      listPayTokens({ group, depositSymbol: '' }).forEach((item) => {
        const add = (
          index: Map<string, Map<string, IHeldOnNetwork>>,
          key: string,
        ) => {
          const byNetwork = index.get(key) ?? new Map<string, IHeldOnNetwork>();
          const kept = byNetwork.get(group.networkId);
          byNetwork.set(group.networkId, {
            amount: (kept?.amount ?? new BigNumber(0)).plus(item.amount),
            fiatValueUsd: (kept?.fiatValueUsd ?? new BigNumber(0)).plus(
              item.fiatValueUsd,
            ),
            maxTokenFiatUsd: BigNumber.max(
              kept?.maxTokenFiatUsd ?? 0,
              item.fiatValueUsd,
            ),
            name: kept?.name || item.token.name,
            logoURI: kept?.logoURI || item.token.logoURI || '',
          });
          index.set(key, byNetwork);
        };
        add(bySymbol, item.token.symbol.toLowerCase());
        if (desktop && (item.token.isNative || item.token.address)) {
          const assetId = byAddress.get(
            addressKey(
              group.networkId,
              item.token.isNative ? '' : item.token.address,
            ),
          );
          if (assetId) add(byAsset, assetId);
        }
      });
    });
    return { bySymbol, byAsset };
  }, [networkId, wallet.networkGroups, desktop, rows]);

  // The desktop public catalog follows the home list, even on networks
  // the wallet cannot use. Keep wallet scope for account recommendations.
  const {
    accountNetworkIds,
    isLoaded: isWalletLoaded,
    isFreshLoaded: isWalletFreshLoaded,
  } = wallet;
  const isAuthoritativeWalletLoaded = isWalletFreshLoaded ?? isWalletLoaded;
  const resolveDefaultPaySymbol = useMemo(
    () =>
      typeof createEarnDefaultPaySymbolResolver === 'function'
        ? createEarnDefaultPaySymbolResolver({
            groups: wallet.networkGroups,
            payableSymbols,
            swapNetworks,
            getSwapNetworks:
              typeof getCachedPayWithSwapNetworks === 'function'
                ? getCachedPayWithSwapNetworks
                : undefined,
            isWalletLoaded: isAuthoritativeWalletLoaded,
          })
        : undefined,
    [
      isAuthoritativeWalletLoaded,
      payableSymbols,
      swapNetworks,
      wallet.networkGroups,
    ],
  );
  return useMemo(() => {
    const accountScope =
      !networkId && accountNetworkIds.length
        ? new Set(accountNetworkIds)
        : undefined;
    const isInScope = (id: string) =>
      (!networkId || id === networkId) &&
      (isEarnDesktopDesignPlatform() || !accountScope || accountScope.has(id));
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
    lendingOffers?.forEach((offers, key) => {
      const kept = offers.filter((offer) => isInScope(offer.market.networkId));
      if (kept.length) {
        lendingInScope.set(key, kept);
      }
    });
    const catalogOffers = desktop
      ? groupCatalogDeposits(rows, isInScope)
      : undefined;
    const keys = new Set<string>(
      catalogOffers?.keys() ?? [
        ...protocolsBySymbol.keys(),
        ...lendingInScope.keys(),
      ],
    );
    const assetBySymbol = new Map(
      assets.map((asset) => [asset.symbol.toLowerCase(), asset]),
    );
    const offersBySymbol = new Map<string, IEarnDesktopHoldOffer[]>();
    const tokens: IEarnAssetSelectToken[] = [];
    const legacyUsdAiStrategies = !desktop
      ? filterUSDaiOtherStrategyProtocols(inScope).map((item) => ({
          ...item,
          symbol: item.symbol || 'USDai',
        }))
      : [];
    keys.forEach((groupId) => {
      const group = catalogOffers?.get(groupId);
      const projected = group?.offers;
      const key = group?.item.symbol.toLowerCase() ?? groupId;
      const symbolProtocols = protocolsBySymbol.get(key) ?? [];
      const lending = lendingInScope.get(key) ?? [];
      const extraUsdcStrategies =
        !desktop && key === 'usdc'
          ? legacyUsdAiStrategies.filter(
              (strategyItem) =>
                !symbolProtocols.some(
                  (own) =>
                    own.provider.name.toLowerCase() ===
                      strategyItem.provider.name.toLowerCase() &&
                    own.network.networkId === strategyItem.network.networkId,
                ),
            )
          : [];
      const networkIds = new Set<string>([
        ...(projected?.map(getOfferNetworkId) ?? []),
        ...symbolProtocols.map((item) => item.network.networkId),
        ...extraUsdcStrategies.map((item) => item.network.networkId),
        ...lending.map((offer) => offer.market.networkId),
      ]);
      const collected: IEarnDesktopHoldOffer[] = [];
      const networks: IEarnAssetSelectTokenNetwork[] = [];
      const inWallet = group
        ? held.byAsset.get(groupId)
        : held.bySymbol.get(key);
      const addresses: IEarnAssetSelectToken['addresses'] = [];
      networkIds.forEach((id) => {
        const onNetwork = projected
          ? projected.filter((offer) => getOfferNetworkId(offer) === id)
          : [
              ...collectNetworkOffers({
                networkId: id,
                protocols: symbolProtocols,
                lendingOffers: lending,
              }),
              ...(extraUsdcStrategies.length
                ? collectNetworkOffers({
                    networkId: id,
                    protocols: extraUsdcStrategies,
                    lendingOffers: [],
                  }).map((offer) => ({
                    ...offer,
                    key: buildUSDaiStrategyOfferKey(offer.key),
                    strategyKind: 'usdai-usdc' as const,
                  }))
                : []),
            ].toSorted((a, b) => b.apr - a.apr);
        if (!onNetwork.length) {
          return;
        }
        collected.push(...onNetwork);
        const named = getOfferNetwork(onNetwork[0]);
        const heldHere = inWallet?.get(id);
        const bestNetworkRate = Math.max(
          ...onNetwork.map((offer) => offer.apr),
        );
        networks.push({
          ...named,
          rate: bestNetworkRate,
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
            offer.strategyKind === 'usdai-usdc'
              ? ArbitrumUSDC
              : (offer.catalogOffer?.token.address ??
                (offer.kind === 'lending'
                  ? offer.offer.tokenAddress
                  : protocolTokenAddresses.get(
                      getProtocolTokenKey(offer.item),
                    )));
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
      if (!collected.length) {
        return;
      }
      const offers = projected ?? collected.toSorted((a, b) => b.apr - a.apr);
      const sameSymbol = offersBySymbol.get(key);
      offersBySymbol.set(
        key,
        sameSymbol
          ? [...sameSymbol, ...offers].toSorted(compareCatalogOfferRates)
          : offers,
      );
      const asset = assetBySymbol.get(key);
      const anyHeld = inWallet ? [...inWallet.values()][0] : undefined;
      const symbol =
        group?.item.symbol ??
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
        assetId: group?.item.assetId,
        name: group
          ? group.item.name || symbol
          : anyHeld?.name || lending[0]?.tokenName || asset?.name || symbol,
        logoURI: group
          ? group.item.logoURI
          : anyHeld?.logoURI || asset?.logoURI || lending[0]?.logoURI || '',
        type: group?.item.category ?? getEarnAssetType(symbol, stableSymbols),
        networks: networks.toSorted((a, b) => (b.rate ?? 0) - (a.rate ?? 0)),
        addresses,
        rate: offers[0]?.apr,
        balance: balance.gt(0) ? balance.toFixed() : undefined,
        fiatValue: fiatValue > 0 ? fiatValue : undefined,
        isListed: Boolean(asset),
      });
    });
    const networks = listAssetSelectNetworks(tokens);
    const heldNetworkIdsBySymbol = new Map<string, string[]>();
    const heldFiatBySymbol = new Map<string, Map<string, number>>();
    held.bySymbol.forEach((byNetwork, key) => {
      const positiveEntries = Array.from(byNetwork)
        .filter(([, item]) => item.amount.gt(0))
        .toSorted(
          (a, b) => b[1].fiatValueUsd.comparedTo(a[1].fiatValueUsd) ?? 0,
        );
      if (positiveEntries.length) {
        heldNetworkIdsBySymbol.set(
          key,
          positiveEntries.map(([id]) => id),
        );
        heldFiatBySymbol.set(
          key,
          new Map(
            positiveEntries.map(([id, item]) => [
              id,
              item.maxTokenFiatUsd.toNumber(),
            ]),
          ),
        );
      }
    });
    return {
      tokens,
      hasCatalogError,
      incompleteCatalogNetworks,
      catalogRows: desktop ? rows : undefined,
      catalogAccountNetworks:
        desktop && !networkId ? (accountScope ?? new Set<string>()) : undefined,
      catalogSettled:
        (desktop
          ? !catalogLoading
          : protocols !== NO_PROTOCOLS && (isMarketsLoaded || hasListError)) &&
        (Boolean(networkId) || isWalletLoaded || wallet.hasError),
      getContractBalance: (id: string, address: string) =>
        getEarnContractBalance(wallet.networkGroups, id, address),
      retryCatalog,
      // Catalog tokens include every address. The selector searches these locally.
      resolveContract: desktop
        ? undefined
        : async (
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
      heldFiatBySymbol,
      payableSymbols,
      resolveDefaultPaySymbol,
      networks,
      networkById: new Map(networks.map((item) => [item.id, item])),
      stableSymbols,
      networkName: network?.name,
      networkLogoURI: network?.logoURI,
      // Across networks, once the wallet says which networks it has
      isLoaded:
        (desktop
          ? !catalogLoading && !catalogFailed
          : protocols !== NO_PROTOCOLS && isMarketsLoaded) &&
        (Boolean(networkId) || isWalletLoaded),
    };
  }, [
    desktop,
    rows,
    catalogLoading,
    catalogFailed,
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
    payableSymbols,
    protocolTokenAddresses,
    protocols,
    resolveDefaultPaySymbol,
    stableSymbols,
  ]);
}
