import { useMemo } from 'react';

import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnPortfolioPositionsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import type { IEarnPositionManageTarget } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import {
  getCatalogSupplyDeposit,
  getDepositRoute,
} from '../../components/desktopHome/desktopCatalog';
import { useRememberedAccountMarket } from '../../components/desktopHome/useEarnDesktopHomeData';
import { homePositionReadState } from '../../hooks/earnHomePositions';
import { useEarnAccountKey } from '../../hooks/useEarnAccountKey';
import {
  earnPortfolioAccountScope,
  earnPositionCacheKey,
} from '../../utils/portfolioAccountScope';

import type { IDesktopCatalogRow } from '../../components/desktopHome/desktopCatalog';
import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

type IPositionBucket = ReturnType<
  typeof useEarnPortfolioPositionsAtom
>[0][string];

function readProtocolDeposit(
  bucket: IPositionBucket,
  { networkId, provider, symbol, vault }: IEarnPositionManageTarget,
  allowMissingVault: boolean,
) {
  const { requestedScopes, scopes, failures } = bucket;
  const readState = homePositionReadState({
    requests: requestedScopes,
    allowMissingVault,
    results: scopes,
    failures,
    isLoading: !requestedScopes,
  });
  const value = readState(provider, networkId, symbol, vault);
  if (value === 'pending' && requestedScopes?.length) return 'pending' as const;
  return typeof value === 'number' ? value : undefined;
}

function getPositionRef(
  offer: IEarnDesktopHoldOffer,
  rows: IDesktopCatalogRow[] | undefined,
  currency: string,
) {
  const entry = offer.catalogOffer;
  if (!entry || offer.catalogCurrency?.toLowerCase() !== currency.toLowerCase())
    return undefined;
  if (entry.positionRef || entry.disable === undefined)
    return entry.positionRef ?? entry;
  // Holding recommendations omit aliases. Resolve them against the directory
  // instead of treating the deposit route as the position it funds.
  const match = rows
    ?.filter(
      (row) =>
        row.currency.toLowerCase() === currency.toLowerCase() &&
        row.item.assetId === offer.catalogAsset?.assetId,
    )
    .flatMap((row) => row.offers)
    .find(
      (candidate) =>
        candidate.catalogOffer?.offerId === entry.offerId &&
        getDepositRoute(candidate) === getDepositRoute(offer),
    )?.catalogOffer;
  return match?.positionRef ?? match;
}

export function useEarnOfferDeposit(
  offer: IEarnDesktopHoldOffer,
  rows?: IDesktopCatalogRow[],
  fallbackSymbol?: string,
) {
  const { id: currency } = useCurrency();
  const {
    activeAccount: { account, indexedAccount },
  } = useActiveAccount({ num: 0 });
  const walletKey = useEarnAccountKey();
  const [cache] = useEarnPortfolioPositionsAtom();
  const owner = earnPortfolioAccountScope({
    account,
    indexedAccountId: account?.indexedAccountId || indexedAccount?.id,
  });
  const bucket = walletKey
    ? cache[earnPositionCacheKey(walletKey, currency)]
    : undefined;
  const ref = useMemo(() => {
    // The phone product list on Electron has no catalog id. Only the offer
    // identity changes here. Balances still come from the scoped reader.
    if (!offer.catalogOffer && offer.kind === 'protocol' && fallbackSymbol) {
      const { network, provider, symbol } = offer.item;
      return {
        networkId: network.networkId,
        provider: provider.name,
        symbol: symbol || fallbackSymbol,
        vault: provider.vault,
      };
    }
    return getPositionRef(offer, rows, currency);
  }, [offer, rows, currency, fallbackSymbol]);
  const market = useRememberedAccountMarket(
    ref && 'reserveAddress' in ref ? buildBorrowMarketKey(ref) : '',
    currency,
  );
  return useMemo(() => {
    if (!ref) return undefined;
    if ('reserveAddress' in ref)
      return getCatalogSupplyDeposit(market, ref.networkId, ref.reserveAddress);
    if (bucket?.accountScope !== earnPositionCacheKey(owner, currency))
      return undefined;
    return readProtocolDeposit(bucket, ref, !offer.catalogOffer);
  }, [bucket, owner, currency, market, ref, offer.catalogOffer]);
}
