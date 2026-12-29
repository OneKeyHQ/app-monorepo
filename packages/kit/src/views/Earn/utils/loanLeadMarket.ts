import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { EthereumCbBTC } from '@onekeyhq/shared/src/consts/addresses';

import { MORPHO_MARKET_PROVIDER } from '../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../Borrow/borrowMarketKey';

import type { IEarnAssetPick } from '../pages/EarnAssetSelect/earnAssetSelect.utils';

// USDC against cbBTC leads with Morpho on Base, whatever the rates: the loan
// window opens on it and the Loans list shows it, and in both the pair's
// other markets wait behind "Show N more"
const LEAD_COLLATERAL = 'CBBTC';
const LEAD_BORROW = 'USDC';
export const LEAD_LOAN_NETWORK_ID = getNetworkIdsMap().base;
/**
 * Its collateral as the loan directory names a token. cbBTC has one address on
 * Ethereum and Base
 */
export const LEAD_LOAN_SUPPLY_TOKEN_ID = `${LEAD_LOAN_NETWORK_ID}:${EthereumCbBTC.toLowerCase()}`;

export const isLeadLoanPair = (collateral: string, borrow: string) =>
  collateral.toUpperCase() === LEAD_COLLATERAL &&
  borrow.toUpperCase() === LEAD_BORROW;

export const isLeadLoanMarket = ({
  provider,
  networkId,
}: {
  provider: string;
  networkId: string;
}) => provider === MORPHO_MARKET_PROVIDER && networkId === LEAD_LOAN_NETWORK_ID;

/** Whether the two picks are the pair: tokens, not kinds of token */
export const isLeadLoanPick = (
  collateral: IEarnAssetPick,
  borrow: IEarnAssetPick,
) =>
  collateral.kind === 'token' &&
  borrow.kind === 'token' &&
  isLeadLoanPair(collateral.symbol, borrow.symbol);

/**
 * Whether the network filter lists the leading market alone: on its network,
 * for its pair. A window opened on another market there keeps that one listed
 */
export const isLeadLoanAlone = ({
  collateral,
  borrow,
  networkId,
  openedKey = '',
}: {
  collateral: IEarnAssetPick;
  borrow: IEarnAssetPick;
  networkId?: string;
  /** Of the market the window opened on, or of its pair there */
  openedKey?: string;
}) => {
  const [provider, openedNetworkId] = openedKey.split(':');
  return (
    networkId === LEAD_LOAN_NETWORK_ID &&
    isLeadLoanPick(collateral, borrow) &&
    (openedNetworkId !== networkId ||
      isLeadLoanMarket({ provider, networkId: openedNetworkId }))
  );
};

// A market's key, and the key of a pair in it, start with its provider and
// network
const LEAD_KEY_PREFIX = buildBorrowMarketKey({
  provider: MORPHO_MARKET_PROVIDER,
  networkId: LEAD_LOAN_NETWORK_ID,
  marketAddress: '',
});

/**
 * The network the loan window opens on where none is asked for: the leading
 * market's for its pair, unless the window opens from another market's row
 */
export const getLoanStartNetworkId = ({
  collateral,
  borrow,
  marketKey,
}: {
  collateral: IEarnAssetPick;
  borrow: IEarnAssetPick;
  /** Of the row or page the window opens from, or of its pair there */
  marketKey?: string;
}): string | undefined =>
  isLeadLoanPick(collateral, borrow) &&
  (!marketKey || marketKey.startsWith(LEAD_KEY_PREFIX))
    ? LEAD_LOAN_NETWORK_ID
    : undefined;
