import BigNumber from 'bignumber.js';

import { isStockPayTokenSymbol } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

// Holdings worth less than this are change, not something to fund a buy from.
export const STOCK_FUNDING_SOURCE_MIN_USD = 5;

// Below this a balance is change left behind by an earlier trade, not money
// set aside to buy with, and must not pull the default away from the issuer
// order.
const STOCK_FUNDED_PAY_NETWORK_MIN_USD = 20;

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
      token.isNative ||
      token.networkId === targetNetworkId ||
      !new BigNumber(token.balanceParsed ?? '0').gt(0) ||
      !value.isFinite() ||
      value.lt(STOCK_FUNDING_SOURCE_MIN_USD) ||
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

type IStockTopUpSourceKind =
  | 'sameChainNative'
  | 'otherChainStable'
  | 'otherChainNative';

// Where the swap offered on a stock buy's deposit page starts from, in the
// order tried; within a kind the holding worth the most wins. Reorder, add or
// drop a line here to change it. When nothing here qualifies,
// ServiceSwap.getStockTopUpSourceToken falls back to the pay network's own
// native token.
const STOCK_TOP_UP_SOURCE_ORDER: ReadonlyArray<{
  kind: IStockTopUpSourceKind;
  minUsd: number;
}> = [
  // Same network as the pay token: no bridge, so the quickest to arrive.
  { kind: 'sameChainNative', minUsd: 20 },
  { kind: 'otherChainStable', minUsd: STOCK_FUNDING_SOURCE_MIN_USD },
  { kind: 'otherChainNative', minUsd: STOCK_FUNDING_SOURCE_MIN_USD },
];

function getStockTopUpSourceKind({
  token,
  targetNetworkId,
  stableTokenKeys,
}: {
  token: ISwapToken;
  targetNetworkId: string;
  stableTokenKeys?: ReadonlySet<string>;
}): IStockTopUpSourceKind | undefined {
  const isSameChain = token.networkId === targetNetworkId;
  if (token.isNative) {
    return isSameChain ? 'sameChainNative' : 'otherChainNative';
  }
  // The pay token's own network already offers its other stable coin in the
  // buy panel's pay token list.
  if (isSameChain) return undefined;
  const isStable = stableTokenKeys
    ? stableTokenKeys.has(getStockFundingTokenKey(token))
    : Boolean(getStockFundingStablecoinFamily(token.symbol));
  return isStable ? 'otherChainStable' : undefined;
}

export function selectStockTopUpSource({
  tokens,
  targetNetworkId,
  stableTokenKeys,
  neededUsd,
  reserveGasByNetwork,
}: {
  tokens: ISwapToken[];
  targetNetworkId: string;
  // Same meaning as in selectStockFundingToken.
  stableTokenKeys?: ReadonlySet<string>;
  // What the buy is short of, in dollars.
  neededUsd?: string;
  // What each network keeps back of its native token for fees.
  reserveGasByNetwork?: Readonly<Record<string, number | undefined>>;
}) {
  const candidates = tokens.flatMap((token) => {
    const kind = getStockTopUpSourceKind({
      token,
      targetNetworkId,
      stableTokenKeys,
    });
    const balance = new BigNumber(token.balanceParsed ?? '0');
    const value = getStockFundingTokenValue(token);
    if (!kind || !balance.gt(0) || !value.isFinite() || !value.gt(0)) {
      return [];
    }
    // A native token cannot all be swapped away: part of it pays the fee.
    const reserve = new BigNumber(
      (token.isNative ? reserveGasByNetwork?.[token.networkId] : 0) ?? 0,
    );
    const spendable =
      reserve.isFinite() && reserve.gt(0)
        ? value.times(BigNumber.max(0, balance.minus(reserve))).div(balance)
        : value;
    return [{ token, kind, value, spendable }];
  });
  const pick = (pool: typeof candidates, covering = false) => {
    for (const { kind, minUsd } of STOCK_TOP_UP_SOURCE_ORDER) {
      // On the pay network nothing has to be bridged, so a balance that
      // covers the buy is enough whatever its size.
      const min = covering && kind === 'sameChainNative' ? 0 : minUsd;
      let best: (typeof candidates)[number] | undefined;
      for (const candidate of pool) {
        if (
          candidate.kind === kind &&
          candidate.value.gte(min) &&
          (!best || candidate.value.gt(best.value))
        ) {
          best = candidate;
        }
      }
      if (best) return best.token;
    }
    return undefined;
  };
  // When the buy says how much it is short of, a holding that covers it wins
  // over an earlier kind that does not.
  const needed = new BigNumber(neededUsd ?? '');
  if (needed.isFinite() && needed.gt(0)) {
    const covering = pick(
      candidates.filter((candidate) => candidate.spendable.gte(needed)),
      true,
    );
    if (covering) return covering;
  }
  return pick(candidates);
}
