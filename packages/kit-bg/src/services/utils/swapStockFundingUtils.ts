import BigNumber from 'bignumber.js';

import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  getStockFundingStablecoinFamily,
  isStockPayTokenSymbol,
} from '@onekeyhq/shared/src/utils/stockTokenVariant';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
  normalizeTokenContractAddress,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  swapPopularTokens,
  wrappedTokens,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

// Holdings worth less than this are change, not something to fund a buy from.
export const STOCK_FUNDING_SOURCE_MIN_USD = 5;

// Below this a balance is change left behind by an earlier trade, not money
// set aside to buy with, and must not pull the default away from the issuer
// order.
const STOCK_FUNDED_PAY_NETWORK_MIN_USD = 20;

export function getStockTopUpAssetFamily(token: ISwapToken) {
  // Recovered orders can carry the contract address in place of a symbol.
  let symbol: string | undefined = token.symbol?.trim().toUpperCase();
  if (!symbol || symbol === token.contractAddress.toUpperCase()) {
    symbol = swapPopularTokens[token.networkId]
      ?.find((candidate) =>
        equalTokenNoCaseSensitive({ token1: token, token2: candidate }),
      )
      ?.symbol.toUpperCase();
  }
  const wrapped = wrappedTokens.find(
    ({ networkId }) => networkId === token.networkId,
  );
  if (
    wrapped &&
    wrapped.address.toLowerCase() === token.contractAddress.toLowerCase()
  ) {
    const native = networkUtils.getLocalNetworkInfo(token.networkId)?.symbol;
    if (native) return native.toUpperCase();
    if (symbol?.startsWith('W')) return symbol.slice(1);
  }
  if (!symbol) return undefined;
  // Bridged WETH is also ETH on networks with a different native token.
  return symbol === 'WETH'
    ? 'ETH'
    : (getStockFundingStablecoinFamily(symbol) ?? symbol);
}

export function isSameStockTopUpAsset(token: ISwapToken, buyToken: ISwapToken) {
  const family = getStockTopUpAssetFamily(buyToken);
  return (
    equalTokenNoCaseSensitive({ token1: token, token2: buyToken }) ||
    (family !== undefined && getStockTopUpAssetFamily(token) === family)
  );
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

// Whether a contract holding can qualify as a verified stablecoin source for
// this lookup, so dust and airdrop tokens are excluded before classification.
export function isStockFundingStableCandidate({
  token,
  allowSmallStable,
  allowUnpricedStable,
  neededUsd,
}: {
  token: ISwapToken;
  allowSmallStable?: boolean;
  allowUnpricedStable?: boolean;
  neededUsd?: string;
}) {
  if (token.isNative || !token.contractAddress) return false;
  const balance = new BigNumber(token.balanceParsed ?? '0');
  if (!balance.isFinite() || !balance.gt(0)) return false;
  const needed = allowSmallStable
    ? parseStockTopUpShortfall(neededUsd)
    : undefined;
  const minUsd =
    needed && needed.lt(STOCK_FUNDING_SOURCE_MIN_USD)
      ? needed
      : STOCK_FUNDING_SOURCE_MIN_USD;
  const value = getStockFundingTokenValue(token);
  if (value.isFinite() && value.gt(0)) {
    return value.gte(minUsd);
  }
  if (!allowUnpricedStable || !getStockFundingStablecoinFamily(token.symbol)) {
    return false;
  }
  const price = new BigNumber(token.price ?? '');
  const effective =
    price.isFinite() && price.gt(0) ? balance.times(price) : balance;
  return effective.gte(minUsd);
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
  | 'sameChainStable'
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
  { kind: 'sameChainStable', minUsd: STOCK_FUNDING_SOURCE_MIN_USD },
  { kind: 'otherChainStable', minUsd: STOCK_FUNDING_SOURCE_MIN_USD },
  { kind: 'otherChainNative', minUsd: STOCK_FUNDING_SOURCE_MIN_USD },
];

function getStockTopUpSourceKind({
  token,
  toToken,
  buyToken,
  stableTokenKeys,
}: {
  token: ISwapToken;
  toToken: ISwapToken;
  buyToken?: ISwapToken;
  stableTokenKeys?: ReadonlySet<string>;
}): IStockTopUpSourceKind | undefined {
  const isSameChain = token.networkId === toToken.networkId;
  if (token.isNative) {
    return isSameChain ? 'sameChainNative' : 'otherChainNative';
  }
  const isStable =
    stableTokenKeys?.has(getStockFundingTokenKey(token)) ??
    (!isSameChain && Boolean(getStockFundingStablecoinFamily(token.symbol)));
  if (!isStable) return undefined;
  if (!isSameChain) return 'otherChainStable';
  // Stocks can switch pay tokens in the buy panel. TWAP orders cannot.
  return buyToken &&
    !equalTokenNoCaseSensitive({ token1: token, token2: toToken })
    ? 'sameChainStable'
    : undefined;
}

// A kind only the pay network can supply. A network whose holdings are still
// being read can neither add a candidate of it nor outbid one.
function isPayNetworkOnlyKind(kind: IStockTopUpSourceKind) {
  return kind === 'sameChainNative' || kind === 'sameChainStable';
}

type IStockTopUpSourceParams = {
  tokens: ISwapToken[];
  toToken: ISwapToken;
  // Same meaning as in selectStockFundingToken.
  stableTokenKeys?: ReadonlySet<string>;
  // What the buy is short of, in dollars.
  neededUsd?: string;
  // What each network keeps back of its native token for fees.
  reserveGasByNetwork?: Readonly<Record<string, number | undefined>>;
  buyToken?: ISwapToken;
  disallowSameChainWrap?: boolean;
};

// What one network holds that a stock buy can be funded from.
export type IStockFundingNetworkHoldings = {
  tokens: ISwapToken[];
  // Verified stable coins among them; undefined when the check failed.
  stableTokenKeys?: ReadonlySet<string>;
};

// Only the stock flow accepts a symbol fallback on a classification outage.
export function mergeStockFundingHoldings(
  holdings: IStockFundingNetworkHoldings[],
  requireVerified = false,
): { tokens: ISwapToken[]; stableTokenKeys: Set<string> } {
  const stableTokenKeys = new Set<string>();
  for (const { tokens, stableTokenKeys: verified } of holdings) {
    for (const token of tokens) {
      const key = getStockFundingTokenKey(token);
      if (
        verified
          ? verified.has(key)
          : !requireVerified && getStockFundingStablecoinFamily(token.symbol)
      ) {
        stableTokenKeys.add(key);
      }
    }
  }
  return {
    tokens: holdings.flatMap((item) => item.tokens),
    stableTokenKeys,
  };
}

// What a buy is short of, when it names a positive amount.
export function parseStockTopUpShortfall(neededUsd?: string) {
  const needed = new BigNumber(neededUsd ?? '');
  return needed.isFinite() && needed.gt(0) ? needed : undefined;
}

export function selectStockTopUpSource(params: IStockTopUpSourceParams) {
  return decideStockTopUpSource(params).token;
}

// The same choice, made while some networks have not answered yet. `settled`
// says the holdings those networks turn out to have cannot change it: every
// kind tried up to the pick comes from the pay network alone.
export function decideStockTopUpSource({
  tokens,
  toToken,
  stableTokenKeys,
  neededUsd,
  reserveGasByNetwork,
  buyToken,
  disallowSameChainWrap = false,
  pendingNetworkIds = [],
  pendingStableCheck = false,
}: IStockTopUpSourceParams & {
  // Networks whose holdings are not among `tokens` yet.
  pendingNetworkIds?: readonly string[];
  // Even on a single network, a stable may cover what its native cannot.
  pendingStableCheck?: boolean;
}): { token: ISwapToken | undefined; settled: boolean } {
  const gasNetworks = new Set<string>();
  const candidates = tokens.flatMap((token) => {
    const kind = getStockTopUpSourceKind({
      token,
      toToken,
      buyToken,
      stableTokenKeys,
    });
    if (!kind) return [];
    const balance = new BigNumber(token.balanceParsed ?? '0');
    if (!balance.isFinite() || !balance.gt(0)) return [];
    const reserve = new BigNumber(
      (token.isNative ? reserveGasByNetwork?.[token.networkId] : 0) ?? 0,
    );
    // A native holding can pay the fee even when the TWAP buys that asset or
    // cannot wrap it directly into another derivation's order.
    if (token.isNative && balance.gte(reserve))
      gasNetworks.add(token.networkId);
    if (
      (buyToken && isSameStockTopUpAsset(token, buyToken)) ||
      (disallowSameChainWrap &&
        checkWrappedTokenPair({ fromToken: token, toToken }))
    )
      return [];
    let value = getStockFundingTokenValue(token);
    if (!value.isFinite() || !value.gt(0)) {
      if (
        !buyToken ||
        token.isNative ||
        !stableTokenKeys ||
        !getStockFundingStablecoinFamily(token.symbol)
      )
        return [];
      const price = new BigNumber(token.price ?? '');
      value = price.isFinite() && price.gt(0) ? balance.times(price) : balance;
    }
    const spendable =
      reserve.isFinite() && reserve.gt(0)
        ? value.times(BigNumber.max(0, balance.minus(reserve))).div(balance)
        : value;
    return [{ token, kind, value, spendable }];
  });
  // Whether every kind looked at so far, in either pass, comes from the pay
  // network alone.
  let onlyPayNetworkKinds = true;
  const pick = (pool: typeof candidates, covering = false) => {
    for (const { kind, minUsd } of STOCK_TOP_UP_SOURCE_ORDER) {
      onlyPayNetworkKinds &&= isPayNetworkOnlyKind(kind);
      // On the pay network nothing has to be bridged, so a balance that
      // covers the buy is enough whatever its size.
      const min = covering && isPayNetworkOnlyKind(kind) ? 0 : minUsd;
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
  const needed = parseStockTopUpShortfall(neededUsd);
  const choose = (pool: typeof candidates) =>
    (needed &&
      pick(
        pool.filter((candidate) => candidate.spendable.gte(needed)),
        true,
      )) ??
    pick(pool);
  // A fee-sponsored route might still work if no source has its own gas.
  const token =
    (buyToken &&
      choose(
        candidates.filter((item) =>
          item.token.isNative
            ? item.spendable.gt(0)
            : gasNetworks.has(item.token.networkId),
        ),
      )) ??
    choose(candidates);
  return {
    token,
    settled:
      (pendingNetworkIds.length === 0 && !pendingStableCheck) ||
      (!pendingNetworkIds.includes(toToken.networkId) && onlyPayNetworkKinds),
  };
}
