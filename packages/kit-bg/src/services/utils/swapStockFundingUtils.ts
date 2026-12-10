import BigNumber from 'bignumber.js';

import {
  STOCK_FUNDED_PAY_NETWORK_MIN_USD,
  isStockPayTokenSymbol,
} from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

export function getStockFundingStablecoinFamily(symbol: string) {
  switch (symbol.toUpperCase()) {
    case 'USDT':
    case 'USDT0':
    case 'USD₮0':
      return 'USDT';
    case 'USDC':
    case 'USDC.E':
    case 'USDBC':
      return 'USDC';
    default:
      return undefined;
  }
}

export function getStockFundingTokenKey(
  token: Pick<ISwapToken, 'networkId' | 'contractAddress'>,
) {
  return `${token.networkId}:${normalizeTokenContractAddress(token)}`;
}

export function getStockFundingTokenValue(token: ISwapToken) {
  return new BigNumber(
    token.fiatValue ??
      new BigNumber(token.balanceParsed ?? '0')
        .times(token.price ?? '0')
        .toFixed(),
  );
}

// Whether an account can already pay for a stock on a network. Each pay token
// is judged on its own, since a buy spends a single token.
export function isStockPayNetworkFunded(tokens: ISwapToken[]) {
  return tokens.some((token) => {
    if (token.isNative || !isStockPayTokenSymbol(token.symbol)) return false;
    const balance = new BigNumber(token.balanceParsed ?? '0');
    if (!balance.isFinite() || !balance.gt(0)) return false;
    const value = getStockFundingTokenValue(token);
    // A stable coin the price feed missed is still worth about a dollar each.
    return (value.isFinite() && value.gt(0) ? value : balance).gte(
      STOCK_FUNDED_PAY_NETWORK_MIN_USD,
    );
  });
}

export function selectStockFundingToken({
  tokens,
  targetNetworkId,
  targetSymbol,
  stableTokenKeys,
  largestFirst,
}: {
  tokens: ISwapToken[];
  targetNetworkId: string;
  targetSymbol: string;
  // Rank by value alone instead of preferring the target's own stable coin.
  largestFirst?: boolean;
  // Undefined means the classification request failed; an empty set is a
  // successful response with no verified stable coins and must not use symbols.
  stableTokenKeys?: ReadonlySet<string>;
}) {
  const targetFamily = getStockFundingStablecoinFamily(targetSymbol);
  let selected: ISwapToken | undefined;
  let selectedPriority = Infinity;
  let selectedValue = new BigNumber(0);
  tokens.forEach((token) => {
    const value = getStockFundingTokenValue(token);
    const family = getStockFundingStablecoinFamily(token.symbol);
    if (
      token.networkId === targetNetworkId ||
      !new BigNumber(token.balanceParsed ?? '0').gt(0) ||
      !value.isFinite() ||
      value.lt(5) ||
      (stableTokenKeys
        ? !stableTokenKeys.has(getStockFundingTokenKey(token))
        : !family)
    ) {
      return;
    }
    let priority = 2;
    if (largestFirst) {
      priority = 0;
    } else if (family) {
      priority = family === targetFamily ? 0 : 1;
    }
    if (
      priority < selectedPriority ||
      (priority === selectedPriority && value.gt(selectedValue))
    ) {
      selected = token;
      selectedPriority = priority;
      selectedValue = value;
    }
  });
  return selected;
}
