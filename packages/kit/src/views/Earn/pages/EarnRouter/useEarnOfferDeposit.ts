import { useMemo } from 'react';

import BigNumber from 'bignumber.js';

import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnPortfolioPositionsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import type { IEarnPositionManageTarget } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { getCatalogSupplyDeposit } from '../../components/desktopHome/desktopCatalog';
import { useRememberedAccountMarket } from '../../components/desktopHome/useEarnDesktopHomeData';
import {
  getPositionPrincipal,
  homePositionReadState,
} from '../../hooks/earnHomePositions';
import { useEarnAccountKey } from '../../hooks/useEarnAccountKey';
import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';
import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';

import type { IDesktopCatalogRow } from '../../components/desktopHome/desktopCatalog';
import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

type IPositionBucket = ReturnType<
  typeof useEarnPortfolioPositionsAtom
>[0][string];

function readProtocolDeposit(
  bucket: IPositionBucket,
  { networkId, provider, symbol, vault }: IEarnPositionManageTarget,
) {
  const { requestedScopes, scopes, failures } = bucket;
  const readState = homePositionReadState({
    requests: requestedScopes,
    results: scopes,
    failures,
    isLoading: !requestedScopes,
  });
  if (
    !requestedScopes ||
    readState(provider, networkId, symbol, vault) !== 'loaded'
  )
    return undefined;
  const target = normalizeTaskAccountAddress(networkId, vault) ?? '';
  const matching = requestedScopes
    .filter(
      (scope) =>
        scope.networkId === networkId &&
        scope.provider.toLowerCase() === provider.toLowerCase(),
    )
    .flatMap(({ key }) => scopes[key].positions[networkId] ?? [])
    .filter(
      ({ earn: { manage } }) =>
        manage.networkId === networkId &&
        manage.provider.toLowerCase() === provider.toLowerCase() &&
        manage.symbol.toLowerCase() === symbol.toLowerCase() &&
        (normalizeTaskAccountAddress(networkId, manage.vault) ?? '') === target,
    );
  let value = new BigNumber(0);
  for (const position of matching) {
    const principal = getPositionPrincipal(position);
    if (principal && !principal.isWithdrawal) {
      if (principal.unpriced) return undefined;
      value = value.plus(principal.value);
    }
  }
  return value.toNumber();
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
    .flatMap((row) => row.item.offers)
    .find(
      (candidate) =>
        candidate.offerId === entry.offerId &&
        candidate.networkId === entry.networkId &&
        candidate.provider === entry.provider &&
        candidate.kind === entry.kind,
    );
  return match?.positionRef ?? match;
}

export function useEarnOfferDeposit(
  offer: IEarnDesktopHoldOffer,
  rows?: IDesktopCatalogRow[],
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
    ? cache[stableStringify([walletKey, currency])]
    : undefined;
  const ref = useMemo(
    () => getPositionRef(offer, rows, currency),
    [offer, rows, currency],
  );
  const market = useRememberedAccountMarket(
    ref && 'reserveAddress' in ref ? buildBorrowMarketKey(ref) : '',
    currency,
  );
  return useMemo(() => {
    if (!ref) return undefined;
    if ('reserveAddress' in ref)
      return getCatalogSupplyDeposit(market, ref.networkId, ref.reserveAddress);
    if (bucket?.accountScope !== stableStringify([owner, currency]))
      return undefined;
    return readProtocolDeposit(bucket, ref);
  }, [bucket, owner, currency, market, ref]);
}
