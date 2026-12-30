import { buildBorrowMarketKey } from '@onekeyhq/shared/src/utils/borrowMarketKey';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnLoanPairs } from '@onekeyhq/shared/types/earn/loanPairs';

export function getDirectoryLoanRouteKey(
  market: Pick<
    IEarnLoanPairs['items'][number],
    'provider' | 'networkId' | 'marketAddress'
  >,
  supply: { reserveAddress: string; symbol: string },
  borrow: { reserveAddress: string; symbol: string },
) {
  const reserveKey = ({ reserveAddress, symbol }: typeof supply) =>
    typeof reserveAddress === 'string' && reserveAddress
      ? earnUtils.normalizeBorrowAddress({
          networkId: market.networkId,
          address: reserveAddress,
        })
      : symbol;
  return [
    buildBorrowMarketKey(market),
    reserveKey(supply),
    reserveKey(borrow),
  ].join('|');
}
