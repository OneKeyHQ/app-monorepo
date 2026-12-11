import BigNumber from 'bignumber.js';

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

export function selectStockFundingToken({
  tokens,
  targetNetworkId,
  targetSymbol,
  stableTokenKeys,
}: {
  tokens: ISwapToken[];
  targetNetworkId: string;
  targetSymbol: string;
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
    if (family) {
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
