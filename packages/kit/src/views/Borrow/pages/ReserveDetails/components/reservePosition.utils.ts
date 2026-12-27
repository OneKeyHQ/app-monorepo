import BigNumber from 'bignumber.js';

import { getLoanAssetType } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHome.utils';
import { getDirectoryLoanRouteKey } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopLoans.utils';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import { EBorrowProviderEnum } from '@onekeyhq/shared/types/staking';

import { buildBorrowMarketKey } from '../../../borrowMarketKey';

import type {
  IReserveMarketCollateral,
  IReservePositionRow,
} from '../hooks/useReserveAccountPosition';

const DAYS_PER_YEAR = 365;
const NO_STABLE_SYMBOLS = new Set<string>();

/**
 * What a supply earns in a day at the reserve's rate, in fiat: the 24h cell
 * Your position shows until Total earned lands (12-06, state A). As My
 * portfolio estimates a market's supply
 */
export function estimateReserveEarnings24h(row?: IReservePositionRow) {
  const value = new BigNumber(row?.balance.fiatValue ?? '');
  const apy = new BigNumber(row?.apy?.replace(/%$/, '') ?? '');
  if (!value.isFinite() || !value.gt(0) || !apy.isFinite()) return undefined;
  return value.times(apy).div(100).div(DAYS_PER_YEAR);
}

/**
 * The Loans window a reserve page's Borrow opens (P293, D361): the market
 * and the token picked on the loan side. On the other side, what the account
 * supplies there as collateral, its largest, so the window opens on that
 * pair in this market; where it supplies none, the kind of token a loan of
 * this one is usually backed by, every one compared, and the market to start
 * on
 */
export function buildReserveBorrowParams({
  market,
  symbol,
  reserveAddress,
  contractAddress,
  collateral,
  wide,
}: {
  market: { provider: string; networkId: string; marketAddress: string };
  symbol: string;
  reserveAddress: string;
  contractAddress?: string;
  collateral?: IReserveMarketCollateral;
  wide: boolean;
}): IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter] {
  const marketKey = buildBorrowMarketKey(market);
  const loan = {
    borrow: symbol,
    borrowContractAddress: contractAddress || undefined,
    // Kamino quotes the mint in reserve-detail but lists its native SOL
    // reserve without a contract. Carry the exact reserve for that case.
    borrowReserveKey:
      market.provider.toLowerCase() === EBorrowProviderEnum.Kamino &&
      market.marketAddress &&
      reserveAddress &&
      symbol === 'SOL'
        ? `${marketKey}|${reserveAddress}`
        : undefined,
    networkId: market.networkId,
    wide,
  };
  if (collateral) {
    return {
      ...loan,
      collateral: collateral.symbol,
      collateralContractAddress: collateral.contractAddress || undefined,
      // Shared links may use a mixed-case EVM reserve. Use the directory's
      // network-aware identity, including its fallback for native assets.
      routeKey: getDirectoryLoanRouteKey(market, collateral, {
        reserveAddress,
        symbol,
      }),
    };
  }
  return {
    ...loan,
    collateral: '',
    collateralClass:
      getLoanAssetType(symbol, NO_STABLE_SYMBOLS) === 'stable'
        ? 'eth'
        : 'stable',
    marketKey,
  };
}
