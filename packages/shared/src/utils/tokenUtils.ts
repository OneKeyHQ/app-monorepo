import BigNumber from 'bignumber.js';
import { forEach, isEmpty, isNil, isUndefined, uniqBy } from 'lodash';

import { wrappedTokens } from '../../types/swap/SwapProvider.constants';
import { getNetworkIdsMap } from '../config/networkIds';
import { AGGREGATE_TOKEN_MOCK_NETWORK_ID } from '../consts/networkConsts';
import {
  SEARCH_KEY_MIN_LENGTH,
  TOKEN_LIST_HIGH_VALUE_MAX,
  TOKEN_LIST_LOW_VALUE_SHARE,
  TOKEN_LIST_LOW_VALUE_USD_MAX,
} from '../consts/walletConsts';
import { OneKeyInternalError } from '../errors';

import accountUtils from './accountUtils';
import networkUtils from './networkUtils';
import { normalizeTokenContractAddress } from './tokenAddressUtils';
import tokenRebaseUtils from './tokenRebaseUtils';
import {
  getTokenNetworkAliasMap,
  tokenizeTokenSearchKeywords,
} from './tokenSelectorCrossNetworkUtils';
import {
  isUnavailableOrZeroFiatValue,
  isValidNumberValue,
  sumFiatValuesFromTokens,
} from './tokenValueUtils';

import type { IServerNetwork } from '../../types';
import type {
  IAccountToken,
  IAggregateToken,
  IFetchAccountTokensResp,
  IFetchTokenDetailItem,
  IToken,
  ITokenData,
  ITokenFiat,
} from '../../types/token';

export {
  caseSensitiveNetworkImpl,
  normalizeTokenContractAddress,
} from './tokenAddressUtils';

/**
 * Display token symbol preserving API casing for mixed-case symbols (e.g. fAI, aPolWBTC)
 * while converting short all-lowercase tickers to uppercase (e.g. btc -> BTC, eth -> ETH).
 */
export function formatTokenSymbolForDisplay(symbol: string): string {
  if (!symbol || typeof symbol !== 'string') return symbol;
  const trimmed = symbol.trim();
  if (trimmed.length <= 5 && trimmed === trimmed.toLowerCase()) {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

export function getMergedTokenData({
  tokens,
  smallBalanceTokens,
  riskTokens,
}: {
  tokens: ITokenData;
  smallBalanceTokens: ITokenData;
  riskTokens: ITokenData;
}) {
  const mergedTokens = [
    ...tokens.data,
    ...smallBalanceTokens.data,
    ...riskTokens.data,
  ];

  const mergedKeys = `${tokens.keys}_${smallBalanceTokens.keys}_${riskTokens.keys}`;

  const mergedTokenMap = {
    ...tokens.map,
    ...smallBalanceTokens.map,
    ...riskTokens.map,
  };

  return {
    allTokens: {
      data: mergedTokens,
      keys: mergedKeys,
      map: mergedTokenMap,
    },
    tokens,
    riskTokens,
    smallBalanceTokens,
  };
}

export function getEmptyTokenData() {
  return {
    allTokens: {
      data: [],
      keys: '',
      map: {},
    },
    tokens: {
      data: [],
      keys: '',
      map: {},
    },
    riskTokens: {
      data: [],
      keys: '',
      map: {},
    },
    smallBalanceTokens: {
      data: [],
      keys: '',
      map: {},
    },
    aggregateTokenListMap: {},
    aggregateTokenMap: {},
  };
}

function tokenFieldsContainKeyword(token: IAccountToken, kw: string): boolean {
  return (
    token.name?.toLowerCase().includes(kw) ||
    token.symbol?.toLowerCase().includes(kw) ||
    token.commonSymbol?.toLowerCase().includes(kw) ||
    token.address?.toLowerCase() === kw ||
    false
  );
}

function networkFieldsContainKeyword(
  network: IServerNetwork | undefined,
  kw: string,
): boolean {
  if (!network) return false;
  return (
    network.name?.toLowerCase().includes(kw) ||
    network.code?.toLowerCase().includes(kw) ||
    network.shortname?.toLowerCase().includes(kw) ||
    network.shortcode?.toLowerCase().includes(kw) ||
    // Curated aliases ("trc20", "波场") are exact-equality only, so a partial
    // word like "trc" can never scope a search through them.
    getTokenNetworkAliasMap()[network.id]?.some((alias) => alias === kw) ||
    false
  );
}

// TRUE only when the keyword names the network itself ("eth" → Ethereum's
// code). Includes-hits (`networkFieldsContainKeyword`) are too loose to act as
// a qualifier for a keyword that already hits the token: Cyber's code "cyeth"
// contains "eth", but "eth" is a symbol search there, not a chain scope.
function networkFieldsEqualKeyword(
  network: IServerNetwork | undefined,
  kw: string,
): boolean {
  if (!network) return false;
  return (
    network.name?.toLowerCase() === kw ||
    network.code?.toLowerCase() === kw ||
    network.shortname?.toLowerCase() === kw ||
    network.shortcode?.toLowerCase() === kw ||
    getTokenNetworkAliasMap()[network.id]?.some((alias) => alias === kw) ||
    false
  );
}

const tokenSearchKeywordAliasMap: Record<string, string[]> = {
  eth: ['ether'],
};

export function buildTokenSearchKeywordQueries(keywords?: string): string[] {
  const trimmedKeywords = keywords?.trim();
  if (!trimmedKeywords) {
    return [];
  }

  const searchTerms = trimmedKeywords.split(/\s+/).filter(Boolean);
  if (searchTerms.length < 2) {
    return [trimmedKeywords];
  }

  const queries = new Set<string>([trimmedKeywords]);
  searchTerms.forEach((term, index) => {
    const aliases = tokenSearchKeywordAliasMap[term.toLowerCase()];
    aliases?.forEach((alias) => {
      const nextTerms = [...searchTerms];
      nextTerms[index] = alias;
      queries.add(nextTerms.join(' '));
    });
  });

  return Array.from(queries);
}

/**
 * Normalize raw token search hits before they are deduped:
 * - A hit that omits `info.networkId` belongs to the request's scoped network,
 *   so stamp it there. Under an all-networks request it cannot be resolved to
 *   a concrete network (it could never open a receive address), so drop it.
 * - Defense-in-depth (OK-60860): the backend index may still return tokens on
 *   delisted networks (dropped from the catalog via status TRASH) or on
 *   networks this app version does not know at all; drop those too. The
 *   catalog is optional so a transient lookup failure fails open.
 */
export function normalizeTokenSearchResults({
  items,
  requestNetworkId,
  availableNetworkIds,
}: {
  items: IFetchTokenDetailItem[];
  requestNetworkId: string;
  availableNetworkIds?: Set<string>;
}): IFetchTokenDetailItem[] {
  const isAllNetworkRequest = networkUtils.isAllNetwork({
    networkId: requestNetworkId,
  });
  const result: IFetchTokenDetailItem[] = [];
  items.forEach((item) => {
    let { networkId } = item.info;
    if (!networkId) {
      if (isAllNetworkRequest) {
        return;
      }
      networkId = requestNetworkId;
    }
    if (availableNetworkIds && !availableNetworkIds.has(networkId)) {
      return;
    }
    result.push(
      networkId === item.info.networkId
        ? item
        : { ...item, info: { ...item.info, networkId } },
    );
  });
  return result;
}

enum ESearchStrength {
  BOTH = 1,
  NETWORK_ONLY = 2,
  TOKEN_ONLY = 3,
}

function computeSearchStrength(
  token: IAccountToken,
  keywords: string[],
  network: IServerNetwork | undefined,
  // Original trimmed search string, set ONLY when the tokenizer split a
  // whitespace-free input (e.g. "usdt.tether-token.near"). Contract addresses
  // legitimately contain separator chars (TON base64url, NEAR dots, Move ::),
  // and per-word AND matching would never reassemble them — so an exact
  // full-string address hit short-circuits as matched.
  fullSearchKey?: string,
): {
  matched: boolean;
  strength: ESearchStrength;
  // TRUE when some keyword hits the network but NOT the token's own fields —
  // an EXPLICIT network qualifier ('eth' in "usdc eth"). A keyword hitting
  // both sides at once ('eth' vs the ETH token on Ethereum) is NOT a
  // qualifier: it is a symbol search that merely collides with a chain name.
  hasPureNetworkKeyword: boolean;
} {
  if (fullSearchKey && token.address?.toLowerCase() === fullSearchKey) {
    return {
      matched: true,
      strength: ESearchStrength.TOKEN_ONLY,
      hasPureNetworkKeyword: false,
    };
  }

  let anyTokenHit = false;
  let anyNetworkHit = false;
  let hasPureNetworkKeyword = false;

  for (const kw of keywords) {
    const hitToken = tokenFieldsContainKeyword(token, kw);
    const hitNetwork = networkFieldsContainKeyword(network, kw);
    if (!hitToken && !hitNetwork)
      return {
        matched: false,
        strength: ESearchStrength.TOKEN_ONLY,
        hasPureNetworkKeyword: false,
      };
    if (hitToken) anyTokenHit = true;
    // A keyword that also hits the token only counts as a network qualifier
    // when it names the network exactly; a substring hit on the chain code
    // must not lift an empty ETH@Cyber above held ETH on other chains.
    if (hitNetwork && (!hitToken || networkFieldsEqualKeyword(network, kw))) {
      anyNetworkHit = true;
    }
    if (hitNetwork && !hitToken) hasPureNetworkKeyword = true;
  }

  let strength = ESearchStrength.TOKEN_ONLY;
  if (anyTokenHit && anyNetworkHit) {
    strength = ESearchStrength.BOTH;
  } else if (anyNetworkHit) {
    strength = ESearchStrength.NETWORK_ONLY;
  }

  return { matched: true, strength, hasPureNetworkKeyword };
}

export function getFilteredTokenBySearchKey({
  tokens,
  searchKey,
  searchAll,
  searchTokenList,
  allowEmptyWhenBelowMinLength,
  aggregateTokenListMap,
  searchKeyLengthThreshold,
  networksMap,
  enableNetworkSearch,
  tokenFiatMap,
  localAggregateTokenListMap,
  flattenAggregateTokens,
}: {
  tokens: IAccountToken[];
  searchKey: string;
  searchAll?: boolean;
  searchTokenList?: IAccountToken[];
  allowEmptyWhenBelowMinLength?: boolean;
  aggregateTokenListMap?: Record<string, { tokens: IAccountToken[] }>;
  searchKeyLengthThreshold?: number;
  networksMap?: Record<string, IServerNetwork>;
  enableNetworkSearch?: boolean;
  tokenFiatMap?: Record<string, ITokenFiat>;
  localAggregateTokenListMap?: Record<string, { tokens: IAccountToken[] }>;
  // Search-mode aggregate flatten (Receive): output every matched sub row
  // instead of the grouped aggregate row. Off by default — all other callers
  // keep the grouped behavior.
  flattenAggregateTokens?: boolean;
}) {
  let mergedTokens = tokens;

  if (searchAll && searchTokenList) {
    // Only an aggregate that has a row in `tokens` can stand in for its
    // members (grouped row or flattened subs). The selector folds aggregate
    // rows from the enabled-network fan-out alone, so a backend hit whose
    // aggregate is absent — the account holds none of it on an enabled
    // network — must stay as a plain row or it disappears from the results.
    const presentAggregateKeys = new Set(
      tokens
        .filter((token) => token.isAggregateToken)
        .map((token) => token.$key),
    );
    const aggregateTokens: IAccountToken[] = [];
    // Members of ABSENT aggregates keep their backend hits as plain rows;
    // remember their config `order` so those rows rank the way the server
    // lists the members (Robinhood first for USDG) instead of backend order.
    const buildMemberKey = (token: IAccountToken) =>
      `${token.address}_${token.networkId ?? ''}`;
    const absentMemberOrderByKey = new Map<string, number>();
    Object.entries(aggregateTokenListMap ?? {}).forEach(
      ([aggregateKey, aggregate]) => {
        if (presentAggregateKeys.has(aggregateKey)) {
          aggregateTokens.push(...aggregate.tokens);
          return;
        }
        aggregate.tokens.forEach((member) => {
          if (!isNil(member.order)) {
            absentMemberOrderByKey.set(buildMemberKey(member), member.order);
          }
        });
      },
    );

    const filteredSearchTokenList = searchTokenList
      .filter(
        (token) =>
          !aggregateTokens.find(
            (t) =>
              t.address === token.address && t.networkId === token.networkId,
          ),
      )
      .map((token, index) => ({
        token,
        index,
        order:
          absentMemberOrderByKey.get(buildMemberKey(token)) ??
          Number.MAX_SAFE_INTEGER,
      }))
      // Config-ordered member hits first, everything else keeps backend order.
      .toSorted((a, b) => a.order - b.order || a.index - b.index)
      .map(({ token }) => token);

    mergedTokens = mergedTokens.concat(filteredSearchTokenList);
    mergedTokens = uniqBy(
      mergedTokens,
      (token) => `${token.address}_${token.networkId ?? ''}`,
    );
  }
  if (
    !searchKey ||
    searchKey.length < (searchKeyLengthThreshold ?? SEARCH_KEY_MIN_LENGTH)
  ) {
    return allowEmptyWhenBelowMinLength ? [] : mergedTokens;
  }

  const trimmedSearchKey = searchKey.trim().toLowerCase();

  if (!enableNetworkSearch) {
    return mergedTokens.filter((token) => {
      if (token.isAggregateToken) {
        const aggregateTokenList = aggregateTokenListMap?.[token.$key];
        if (
          aggregateTokenList?.tokens?.some(
            (t) => t.address?.toLowerCase() === trimmedSearchKey,
          )
        ) {
          return true;
        }
      }
      return tokenFieldsContainKeyword(token, trimmedSearchKey);
    });
  }

  const keywords = tokenizeTokenSearchKeywords(trimmedSearchKey);
  if (keywords.length === 0) return [];

  // A1 fallback: only a whitespace-free input can be a contract address the
  // tokenizer tore apart, so only then is the full-string check armed.
  const fullSearchKey =
    keywords.length > 1 && !/\s/.test(trimmedSearchKey)
      ? trimmedSearchKey
      : undefined;

  const results: Array<{
    token: IAccountToken;
    strength: ESearchStrength;
    exactSymbolHit: boolean;
  }> = [];

  const hasExactSymbolKeywordHit = (token: IAccountToken): boolean =>
    keywords.some(
      (kw) =>
        kw === token.symbol?.toLowerCase() ||
        kw === token.commonSymbol?.toLowerCase(),
    );

  for (const token of mergedTokens) {
    if (token.isAggregateToken) {
      const subTokens = aggregateTokenListMap?.[token.$key]?.tokens ?? [];

      const matchedSubs: Array<{
        token: IAccountToken;
        strength: ESearchStrength;
        exactSymbolHit: boolean;
        hasPureNetworkKeyword: boolean;
      }> = [];
      for (const sub of subTokens) {
        const network = networksMap?.[sub.networkId ?? ''];
        const { matched, strength, hasPureNetworkKeyword } =
          computeSearchStrength(sub, keywords, network, fullSearchKey);
        if (matched) {
          const localSub = localAggregateTokenListMap?.[
            token.$key
          ]?.tokens?.find((t) => t.networkId === sub.networkId);
          matchedSubs.push({
            token: localSub ?? sub,
            strength,
            exactSymbolHit: hasExactSymbolKeywordHit(localSub ?? sub),
            hasPureNetworkKeyword,
          });
        }
      }

      if (matchedSubs.length > 0) {
        if (flattenAggregateTokens) {
          // Search-mode flatten: every matched sub becomes its own
          // per-network row, whether or not the query carried an explicit
          // network qualifier. Owned copies were already substituted above.
          results.push(...matchedSubs);
        } else {
          // Split into network-specific sub rows ONLY on an EXPLICIT network
          // qualifier ('usdc eth'). A single word hitting a sub's token AND
          // network at once ('eth' = ETH symbol + Ethereum chain — same for
          // sol/trx/bnb/pol) is a symbol search: keep the aggregate row
          // grouped.
          const networkQualifiedMatches = matchedSubs.filter(
            (s) => s.hasPureNetworkKeyword,
          );
          if (networkQualifiedMatches.length > 0) {
            results.push(...networkQualifiedMatches);
          } else {
            results.push({
              token,
              // Rank the grouped row by its best sub match so a token+network
              // double-hit ('eth') is not buried at TOKEN_ONLY below every
              // network-qualified plain row.
              strength: Math.min(...matchedSubs.map((s) => s.strength)),
              exactSymbolHit: hasExactSymbolKeywordHit(token),
            });
          }
        }
      } else {
        const { matched, strength } = computeSearchStrength(
          token,
          keywords,
          undefined,
          fullSearchKey,
        );
        if (matched) {
          results.push({
            token,
            strength,
            exactSymbolHit: hasExactSymbolKeywordHit(token),
          });
        }
      }
    } else {
      const network = networksMap?.[token.networkId ?? ''];
      const { matched, strength } = computeSearchStrength(
        token,
        keywords,
        network,
        fullSearchKey,
      );
      if (matched) {
        results.push({
          token,
          strength,
          exactSymbolHit: hasExactSymbolKeywordHit(token),
        });
      }
    }
  }

  if (tokenFiatMap) {
    results.sort((a, b) => {
      // An exact symbol hit ("eth" → ETH, "usdt" → USDT) is the token the
      // user typed, so it outranks every includes hit (aUSDT) and every
      // network-only hit regardless of match strength or fiat: otherwise
      // "eth" buries ETH on other chains under every held token whose only
      // match is the Ethereum network name.
      if (a.exactSymbolHit !== b.exactSymbolHit) {
        return a.exactSymbolHit ? -1 : 1;
      }
      if (a.strength !== b.strength) return a.strength - b.strength;
      // A row without a fiat record (network disabled under All Networks, or
      // a backend hit) renders as zero, so it must rank as zero too — ranking
      // it below the zero-record rows would push a disabled network's member
      // behind every enabled one regardless of config order.
      const fa = new BigNumber(tokenFiatMap[a.token.$key]?.fiatValue ?? 0);
      const fb = new BigNumber(tokenFiatMap[b.token.$key]?.fiatValue ?? 0);
      return (fb.isNaN() ? new BigNumber(0) : fb).comparedTo(
        fa.isNaN() ? new BigNumber(0) : fa,
      );
    });
  }

  // Two server aggregate configs may share one sub token; emitting it twice
  // would collide FlashList keys. First occurrence wins, preserving sort.
  return uniqBy(
    results.map((r) => r.token),
    (token) => token.$key,
  );
}

export function sortTokensByFiatValue({
  tokens = [],
  map = {},
  sortDirection = 'desc',
}: {
  tokens: IAccountToken[];
  map?: {
    [key: string]: ITokenFiat;
  };
  sortDirection?: 'desc' | 'asc';
}) {
  return tokens.toSorted((a, b) => {
    const aFiat = new BigNumber(map[a.$key]?.fiatValue ?? -1);
    const bFiat = new BigNumber(map[b.$key]?.fiatValue ?? -1);

    if (sortDirection === 'desc') {
      return new BigNumber(bFiat.isNaN() ? -1 : bFiat).comparedTo(
        new BigNumber(aFiat.isNaN() ? -1 : aFiat),
      );
    }

    return new BigNumber(aFiat.isNaN() ? -1 : aFiat).comparedTo(
      new BigNumber(bFiat.isNaN() ? -1 : bFiat),
    );
  });
}

export function sortTokensByPrice({
  tokens,
  map = {},
  sortDirection = 'desc',
}: {
  tokens: IAccountToken[];
  map?: {
    [key: string]: ITokenFiat;
  };
  sortDirection?: 'desc' | 'asc';
}) {
  return tokens.toSorted((a, b) => {
    const aPrice = new BigNumber(map[a.$key]?.price ?? 0);
    const bPrice = new BigNumber(map[b.$key]?.price ?? 0);

    if (sortDirection === 'desc') {
      return new BigNumber(bPrice.isNaN() ? 0 : bPrice).comparedTo(
        new BigNumber(aPrice.isNaN() ? 0 : aPrice),
      );
    }

    return new BigNumber(aPrice.isNaN() ? 0 : aPrice).comparedTo(
      new BigNumber(bPrice.isNaN() ? 0 : bPrice),
    );
  });
}

export function sortTokensByName({
  tokens,
  sortDirection = 'desc',
}: {
  tokens: IAccountToken[];
  sortDirection?: 'desc' | 'asc';
}): IAccountToken[] {
  return tokens.toSorted((a, b) => {
    const aName = a.name?.toLowerCase() ?? '';
    const bName = b.name?.toLowerCase() ?? '';

    if (sortDirection === 'desc') {
      return bName.localeCompare(aName);
    }

    return aName.localeCompare(bName);
  });
}

// Members of a multi-chain token: owned members first so their accountId /
// balance win over the global config copy of the same network.
export function mergeAggregateTokenMembers({
  aggregateSubTokenList,
  allAggregateTokenList,
}: {
  aggregateSubTokenList?: IAccountToken[];
  allAggregateTokenList?: IAccountToken[];
}): IAccountToken[] {
  return uniqBy(
    [...(aggregateSubTokenList ?? []), ...(allAggregateTokenList ?? [])].filter(
      (token) => !!token.networkId,
    ),
    (token) => token.networkId,
  );
}

export function sortTokensByOrder({ tokens }: { tokens: IAccountToken[] }) {
  return tokens.toSorted((a, b) => {
    if (!isNil(a.order) && !isNil(b.order)) {
      return new BigNumber(a.order).comparedTo(b.order);
    }
    if (isNil(a.order) && !isNil(b.order)) {
      return 1;
    }
    if (!isNil(a.order) && isNil(b.order)) {
      return -1;
    }

    return 0;
  });
}

/**
 * Splits value-sorted tokens (zero or unavailable values last) into the list
 * and its low-value group the way the server splits one network: a token
 * worth under 0.1% of the total and under $1,000 (values are USD), a zero
 * value included, is low-value, and the list keeps at most
 * TOKEN_LIST_HIGH_VALUE_MAX rows. A token whose value is unavailable (no
 * price) is never low-value by amount; it only overflows the cap. Both groups
 * keep the input order.
 */
export function splitTokensByLowValue({
  tokens,
  map,
}: {
  tokens: IAccountToken[];
  map: Record<string, ITokenFiat | undefined>;
}): { tokens: IAccountToken[]; smallBalanceTokens: IAccountToken[] } {
  const lowValueBelow = BigNumber.min(
    sumFiatValuesFromTokens(tokens, map).times(TOKEN_LIST_LOW_VALUE_SHARE),
    TOKEN_LIST_LOW_VALUE_USD_MAX,
  );
  const listed: IAccountToken[] = [];
  const smallBalanceTokens: IAccountToken[] = [];
  for (const token of tokens) {
    const fiatValue = map[token.$key]?.fiatValue;
    const lowValue =
      isValidNumberValue(fiatValue) &&
      new BigNumber(fiatValue).lt(lowValueBelow);
    if (!lowValue && listed.length < TOKEN_LIST_HIGH_VALUE_MAX) {
      listed.push(token);
    } else {
      smallBalanceTokens.push(token);
    }
  }
  return { tokens: listed, smallBalanceTokens };
}

export function mergeDeriveTokenListMap({
  sourceMap,
  targetMap,
  mergeDeriveAssets,
}: {
  sourceMap: {
    [key: string]: ITokenFiat;
  };
  targetMap: {
    [key: string]: ITokenFiat;
  };
  mergeDeriveAssets?: boolean;
}) {
  const newTargetMap = { ...targetMap };
  mergeDeriveTokenListMapInto({
    sourceMap,
    targetMap: newTargetMap,
    mergeDeriveAssets,
  });
  return newTargetMap;
}

/** Append into a caller-owned map without copying its accumulated keys. */
export function mergeDeriveTokenListMapInto({
  sourceMap,
  targetMap,
  mergeDeriveAssets,
}: {
  sourceMap: Record<string, ITokenFiat>;
  targetMap: Record<string, ITokenFiat>;
  mergeDeriveAssets?: boolean;
}): void {
  if (mergeDeriveAssets) {
    forEach(sourceMap, (value, key) => {
      const keyArr = key.split('_');
      const groupDeriveKey = `${keyArr[0]}_${keyArr[keyArr.length - 1]}`;
      const previousToken = targetMap[groupDeriveKey];

      if (previousToken && !targetMap[key]) {
        // Raw entries can still alias a cache round; only the combined value
        // belongs to this merge and may be changed.
        const mergedToken = { ...previousToken };
        mergedToken.balance = new BigNumber(mergedToken.balance)
          .plus(value.balance)
          .toFixed();
        mergedToken.balanceParsed = new BigNumber(
          mergedToken.balanceParsed ?? 0,
        )
          .plus(value.balanceParsed ?? 0)
          .toFixed();
        mergedToken.frozenBalance = new BigNumber(
          mergedToken.frozenBalance ?? 0,
        )
          .plus(value.frozenBalance ?? 0)
          .toFixed();

        mergedToken.frozenBalanceParsed = new BigNumber(
          mergedToken.frozenBalanceParsed ?? 0,
        )
          .plus(value.frozenBalanceParsed ?? 0)
          .toFixed();

        mergedToken.totalBalance = new BigNumber(mergedToken.totalBalance ?? 0)
          .plus(value.totalBalance ?? 0)
          .toFixed();

        mergedToken.totalBalanceParsed = new BigNumber(
          mergedToken.totalBalanceParsed ?? 0,
        )
          .plus(value.totalBalanceParsed ?? 0)
          .toFixed();

        // Only write a partial sum when at least one participant has a valid
        // fiatValue. If every participant is unavailable, keep the merged
        // token's existing unavailable marker so TokenValueView still renders
        // '--' instead of a misleading $0.
        const mergedFiatValid = isValidNumberValue(mergedToken.fiatValue);
        const incomingFiatValid = isValidNumberValue(value.fiatValue);
        if (mergedFiatValid || incomingFiatValid) {
          mergedToken.fiatValue = new BigNumber(
            mergedFiatValid ? mergedToken.fiatValue : 0,
          )
            .plus(incomingFiatValid ? value.fiatValue : 0)
            .toFixed();
        }

        mergedToken.frozenBalanceFiatValue = new BigNumber(
          mergedToken.frozenBalanceFiatValue ?? 0,
        )
          .plus(value.frozenBalanceFiatValue ?? 0)
          .toFixed();

        mergedToken.totalBalanceFiatValue = new BigNumber(
          mergedToken.totalBalanceFiatValue ?? 0,
        )
          .plus(value.totalBalanceFiatValue ?? 0)
          .toFixed();

        targetMap[groupDeriveKey] = mergedToken;
      } else {
        targetMap[groupDeriveKey] = {
          ...value,
        };
      }
    });
  }

  // Raw keys override derived keys only after the whole source was folded.
  Object.assign(targetMap, sourceMap);
}

export function mergeNestedAggregateTokenMap({
  sourceMap,
  targetMap,
}: {
  sourceMap: {
    [key: string]: Record<string, ITokenFiat>;
  };
  targetMap: {
    [key: string]: Record<string, ITokenFiat>;
  };
}) {
  const newTargetMap = { ...targetMap };

  forEach(sourceMap, (networkMap, aggregateKey) => {
    if (newTargetMap[aggregateKey]) {
      newTargetMap[aggregateKey] = {
        ...newTargetMap[aggregateKey],
        ...networkMap,
      };
    } else {
      newTargetMap[aggregateKey] = { ...networkMap };
    }
  });

  return newTargetMap;
}

export function mergeAggregateTokenListMap({
  sourceMap,
  targetMap,
}: {
  sourceMap: {
    [key: string]: {
      tokens: IAccountToken[];
    };
  };
  targetMap: {
    [key: string]: {
      tokens: IAccountToken[];
    };
  };
}) {
  const newTargetMap = { ...targetMap };

  forEach(sourceMap, (value, key) => {
    const mergedTokenList = newTargetMap[key];
    if (mergedTokenList && mergedTokenList.tokens) {
      mergedTokenList.tokens = uniqBy(
        [...mergedTokenList.tokens, ...value.tokens],
        (token) => token.$key,
      );
    } else {
      newTargetMap[key] = {
        tokens: value.tokens,
      };
    }
  });

  return newTargetMap;
}

export function mergeDeriveTokenList({
  sourceTokens,
  targetTokens,
  mergeDeriveAssets,
}: {
  sourceTokens: IAccountToken[];
  targetTokens: IAccountToken[];
  mergeDeriveAssets?: boolean;
}) {
  let newTokens = targetTokens;

  if (mergeDeriveAssets) {
    forEach(sourceTokens, (token) => {
      const keyArr = token.$key.split('_');
      const mergedDeriveKey = `${keyArr[0]}_${keyArr[keyArr.length - 1]}`;

      if (!token.mergeAssets) {
        newTokens.push(token);
      } else if (!newTokens.find((item) => item.$key === mergedDeriveKey)) {
        newTokens.push({
          ...token,
          $key: mergedDeriveKey,
        });
      }
    });
  } else {
    newTokens = newTokens.concat(sourceTokens);
  }

  return newTokens;
}

export function equalTokenNoCaseSensitive({
  token1,
  token2,
}: {
  token1?: { networkId?: string; contractAddress?: string };
  token2?: { networkId?: string; contractAddress?: string };
}) {
  if (!token1 || !token2 || !token1.networkId || !token2.networkId) {
    return false;
  }
  if (token1?.networkId !== token2?.networkId) return false;
  const token1ContractAddress = normalizeTokenContractAddress({
    networkId: token1.networkId,
    contractAddress: token1.contractAddress,
  });
  const token2ContractAddress = normalizeTokenContractAddress({
    networkId: token2.networkId,
    contractAddress: token2.contractAddress,
  });
  return token1ContractAddress === token2ContractAddress;
}

export const checkWrappedTokenPair = ({
  fromToken,
  toToken,
}: {
  fromToken?: {
    networkId: string;
    contractAddress: string;
    isNative?: boolean;
  };
  toToken?: { networkId: string; contractAddress: string; isNative?: boolean };
}) => {
  if (
    !fromToken ||
    !toToken ||
    fromToken.networkId !== toToken.networkId ||
    fromToken.contractAddress === toToken.contractAddress
  ) {
    return false;
  }

  const fromTokenIsWrapped = wrappedTokens.find(
    ({ networkId, address }) =>
      networkId === fromToken.networkId &&
      (address.toLowerCase() === fromToken.contractAddress.toLowerCase() ||
        fromToken.isNative),
  );
  const toTokenIsWrapped = wrappedTokens.find(
    ({ networkId, address }) =>
      networkId === toToken.networkId &&
      (address.toLowerCase() === toToken.contractAddress.toLowerCase() ||
        toToken.isNative),
  );
  return !!fromTokenIsWrapped && !!toTokenIsWrapped;
};

export function nestAggregateTokensMap({
  aggregateTokenMap,
  networkId,
}: {
  aggregateTokenMap: Record<string, ITokenFiat>;
  networkId: string;
}): Record<string, Record<string, ITokenFiat>> {
  const result: Record<string, Record<string, ITokenFiat>> = {};

  Object.entries(aggregateTokenMap).forEach(([aggregateKey, tokenFiat]) => {
    result[aggregateKey] = {
      [networkId]: tokenFiat,
    };
  });

  return result;
}

/**
 * Sums each aggregate token's per-network member entries into one flattened
 * entry. `balance` / `fiatValue` / `frozen*` / `total*` are BigNumber.plus
 * summed as-is; `balanceParsed` scales EACH member by its own
 * `balanceMultiplier` before summing (scaled-UI / rebase tokens, OK-58046 Plan
 * A — cross-network members of one aggregate token can carry DIFFERENT
 * multipliers, so a single scalar multiplier is ill-defined on the summed
 * entry). The resulting `aggregated.balanceParsed` is already display-basis
 * and deliberately does NOT carry a `balanceMultiplier`, so downstream
 * display selectors pass it through unchanged (no double multiply). Verbatim
 * twin of `sumAggregateEntry` (kit-bg cellsPure/pure.ts) — keep both in sync.
 */
export function flattenAggregateTokensMap(aggregateTokensMap: {
  [key: string]: {
    [key: string]: ITokenFiat;
  };
}): { [key: string]: ITokenFiat } {
  const result: { [key: string]: ITokenFiat } = {};

  Object.entries(aggregateTokensMap).forEach(([aggregateKey, networkMap]) => {
    const networkEntries = Object.values(networkMap);
    if (networkEntries.length === 0) return;

    const firstEntry = networkEntries[0];
    const aggregated: ITokenFiat = {
      balance: '0',
      balanceParsed: '0',
      fiatValue: '0',
      price: firstEntry.price,
      price24h: firstEntry.price24h,
      // Inherit the currency basis from the source entries (all network
      // entries are normalized to the same basis, 'usd', before aggregation).
      // Without it the flattened entry has `currency: undefined`, so
      // <Currency sourceCurrency> falls back to the display currency and skips
      // the USD -> display conversion — leaving aggregated tokens (ETH, USDT,
      // USDC) showing raw USD numbers under a non-USD symbol.
      currency: firstEntry.currency,
    };

    let hasFiniteFiatValue = false;
    let fiatValueSum = new BigNumber(0);

    networkEntries.forEach((tokenFiat) => {
      aggregated.balance = new BigNumber(aggregated.balance)
        .plus(tokenFiat.balance)
        .toFixed();
      // Scale THIS member by its own multiplier before summing — the summed
      // entry has no single scalar multiplier of its own (see doc comment).
      aggregated.balanceParsed = new BigNumber(aggregated.balanceParsed)
        .plus(
          tokenRebaseUtils.applyBalanceMultiplier({
            amount: tokenFiat.balanceParsed,
            balanceMultiplier: tokenFiat.balanceMultiplier,
          }),
        )
        .toFixed();
      if (
        tokenFiat.fiatValue !== undefined &&
        tokenFiat.fiatValue !== null &&
        tokenFiat.fiatValue !== ''
      ) {
        const memberFiat = new BigNumber(tokenFiat.fiatValue);
        if (memberFiat.isFinite()) {
          fiatValueSum = fiatValueSum.plus(memberFiat);
          hasFiniteFiatValue = true;
        }
      }

      if (tokenFiat.frozenBalance) {
        aggregated.frozenBalance = new BigNumber(aggregated.frozenBalance ?? 0)
          .plus(tokenFiat.frozenBalance)
          .toFixed();
      }
      if (tokenFiat.frozenBalanceParsed) {
        aggregated.frozenBalanceParsed = new BigNumber(
          aggregated.frozenBalanceParsed ?? 0,
        )
          .plus(tokenFiat.frozenBalanceParsed)
          .toFixed();
      }
      if (tokenFiat.frozenBalanceFiatValue) {
        aggregated.frozenBalanceFiatValue = new BigNumber(
          aggregated.frozenBalanceFiatValue ?? 0,
        )
          .plus(tokenFiat.frozenBalanceFiatValue)
          .toFixed();
      }
      if (tokenFiat.totalBalance) {
        aggregated.totalBalance = new BigNumber(aggregated.totalBalance ?? 0)
          .plus(tokenFiat.totalBalance)
          .toFixed();
      }
      if (tokenFiat.totalBalanceParsed) {
        aggregated.totalBalanceParsed = new BigNumber(
          aggregated.totalBalanceParsed ?? 0,
        )
          .plus(tokenFiat.totalBalanceParsed)
          .toFixed();
      }
      if (tokenFiat.totalBalanceFiatValue) {
        aggregated.totalBalanceFiatValue = new BigNumber(
          aggregated.totalBalanceFiatValue ?? 0,
        )
          .plus(tokenFiat.totalBalanceFiatValue)
          .toFixed();
      }
    });

    aggregated.fiatValue = hasFiniteFiatValue
      ? fiatValueSum.toFixed()
      : firstEntry.fiatValue;

    result[aggregateKey] = aggregated;
  });

  return result;
}

// Pre-merges same-network responses in the all-networks fan-out: merge-derive
// networks (BTC/LTC-like, `getDefaultDeriveTypeVisibleNetworks`) enumerate one
// child request PER DERIVE ACCOUNT, so their responses arrive as N slices of
// the same network. Home collapses those with the derive merge
// (`getMergedDeriveTokenData` — `mergeAssets` rows rewrite to the
// `first_last` group $key, fiat sums per group key); without it the selector
// would list every derive path as its own row. Groups keep first-seen order;
// single-response groups whose rows carry `mergeAssets` also pass through the
// merge so their $keys match the home/group shape.
function mergeDeriveSelectorResponsesByNetwork(
  responses: IFetchAccountTokensResp[],
): IFetchAccountTokensResp[] {
  // Map iteration is insertion-ordered, so grouping by networkId already keeps
  // first-seen order — no parallel key array is needed.
  const groups = new Map<string, IFetchAccountTokensResp[]>();
  responses.forEach((r, index) => {
    // Responses without a networkId can never merge — key them uniquely.
    const key = r.networkId ?? `__no-network-${index}`;
    const group = groups.get(key);
    if (group) {
      group.push(r);
    } else {
      groups.set(key, [r]);
    }
  });

  const result: IFetchAccountTokensResp[] = [];
  for (const group of groups.values()) {
    const networkId = group[0]?.networkId;
    const hasMergeAssets =
      !!networkId &&
      group.some(
        (r) =>
          r.tokens.data.some((t) => t.mergeAssets) ||
          r.smallBalanceTokens.data.some((t) => t.mergeAssets),
      );
    if (!networkId || (group.length <= 1 && !hasMergeAssets)) {
      result.push(...group);
    } else {
      result.push(
        mergeDeriveSelectorResponseGroup({ group, networkId, hasMergeAssets }),
      );
    }
  }
  return result;
}

function mergeDeriveSelectorResponseGroup({
  group,
  networkId,
  hasMergeAssets,
}: {
  group: IFetchAccountTokensResp[];
  networkId: string;
  hasMergeAssets: boolean;
}): IFetchAccountTokensResp {
  const merged = getMergedDeriveTokenData({
    data: group,
    mergeDeriveAssetsEnabled: hasMergeAssets,
  });
  // `merged.aggregateTokenMap` is nested (aggKey -> networkId -> fiat) for
  // this single-network group — un-nest back to the FLAT per-response shape.
  const flatAggregateTokenMap: Record<string, ITokenFiat> = {};
  Object.entries(merged.aggregateTokenMap).forEach(([aggregateKey, byNet]) => {
    const fiat = byNet[networkId];
    if (fiat) {
      flatAggregateTokenMap[aggregateKey] = fiat;
    }
  });

  return {
    networkId,
    accountId: group[0]?.accountId,
    tokens: {
      data: merged.tokenList.tokens,
      keys: merged.tokenList.keys,
      map: merged.tokenListMap,
      fiatValue: merged.tokenList.fiatValue,
    },
    smallBalanceTokens: {
      data: merged.smallBalanceTokenList.smallBalanceTokens,
      keys: merged.smallBalanceTokenList.keys,
      map: merged.smallBalanceTokenListMap,
      fiatValue: merged.smallBalanceTokenList.fiatValue,
    },
    riskTokens: {
      data: merged.riskyTokenList.riskyTokens,
      keys: merged.riskyTokenList.keys,
      map: merged.riskyTokenListMap,
      fiatValue: merged.riskyTokenList.fiatValue,
    },
    aggregateTokenMap: Object.keys(flatAggregateTokenMap).length
      ? flatAggregateTokenMap
      : undefined,
    aggregateTokenListMap: Object.keys(merged.aggregateTokenListMap).length
      ? merged.aggregateTokenListMap
      : undefined,
  };
}

// Aggregate-group map keyed by aggregate `$key`: the common (grouped) row plus
// its per-network member rows. Shared by the selector merge's return shape and
// its internal accumulator.
type ISelectorAggregateTokenListMap = Record<
  string,
  {
    commonToken: IAccountToken;
    tokens: IAccountToken[];
  }
>;

// Merges the token-selector self-fetch responses (one per network in
// all-networks mode, exactly one in single-network mode) into the shape the
// selector threads into TokenListView. Each response's `aggregateTokenMap` is
// FLAT ($key -> ITokenFiat) and scoped to that response's networkId, and each
// response may repeat the SAME aggregate common row ($key) that another
// network already contributed — so aggregate rows dedupe by $key across
// responses/buckets while their per-network fiat nests by networkId and
// re-flattens with the home sum semantics.
//
// `aggregateTokenConfigMapRawData` (all-networks fan-out only): the per-network
// child responses carry RAW rows — aggregation is CLIENT-side authority in
// all-networks mode (the same `buildAggregateTokenListData` walk the home
// per-network handler runs). When provided, raw member rows fold out of the
// list into ONE common row per aggregate while their fiat joins the nested map.
export function buildSelectorTokenListFromResponses({
  responses,
  aggregateTokenConfigMapRawData,
}: {
  responses: IFetchAccountTokensResp[];
  aggregateTokenConfigMapRawData?: Record<string, IAggregateToken>;
}): {
  tokens: IAccountToken[];
  smallBalanceTokens: IAccountToken[];
  tokenListMap: Record<string, ITokenFiat>;
  aggregateTokenFiatMap: Record<string, ITokenFiat>;
  aggregateTokenListMap: ISelectorAggregateTokenListMap;
} {
  // Pre-merge same-network derive-account slices to the home group shape BEFORE
  // the aggregate fold / concat. Run unconditionally (not just when
  // `responses.length > 1`): a single-response fan-out whose rows carry
  // `mergeAssets` (BTC/LTC-like network with exactly one derive account) must
  // still rewrite its derive `$key` to the home group shape, because home always
  // runs the derive merge regardless of response count — gating on the response
  // count would leave the selector's `$key` diverging from home for that edge
  // case. `mergeDeriveSelectorResponsesByNetwork` already passes pure
  // single-network, no-`mergeAssets` responses through verbatim, so this is a
  // no-op for the common single-network path.
  const normalizedResponses = mergeDeriveSelectorResponsesByNetwork(responses);

  const tokens: IAccountToken[] = [];
  const smallBalanceTokens: IAccountToken[] = [];
  const tokenListMap: Record<string, ITokenFiat> = {};
  const nestedAggregateTokenMap: Record<
    string,
    Record<string, ITokenFiat>
  > = {};
  const seenAggregateTokenKeys = new Set<string>();
  // Accumulates ACROSS responses so each aggregate keeps ONE common row while
  // members from every network append to its sub-token list (home semantics).
  let aggregateTokenListMap: ISelectorAggregateTokenListMap = {};
  // FLAT per-network aggregate fiat contributed by the CURRENT response's folded
  // members; reset at the top of each response iteration.
  let responseAggregateTokenMap: Record<string, ITokenFiat> = {};

  // Declared once outside the response loop (not per-iteration, so it never
  // trips no-loop-func); it reads/writes the two accumulators above via closure.
  const appendTokens = (
    source: IAccountToken[],
    target: IAccountToken[],
    responseNetworkId: string | undefined,
    responseTokenMap: Record<string, ITokenFiat>,
  ) => {
    for (const token of source) {
      if (token.isAggregateToken) {
        if (!seenAggregateTokenKeys.has(token.$key)) {
          seenAggregateTokenKeys.add(token.$key);
          target.push(token);
        }
      } else if (aggregateTokenConfigMapRawData && responseNetworkId) {
        // Cheap membership check FIRST: `buildAggregateTokenListData` shallow-
        // copies both accumulator maps before it tests membership, so calling
        // it for every raw row (the majority in all-networks mode) would be
        // O(rows × aggregates). Only fold when the config carries this token.
        const aggregateConfig =
          aggregateTokenConfigMapRawData[
            buildAggregateTokenMapKeyForAggregateConfig({
              networkId: responseNetworkId,
              tokenAddress: token.address,
            })
          ];
        if (aggregateConfig) {
          const data = buildAggregateTokenListData({
            networkId: responseNetworkId,
            accountId: token.accountId ?? '',
            token,
            tokenMap: responseTokenMap,
            aggregateTokenListMap,
            aggregateTokenMap: responseAggregateTokenMap,
            aggregateTokenConfigMapRawData,
            networkName: token.networkName ?? '',
          });
          aggregateTokenListMap = data.aggregateTokenListMap;
          responseAggregateTokenMap = data.aggregateTokenMap;
        } else {
          target.push(token);
        }
      } else {
        target.push(token);
      }
    }
  };

  for (const r of normalizedResponses) {
    const responseNetworkId = r.networkId;
    const responseTokenMap = { ...r.tokens.map, ...r.smallBalanceTokens.map };
    responseAggregateTokenMap = {};

    appendTokens(r.tokens.data, tokens, responseNetworkId, responseTokenMap);
    appendTokens(
      r.smallBalanceTokens.data,
      smallBalanceTokens,
      responseNetworkId,
      responseTokenMap,
    );
    Object.assign(tokenListMap, r.tokens.map, r.smallBalanceTokens.map);

    if (responseNetworkId) {
      // Client-folded member fiat first, then the response's own (server) flat
      // map — server wins per (aggKey, networkId) slot on collision. Mutate the
      // nested slot in place (it is function-local) rather than rebuilding it.
      const flatAggregateFiat = {
        ...responseAggregateTokenMap,
        ...r.aggregateTokenMap,
      };
      for (const [aggregateKey, fiat] of Object.entries(flatAggregateFiat)) {
        const slot = nestedAggregateTokenMap[aggregateKey] ?? {};
        slot[responseNetworkId] = fiat;
        nestedAggregateTokenMap[aggregateKey] = slot;
      }
    }
  }

  // Append ONE common row per client-folded aggregate (deduped against any
  // aggregate rows a response already carried).
  Object.values(aggregateTokenListMap).forEach(({ commonToken }) => {
    if (!seenAggregateTokenKeys.has(commonToken.$key)) {
      seenAggregateTokenKeys.add(commonToken.$key);
      tokens.push(commonToken);
    }
  });

  const aggregateTokenFiatMap = flattenAggregateTokensMap(
    nestedAggregateTokenMap,
  );

  // Client-folded aggregate common rows are appended AFTER the loop, so any
  // fold requires the value re-sort even for a single response (all-networks
  // mode with exactly one enabled network) — otherwise the aggregate rows
  // would always sink to the list tail regardless of their summed value.
  const hasClientFoldedAggregates =
    Object.keys(aggregateTokenListMap).length > 0;

  const sortMap = { ...tokenListMap, ...aggregateTokenFiatMap };

  // Single-network selector with NO client fold: one network's server high/low
  // split is already globally coherent, so return the two buckets verbatim (the
  // server order), matching the single-network selector live shape and home's
  // single-network display. The client-folded case does NOT early-return here:
  // its common rows were appended to `tokens` out of value order (above), so the
  // two buckets are no longer coherent and it MUST fall through to the global
  // concat -> sort -> re-split below — a within-bucket sort would strand a
  // low-value folded aggregate in the high bucket ahead of higher-value
  // small-balance rows (TokenListView renders `tokens ++ smallBalanceTokens` as
  // a plain concat). Home's all-networks merge re-splits globally regardless of
  // response count, so folding through the same path keeps the selector's order
  // identical to home's for this single-response edge case.
  if (normalizedResponses.length <= 1 && !hasClientFoldedAggregates) {
    return {
      tokens,
      smallBalanceTokens,
      tokenListMap,
      aggregateTokenFiatMap,
      aggregateTokenListMap,
    };
  }

  // Multi-network fan-out (AND the single-response client-folded case above):
  // mirror Home's all-networks merge
  // (`buildMergedAllNetworkSnapshot`). The per-network high/low split the server
  // returns is NOT globally coherent — one network's `smallBalanceTokens` can
  // be worth more than another network's `tokens`, and TokenListView renders
  // as a PLAIN concat of the two buckets (no re-sort). Concat BOTH buckets,
  // value-sort once globally, push the zero/unavailable-value tail to a stable
  // `order` sort, then re-split with Home's rule (`splitTokensByLowValue`),
  // the way the server splits one network. The concatenated list then reads
  // like a single-network selector: priced assets by value, tokens without a
  // price, then low-value ones by value — no high-value asset stranded below
  // a low-value one, and no floor/live reshuffle across the bucket boundary.
  let mergedTokens = sortTokensByFiatValue({
    tokens: [...tokens, ...smallBalanceTokens],
    map: sortMap,
  });
  const zeroBalanceIndex = mergedTokens.findIndex((token) =>
    isUnavailableOrZeroFiatValue(sortMap[token.$key]?.fiatValue),
  );
  if (zeroBalanceIndex > -1) {
    mergedTokens = [
      ...mergedTokens.slice(0, zeroBalanceIndex),
      ...sortTokensByOrder({ tokens: mergedTokens.slice(zeroBalanceIndex) }),
    ];
  }
  return {
    ...splitTokensByLowValue({ tokens: mergedTokens, map: sortMap }),
    tokenListMap,
    aggregateTokenFiatMap,
    aggregateTokenListMap,
  };
}

export function getMergedDeriveTokenData(params: {
  data: IFetchAccountTokensResp[];
  mergeDeriveAssetsEnabled: boolean;
}) {
  const { data, mergeDeriveAssetsEnabled } = params;

  let aggregateTokenMap: Record<string, Record<string, ITokenFiat>> = {};
  let aggregateTokenListMap: Record<
    string,
    {
      tokens: IAccountToken[];
    }
  > = {};

  const tokenList: {
    tokens: IAccountToken[];
    keys: string;
    fiatValue: string;
  } = {
    tokens: [],
    keys: '',
    fiatValue: '0',
  };

  const smallBalanceTokenList: {
    smallBalanceTokens: IAccountToken[];
    keys: string;
    fiatValue: string;
  } = {
    smallBalanceTokens: [],
    keys: '',
    fiatValue: '0',
  };

  const riskyTokenList: {
    riskyTokens: IAccountToken[];
    keys: string;
    fiatValue: string;
  } = {
    riskyTokens: [],
    keys: '',
    fiatValue: '0',
  };

  let tokenListMap: {
    [key: string]: ITokenFiat;
  } = {};

  let smallBalanceTokenListMap: {
    [key: string]: ITokenFiat;
  } = {};

  let riskyTokenListMap: {
    [key: string]: ITokenFiat;
  } = {};

  const allTokenList: {
    tokens: IAccountToken[];
    keys: string;
    fiatValue: string;
  } = {
    tokens: [],
    keys: '',
    fiatValue: '0',
  };
  let allTokenListMap: {
    [key: string]: ITokenFiat;
  } = {};
  data.forEach((r) => {
    tokenList.fiatValue = new BigNumber(tokenList.fiatValue)
      .plus(r.tokens.fiatValue ?? '0')
      .toFixed();
    smallBalanceTokenList.fiatValue = new BigNumber(
      smallBalanceTokenList.fiatValue ?? '0',
    )
      .plus(r.smallBalanceTokens.fiatValue ?? '0')
      .toFixed();
    riskyTokenList.fiatValue = new BigNumber(riskyTokenList.fiatValue ?? '0')
      .plus(r.riskTokens.fiatValue ?? '0')
      .toFixed();

    tokenList.tokens = mergeDeriveTokenList({
      sourceTokens: r.tokens.data,
      targetTokens: tokenList.tokens,
      mergeDeriveAssets: mergeDeriveAssetsEnabled,
    });

    tokenList.keys = `${tokenList.keys}_${r.tokens.keys}`;

    tokenListMap = mergeDeriveTokenListMap({
      sourceMap: r.tokens.map,
      targetMap: tokenListMap,
      mergeDeriveAssets: mergeDeriveAssetsEnabled,
    });

    smallBalanceTokenList.smallBalanceTokens = mergeDeriveTokenList({
      sourceTokens: r.smallBalanceTokens.data,
      targetTokens: smallBalanceTokenList.smallBalanceTokens,
      mergeDeriveAssets: mergeDeriveAssetsEnabled,
    });

    smallBalanceTokenList.keys = `${smallBalanceTokenList.keys}_${r.smallBalanceTokens.keys}`;

    smallBalanceTokenListMap = mergeDeriveTokenListMap({
      sourceMap: r.smallBalanceTokens.map,
      targetMap: smallBalanceTokenListMap,
      mergeDeriveAssets: mergeDeriveAssetsEnabled,
    });

    riskyTokenList.riskyTokens = mergeDeriveTokenList({
      sourceTokens: r.riskTokens.data,
      targetTokens: riskyTokenList.riskyTokens,
      mergeDeriveAssets: mergeDeriveAssetsEnabled,
    });

    riskyTokenList.riskyTokens = riskyTokenList.riskyTokens.concat(
      r.riskTokens.data,
    );
    riskyTokenList.keys = `${riskyTokenList.keys}_${r.riskTokens.keys}`;

    riskyTokenListMap = mergeDeriveTokenListMap({
      sourceMap: r.riskTokens.map,
      targetMap: riskyTokenListMap,
      mergeDeriveAssets: mergeDeriveAssetsEnabled,
    });

    if (r.aggregateTokenMap) {
      const nestedAggregateTokenMap = nestAggregateTokensMap({
        aggregateTokenMap: r.aggregateTokenMap,
        networkId: r.networkId ?? '',
      });
      aggregateTokenMap = mergeNestedAggregateTokenMap({
        sourceMap: nestedAggregateTokenMap,
        targetMap: aggregateTokenMap,
      });
    }

    if (r.aggregateTokenListMap) {
      aggregateTokenListMap = mergeAggregateTokenListMap({
        sourceMap: r.aggregateTokenListMap,
        targetMap: aggregateTokenListMap,
      });
    }
  });

  allTokenList.tokens = [
    ...tokenList.tokens,
    ...smallBalanceTokenList.smallBalanceTokens,
    ...riskyTokenList.riskyTokens,
  ];
  allTokenList.keys = `${tokenList.keys}_${smallBalanceTokenList.keys}_${riskyTokenList.keys}`;

  allTokenList.fiatValue = new BigNumber(allTokenList.fiatValue)
    .plus(tokenList.fiatValue)
    .plus(smallBalanceTokenList.fiatValue)
    .plus(riskyTokenList.fiatValue)
    .toFixed();

  allTokenListMap = {
    ...tokenListMap,
    ...smallBalanceTokenListMap,
    ...riskyTokenListMap,
    ...flattenAggregateTokensMap(aggregateTokenMap),
  };

  return {
    tokenList,
    smallBalanceTokenList,
    riskyTokenList,
    tokenListMap,
    smallBalanceTokenListMap,
    riskyTokenListMap,
    aggregateTokenMap,
    allTokenList,
    allTokenListMap,
    aggregateTokenListMap,
  };
}

export function getTokenPriceChangeStyle({
  priceChange,
}: {
  priceChange: number;
}) {
  let changeColor = '$textSubdued';
  let showPlusMinusSigns = false;
  const priceChangeBN = new BigNumber(priceChange);
  if (priceChangeBN.isGreaterThan(0)) {
    changeColor = '$textSuccess';
    showPlusMinusSigns = true;
  } else if (priceChangeBN.isLessThan(0)) {
    changeColor = '$textCritical';
    showPlusMinusSigns = true;
  }
  return {
    changeColor,
    showPlusMinusSigns,
  };
}

export function buildTokenListMapKey(params: {
  networkId: string;
  accountAddress: string;
  tokenAddress: string;
}) {
  const { networkId, accountAddress, tokenAddress } = params;
  return `${networkId}_${accountAddress}_${tokenAddress}`;
}

export function buildAggregateTokenMapKeyForAggregateConfig(params: {
  networkId: string;
  tokenAddress: string;
}) {
  const { networkId, tokenAddress } = params;
  return `${networkId}_${tokenAddress.toLowerCase()}`;
}

export function buildAggregateTokenListMapKeyForTokenList(params: {
  commonSymbol: string;
  networkId?: string;
}) {
  const { commonSymbol, networkId } = params;
  return `aggregate_${commonSymbol}_${networkId ?? ''}`;
}

export function buildAggregateTokenListData(params: {
  networkId: string;
  accountId: string;
  token: IAccountToken;
  tokenMap: Record<string, ITokenFiat>;
  aggregateTokenListMap: Record<
    string,
    {
      commonToken: IAccountToken;
      tokens: IAccountToken[];
    }
  >;
  aggregateTokenMap: Record<string, ITokenFiat>;
  aggregateTokenConfigMapRawData: Record<string, IAggregateToken>;
  networkName: string;
}) {
  const {
    networkId,
    accountId,
    tokenMap,
    aggregateTokenListMap,
    aggregateTokenMap,
    token,
    aggregateTokenConfigMapRawData,
    networkName,
  } = params;

  const newAggregateTokenListMap = { ...aggregateTokenListMap };
  const newAggregateTokenMap = { ...aggregateTokenMap };
  let isAggregateToken = false;

  const aggregateToken =
    aggregateTokenConfigMapRawData[
      buildAggregateTokenMapKeyForAggregateConfig({
        networkId,
        tokenAddress: token.address,
      })
    ];

  if (aggregateToken) {
    isAggregateToken = true;
    const aggregateTokenListMapKey = buildAggregateTokenListMapKeyForTokenList({
      commonSymbol: aggregateToken.commonSymbol ?? '',
    });

    if (!newAggregateTokenListMap[aggregateTokenListMapKey]) {
      newAggregateTokenListMap[aggregateTokenListMapKey] = {
        commonToken: {
          ...token,
          accountId,
          networkId: AGGREGATE_TOKEN_MOCK_NETWORK_ID,
          address: aggregateTokenListMapKey,
          $key: aggregateTokenListMapKey,
          isAggregateToken: true,
          commonSymbol: aggregateToken.commonSymbol,
          logoURI: aggregateToken.logoURI,
          name: aggregateToken.name,
        },
        tokens: [
          {
            ...token,
            accountId,
            networkId,
            order: aggregateToken.order,
            commonSymbol: aggregateToken.commonSymbol,
            networkName,
            logoURI: aggregateToken.logoURI,
          },
        ],
      };
    } else {
      // Later members must carry the same config metadata as the first one:
      // the token selector folds every network into one accumulated map, and
      // `sortTokensByOrder` would otherwise leave members without `order` in
      // response-arrival order.
      newAggregateTokenListMap[aggregateTokenListMapKey].tokens.push({
        ...token,
        accountId,
        networkId,
        order: aggregateToken.order,
        commonSymbol: aggregateToken.commonSymbol,
        networkName,
        logoURI: aggregateToken.logoURI,
      });
    }

    newAggregateTokenMap[aggregateTokenListMapKey] = {
      ...tokenMap[token.$key],
    };
  }

  return {
    isAggregateToken,
    aggregateTokenListMap: newAggregateTokenListMap,
    aggregateTokenMap: newAggregateTokenMap,
  };
}

export function buildLocalAggregateTokenMapKey({
  networkId,
  accountId,
}: {
  networkId: string;
  accountId: string;
}) {
  return `${networkId}_${accountId}`;
}

export function buildHomeDefaultTokenMapKey({
  networkId,
  symbol,
}: {
  networkId: string;
  symbol: string;
}) {
  const networkIdKey =
    networkId === getNetworkIdsMap().onekeyall
      ? AGGREGATE_TOKEN_MOCK_NETWORK_ID
      : networkId;

  return `${networkIdKey}_${symbol}`;
}

export function sortTokensCommon({
  tokens = [],
  tokenListMap = {},
}: {
  tokens: IAccountToken[];
  tokenListMap: {
    [key: string]: ITokenFiat;
  };
}) {
  // sort tokens by Fiat Value
  let sortedTokens = sortTokensByFiatValue({
    tokens,
    map: tokenListMap,
  });

  const negativeIndex = sortedTokens.findIndex((t) =>
    new BigNumber(tokenListMap[t.$key]?.fiatValue ?? -1).isNegative(),
  );

  const zeroIndex = sortedTokens.findIndex((t) =>
    new BigNumber(tokenListMap[t.$key]?.fiatValue ?? -1).isZero(),
  );

  // sort zero/none fiat value tokens by order
  if (negativeIndex > -1 || zeroIndex > -1) {
    let tokensWithNonZeroBalance: IAccountToken[] = [];
    let tokensWithZeroBalance: IAccountToken[] = [];
    let tokensWithoutBalance: IAccountToken[] = [];

    if (negativeIndex > -1) {
      const tokensWithBalance = sortedTokens.slice(0, negativeIndex);
      tokensWithoutBalance = sortedTokens.slice(negativeIndex);
      if (zeroIndex > -1) {
        tokensWithNonZeroBalance = tokensWithBalance.slice(0, zeroIndex);
        tokensWithZeroBalance = tokensWithBalance.slice(zeroIndex);
      } else {
        tokensWithNonZeroBalance = tokensWithBalance;
      }
    } else if (zeroIndex > -1) {
      tokensWithNonZeroBalance = sortedTokens.slice(0, zeroIndex);
      tokensWithZeroBalance = sortedTokens.slice(zeroIndex);
    }

    tokensWithZeroBalance = sortTokensByOrder({
      tokens: tokensWithZeroBalance,
    });

    tokensWithoutBalance = sortTokensByOrder({
      tokens: tokensWithoutBalance,
    });

    sortedTokens = [
      ...tokensWithNonZeroBalance,
      ...tokensWithZeroBalance,
      ...tokensWithoutBalance,
    ];
  }

  return sortedTokens;
}

export function checkIsOnlyOneTokenHasBalance({
  aggregateTokenList,
  allAggregateTokenList,
  tokenMap,
}: {
  tokenMap: Record<string, ITokenFiat>;
  aggregateTokenList: IAccountToken[];
  allAggregateTokenList: IAccountToken[];
}) {
  let tokenHasBalance: IAccountToken | undefined;
  let tokenHasBalanceCount = 0;

  if (
    tokenMap &&
    aggregateTokenList.length > 1 &&
    allAggregateTokenList.length === 0
  ) {
    aggregateTokenList.forEach((t) => {
      if (new BigNumber(tokenMap[t.$key]?.fiatValue ?? -1).gt(0)) {
        tokenHasBalance = t;
        tokenHasBalanceCount += 1;
      }
    });
  }

  return {
    tokenHasBalance: tokenHasBalanceCount > 1 ? undefined : tokenHasBalance,
    tokenHasBalanceCount,
  };
}

export function filterAccountTokenListByLimit({
  tokenList,
  smallBalanceTokenList,
  riskyTokenList,
  limit,
  tokenListMap,
}: {
  tokenList: IAccountToken[];
  smallBalanceTokenList: IAccountToken[];
  riskyTokenList: IAccountToken[];
  limit: number;
  tokenListMap: Record<string, ITokenFiat>;
}) {
  let filteredTokenList = tokenList;
  let filteredSmallBalanceTokenList = smallBalanceTokenList;
  let filteredRiskyTokenList = riskyTokenList;
  let filteredTokenListMap: Record<string, ITokenFiat> = {};

  const totalTokens =
    tokenList.length + smallBalanceTokenList.length + riskyTokenList.length;
  if (totalTokens > limit) {
    const trimList = (
      list: IAccountToken[],
      removeCount: number,
    ): [IAccountToken[], number] => {
      if (removeCount <= 0 || list.length === 0) {
        return [list, 0];
      }
      const remainingLength = Math.max(list.length - removeCount, 0);
      const trimmedList = list.slice(0, remainingLength);
      return [trimmedList, list.length - trimmedList.length];
    };

    let tokensToRemove = totalTokens - limit;
    let removedCount = 0;

    [filteredRiskyTokenList, removedCount] = trimList(
      filteredRiskyTokenList,
      tokensToRemove,
    );
    tokensToRemove -= removedCount;

    [filteredSmallBalanceTokenList, removedCount] = trimList(
      filteredSmallBalanceTokenList,
      tokensToRemove,
    );
    tokensToRemove -= removedCount;

    [filteredTokenList, removedCount] = trimList(
      filteredTokenList,
      tokensToRemove,
    );

    filteredTokenListMap = {};
    const retainedTokens = [
      ...filteredTokenList,
      ...filteredSmallBalanceTokenList,
      ...filteredRiskyTokenList,
    ];
    for (const token of retainedTokens) {
      filteredTokenListMap[token.$key] = tokenListMap[token.$key] ?? {};
    }
  } else {
    filteredTokenListMap = tokenListMap;
  }
  return {
    filteredTokenList,
    filteredSmallBalanceTokenList,
    filteredRiskyTokenList,
    filteredTokenListMap,
  };
}

export type ITokenKeyMissingFromMap = {
  group: 'tokens' | 'smallBalanceTokens' | 'riskTokens';
  $key: string;
  symbol: string;
};

/**
 * Rows of a token-list response that have no entry in their own group's
 * `map`. Home renders such a row with a "--" price and an empty balance /
 * value column (OK-66042), and nothing on the client side can recover the
 * missing fiat, so the mismatch is worth logging at the response boundary.
 */
export function findTokenKeysMissingFromMap(
  resp: Pick<
    IFetchAccountTokensResp,
    'tokens' | 'smallBalanceTokens' | 'riskTokens'
  >,
): ITokenKeyMissingFromMap[] {
  const missing: ITokenKeyMissingFromMap[] = [];
  (['tokens', 'smallBalanceTokens', 'riskTokens'] as const).forEach((group) => {
    const tokenData = resp[group];
    const map = tokenData?.map ?? {};
    (tokenData?.data ?? []).forEach((token) => {
      if (token.$key && !map[token.$key]) {
        missing.push({ group, $key: token.$key, symbol: token.symbol ?? '' });
      }
    });
  });
  return missing;
}

export function calculateAccountTokensValue({
  accountId,
  networkId,
  tokensWorth,
  mergeDeriveAssetsEnabled,
}: {
  accountId: string;
  networkId: string;
  tokensWorth: {
    worth: Record<string, string>;
    createAtNetworkWorth: string;
    accountId: string;
    initialized: boolean;
    updateAll?: boolean;
  };
  mergeDeriveAssetsEnabled: boolean;
}): string {
  const sumValues = (values: string[]) =>
    values
      .reduce<BigNumber>((acc, cur) => acc.plus(cur), new BigNumber(0))
      .toFixed();

  if (networkUtils.isAllNetwork({ networkId }) || mergeDeriveAssetsEnabled) {
    return sumValues(Object.values(tokensWorth.worth));
  }

  const key = accountUtils.buildAccountValueKey({ accountId, networkId });
  return tokensWorth.worth[key] ?? Object.values(tokensWorth.worth)[0] ?? '0';
}

/**
 * The All Networks worth map restricted to the accounts of the current run.
 *
 * Per-network settles merge their key into the map and only an `updateAll`
 * commit replaces it, so after an enabled-network change the disabled
 * network's key survives until that commit — and for good when the run's
 * cache probe misses and every request then fails. Returns `worth` itself
 * when no key is dropped, so callers can skip the write.
 */
export function retainAccountsWorth({
  worth,
  accountValueKeys,
}: {
  worth: Record<string, string>;
  accountValueKeys: ReadonlySet<string>;
}): Record<string, string> {
  const entries = Object.entries(worth);
  if (entries.every(([key]) => accountValueKeys.has(key))) {
    return worth;
  }
  return Object.fromEntries(
    entries.filter(([key]) => accountValueKeys.has(key)),
  );
}

export function validateTokenAmount({
  token,
  amount,
  allowEmpty = false,
  allowNegative = false,
  allowZero = true,
  minAmount,
  maxAmount,
  customErrorMessages,
}: {
  token: IToken;
  amount: string;
  allowEmpty?: boolean;
  allowNegative?: boolean;
  allowZero?: boolean;
  minAmount?: string;
  maxAmount?: string;
  customErrorMessages?: {
    emptyAmount?: string;
    invalidAmount?: string;
    negativeAmount?: string;
    zeroAmount?: string;
    minAmount?: string;
    maxAmount?: string;
    decimalPlaces?: string;
  };
}) {
  if (isUndefined(token.decimals)) {
    throw new OneKeyInternalError('Token decimals is required');
  }

  if (allowEmpty && isEmpty(amount)) {
    return {
      isValid: true,
      error: undefined,
    };
  }

  if (isEmpty(amount)) {
    return {
      isValid: false,
      error: customErrorMessages?.emptyAmount ?? 'Required',
    };
  }

  const amountBN = new BigNumber(amount);
  if (amountBN.isNaN()) {
    return {
      isValid: false,
      error: customErrorMessages?.invalidAmount ?? 'Invalid amount',
    };
  }

  if (!allowNegative && amountBN.isNegative()) {
    return {
      isValid: false,
      error: customErrorMessages?.negativeAmount ?? 'Cannot be negative',
    };
  }

  if (!allowZero && amountBN.isZero()) {
    return {
      isValid: false,
      error: customErrorMessages?.zeroAmount ?? 'Amount must be greater than 0',
    };
  }

  if (minAmount && amountBN.isLessThan(minAmount)) {
    return {
      isValid: false,
      error:
        customErrorMessages?.minAmount ?? `Must be greater than ${minAmount}`,
    };
  }

  if (maxAmount && amountBN.isGreaterThan(maxAmount)) {
    return {
      isValid: false,
      error: customErrorMessages?.maxAmount ?? `Must be less than ${maxAmount}`,
    };
  }

  const decimalPlaces = amountBN.decimalPlaces() ?? 0;
  if (decimalPlaces > token.decimals) {
    return {
      isValid: false,
      error:
        customErrorMessages?.decimalPlaces ??
        `Maximum ${token.decimals} decimal places`,
    };
  }

  return {
    isValid: true,
    error: undefined,
  };
}

export function calculateAccountTotalValue(params: {
  tokensValue: string | Record<string, string> | undefined;
  deFiNetWorth: string | number | undefined;
  accountId?: string;
  networkId?: string;
  mergeDeriveAssetsEnabled?: boolean;
  walletId?: string;
  enabledNetworksCompatibleWithWalletId?: Array<{ id: string }>;
  networkInfoMap?: Record<
    string,
    {
      deriveType: string;
      mergeDeriveAssetsEnabled: boolean;
      suffixToDeriveType?: Record<string, string>;
    }
  >;
}): string | undefined {
  const {
    tokensValue,
    deFiNetWorth,
    accountId,
    networkId,
    mergeDeriveAssetsEnabled,
    walletId,
    enabledNetworksCompatibleWithWalletId,
    networkInfoMap,
  } = params;

  const hasDeFi = deFiNetWorth !== undefined && deFiNetWorth !== null;
  const deFi = new BigNumber(deFiNetWorth ?? 0);

  if (typeof tokensValue === 'string') {
    return new BigNumber(tokensValue || '0').plus(deFi).toFixed();
  }

  if (!tokensValue || typeof tokensValue !== 'object') {
    if (!hasDeFi) return undefined;
    return deFi.toFixed();
  }

  // Wallet-scoped branch takes priority over the single-network branch
  // below when all wallet-scope params are provided — callers wanting
  // single-account semantics must not pass them together.
  if (walletId && enabledNetworksCompatibleWithWalletId && networkInfoMap) {
    const SEPARATOR = '--';
    const compatibleIds = new Set(
      enabledNetworksCompatibleWithWalletId.map((n) => n.id),
    );
    const sum = Object.entries(tokensValue).reduce((acc, [k, v]) => {
      const keyArray = k.split('_');
      const netId = keyArray.pop() as string;
      const restAccountId = keyArray.join('_');
      const parts = restAccountId.split(SEPARATOR);
      const keyWalletId = parts[0];
      const infoEntry = networkInfoMap[netId];
      const rawSuffix = parts[2] || '';
      const keyDeriveType = (
        accountUtils.normalizeDeriveType(rawSuffix) ??
        infoEntry?.suffixToDeriveType?.[rawSuffix.toLowerCase()] ??
        'default'
      ).toLowerCase();
      if (
        keyWalletId === walletId &&
        compatibleIds.has(netId) &&
        infoEntry &&
        (infoEntry.mergeDeriveAssetsEnabled ||
          infoEntry.deriveType.toLowerCase() === keyDeriveType)
      ) {
        return acc.plus(new BigNumber(v || '0'));
      }
      return acc;
    }, new BigNumber(0));
    return sum.plus(deFi).toFixed();
  }

  // Intentional: merge-derive chains (BTC/LTC/etc.) have no DeFi, so deFi
  // is excluded from this branch.
  if (mergeDeriveAssetsEnabled && networkId) {
    let matched = false;
    const sum = Object.entries(tokensValue).reduce((acc, [k, v]) => {
      const keyArray = k.split('_');
      const keyNetworkId = keyArray[keyArray.length - 1];
      if (keyNetworkId === networkId) {
        matched = true;
        return acc.plus(new BigNumber(v || '0'));
      }
      return acc;
    }, new BigNumber(0));
    if (!matched) return undefined;
    return sum.toFixed();
  }

  if (accountId && networkId) {
    const key = accountUtils.buildAccountValueKey({ accountId, networkId });
    const entry = tokensValue[key];
    if (entry === undefined && !hasDeFi) return undefined;
    return new BigNumber(entry ?? '0').plus(deFi).toFixed();
  }

  const sumAll = Object.values(tokensValue).reduce(
    (acc: BigNumber, v) => acc.plus(new BigNumber(v || '0')),
    new BigNumber(0),
  );
  return sumAll.plus(deFi).toFixed();
}

export function mergeTokenMetadataWithCustomDataSync<T extends IToken>({
  token,
  customTokens,
  networkId,
}: {
  token: T;
  customTokens: IAccountToken[];
  networkId: string;
}): T {
  if (!token.symbol || !token.name) {
    const tokenNetworkId =
      (token as { networkId?: string }).networkId || networkId;
    const address = normalizeTokenContractAddress({
      networkId: tokenNetworkId,
      contractAddress: token.address,
    });
    const customToken = customTokens.find(
      (t) =>
        t.networkId === tokenNetworkId &&
        normalizeTokenContractAddress({
          networkId: tokenNetworkId,
          contractAddress: t.address,
        }) === address,
    );
    if (customToken) {
      const nextSymbol = token.symbol || customToken.symbol;
      const nextName = token.name || customToken.name;
      if (nextSymbol === token.symbol && nextName === token.name) {
        return token;
      }
      return {
        ...token,
        symbol: nextSymbol,
        name: nextName,
      };
    }
  }
  return token;
}

export function mergeTokenMetadataWithCustomDataBatchSync<T extends IToken>({
  tokens,
  customTokens,
  networkId,
}: {
  tokens: T[];
  customTokens: IAccountToken[];
  networkId: string;
}): T[] {
  if (!tokens.length || !customTokens.length) {
    return tokens;
  }
  return tokens.map((token) =>
    mergeTokenMetadataWithCustomDataSync({
      token,
      customTokens,
      networkId,
    }),
  );
}
