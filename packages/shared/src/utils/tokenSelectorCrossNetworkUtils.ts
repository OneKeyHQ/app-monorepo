import { getNetworkIdsMap } from '../config/networkIds';

import { memoFn } from './cacheUtils';
import {
  ESearchTextUse,
  canUseSearchText,
  isNetworkScopedTokenContract,
} from './searchInputUtils';

import type { IServerNetwork } from '../../types';
import type { IAccountToken } from '../../types/token';

// Longest preset network name is 3 words ("Ethereum Sepolia Testnet"); 4 keeps
// headroom while bounding the span scan.
const MAX_NETWORK_NAME_WORDS = 4;

const SEPARATOR_CHARS = new Set(['-', '_', '/', '+']);

// CJK detection is a hand-rolled range check: Hermes lacks reliable
// \p{Script} support, and regex lookbehind is unavailable there too.
function isCjkCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x2e_80 && codePoint <= 0x2f_ff) || // CJK radicals
    (codePoint >= 0x30_40 && codePoint <= 0x30_ff) || // Hiragana / Katakana
    (codePoint >= 0x34_00 && codePoint <= 0x4d_bf) || // CJK ext A
    (codePoint >= 0x4e_00 && codePoint <= 0x9f_ff) || // CJK unified
    (codePoint >= 0xac_00 && codePoint <= 0xd7_af) || // Hangul syllables
    (codePoint >= 0xf9_00 && codePoint <= 0xfa_ff) || // CJK compatibility
    (codePoint >= 0x2_00_00 && codePoint <= 0x3_ff_ff) // CJK ext B and beyond
  );
}

// A separator-free keyword of address-like length is treated as a pasted
// contract address, which must reach the backend verbatim.
export function isAddressLikeTokenSearchKeywords(keywords?: string) {
  const trimmedKeywords = keywords?.trim() ?? '';
  return trimmedKeywords.length >= 20 && !/\s/.test(trimmedKeywords);
}

// Contract address formats of the chains token search covers: EVM and other
// 0x hex (incl. Move-style Sui/Aptos coin types), base58 (Solana/Tron), TON
// and NEAR (implicit hex accounts and named .near/.tg accounts). Stricter than
// isAddressLikeTokenSearchKeywords, so a long single-word token name is not
// mistaken for an address.
const TOKEN_CONTRACT_ADDRESS_PATTERNS = [
  /^0x[0-9a-f]{40,64}$/i,
  /^0x[0-9a-f]{1,64}::\w+::\w+$/i,
  /^(?:[EU]Q[\w-]{46}|-?\d:[0-9a-f]{64})$/i,
  /^[0-9a-f]{64}$/i,
  /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.(?:near|tg)$/,
];

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function decodeBase58(value: string): number[] | undefined {
  const bytes: number[] = [];
  for (const char of value) {
    let carry = BASE58_ALPHABET.indexOf(char);
    if (carry < 0) return undefined;
    for (let i = 0; i < bytes.length; i += 1) {
      carry += bytes[i] * 58;
      bytes[i] = carry % 256;
      carry = Math.floor(carry / 256);
    }
    while (carry > 0) {
      bytes.push(carry % 256);
      carry = Math.floor(carry / 256);
    }
  }
  for (const char of value) {
    if (char !== '1') break;
    bytes.push(0);
  }
  return bytes.toReversed();
}

// Base58 addresses are recognized by their decoded size rather than by the
// characters used, so digit-free addresses match while a long single-word
// token name (which decodes to an odd byte count) does not.
function isBase58ContractAddress(value: string) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  const bytes = decodeBase58(value);
  if (!bytes) return false;
  // Solana public key, or Tron base58check (0x41 prefix + 20 bytes + checksum).
  return bytes.length === 32 || (bytes.length === 25 && bytes[0] === 0x41);
}

export function isTokenContractAddressKeywords(keywords?: string) {
  const trimmedKeywords = keywords?.trim() ?? '';
  return (
    TOKEN_CONTRACT_ADDRESS_PATTERNS.some((pattern) =>
      pattern.test(trimmedKeywords),
    ) || isBase58ContractAddress(trimmedKeywords)
  );
}

// Splits a raw search string into lowercase words on whitespace, common
// symbol-network separators (- _ / +), and ASCII↔CJK boundaries, so grassroots
// spellings like "USDT-Trc20" or "usdt波场" become ['usdt', 'trc20'-like]
// pairs. Anything else (dots, colons, 0x…) stays inside the word, keeping
// separator-free contract addresses verbatim.
export function tokenizeTokenSearchKeywords(raw: string): string[] {
  const text = raw.toLowerCase();
  const tokens: string[] = [];
  let current = '';
  let currentIsCjk = false;
  const flush = () => {
    if (current) {
      tokens.push(current);
      current = '';
    }
  };
  for (const char of text) {
    if (SEPARATOR_CHARS.has(char) || /\s/.test(char)) {
      flush();
    } else {
      const isCjk = isCjkCodePoint(char.codePointAt(0) ?? 0);
      if (current && isCjk !== currentIsCjk) {
        flush();
      }
      current += char;
      currentIsCjk = isCjk;
    }
  }
  flush();
  return tokens;
}

// First batch of user-facing network aliases, sourced from support-ticket
// vocabulary. Matched with exact equality only — never includes — so "trc"
// or "c20" cannot accidentally scope a search. Extend per new complaint data.
export const getTokenNetworkAliasMap = memoFn((): Record<string, string[]> => {
  const networkIds = getNetworkIdsMap();
  return {
    [networkIds.trx]: ['trc20', '波场', '波場'],
    [networkIds.eth]: ['erc20'],
    [networkIds.bsc]: ['bep20'],
  };
});

function normalizePhrase(value: string): string {
  return tokenizeTokenSearchKeywords(value).join(' ');
}

export enum ETokenSelectorSyntheticRowType {
  CurrentNetworkHeader = 'currentNetworkHeader',
  OtherNetworksHeader = 'otherNetworksHeader',
  CurrentNetworkNoMatch = 'currentNetworkNoMatch',
  OtherNetworksSearchError = 'otherNetworksSearchError',
}

export type ITokenSelectorSyntheticRow = {
  $key: string;
  syntheticRowType: ETokenSelectorSyntheticRowType;
};

export type ITokenSelectorListRow = IAccountToken | ITokenSelectorSyntheticRow;

const SYNTHETIC_ROW_KEY_PREFIX = 'cross-network-search__';

function buildSyntheticRow(
  syntheticRowType: ETokenSelectorSyntheticRowType,
): ITokenSelectorSyntheticRow {
  return {
    $key: `${SYNTHETIC_ROW_KEY_PREFIX}${syntheticRowType}`,
    syntheticRowType,
  };
}

export function isTokenSelectorSyntheticRow(
  row: ITokenSelectorListRow,
): row is ITokenSelectorSyntheticRow {
  return 'syntheticRowType' in row;
}

// The token-search backend matches the keyword string as a whole, so a
// combined query like "usdt trx" returns nothing from any networkId. When one
// keyword names a network exactly (name/code/shortcode/shortname or a curated
// alias like "trc20"), strip it and scope the backend request to that network
// instead — the local AND filter still applies the full query afterwards.
// Conservative by design: only extracts when the network is unambiguous and at
// least one keyword remains.
export function extractCrossNetworkSearchQuery({
  keywords,
  networks,
}: {
  keywords: string;
  networks: IServerNetwork[];
}): { networkId?: string; keywords: string } {
  const words = tokenizeTokenSearchKeywords(keywords);
  // A long text that is no search is not worth the scan below. With fewer
  // words, stripping one network name can leave a single network-scoped
  // contract token, which is checked on its own at the end.
  if (
    words.length < 2 ||
    (words.length > MAX_NETWORK_NAME_WORDS + 1 &&
      !canUseSearchText(keywords, ESearchTextUse.Local))
  ) {
    return { keywords };
  }

  // Compare tokenizer-normalized phrases on both sides: preset fields may
  // themselves contain separators ("dot-bifrost"), which the tokenizer splits
  // in the query. Custom networks are excluded — their token lookup goes
  // through raw RPC contract calls, so scoping a symbol query to one would
  // turn an empty result into an error state.
  const aliasMap = getTokenNetworkAliasMap();
  const networkMatchers = networks
    .filter((network) => !network.isAllNetworks && !network.isCustomNetwork)
    .map((network) => ({
      network,
      phrases: new Set(
        [
          network.name,
          network.code,
          network.shortcode,
          network.shortname,
          ...(aliasMap[network.id] ?? []),
        ]
          .filter(Boolean)
          .map((value) => normalizePhrase(value as string)),
      ),
    }));

  // Network names are often several words ("Bitcoin Cash", "BNB Chain"), so
  // match every contiguous run of words rather than single words only.
  const spans: {
    start: number;
    end: number;
    phrase: string;
    networks: IServerNetwork[];
  }[] = [];
  for (let start = 0; start < words.length; start += 1) {
    const maxEnd = Math.min(words.length, start + MAX_NETWORK_NAME_WORDS);
    for (let end = start + 1; end <= maxEnd; end += 1) {
      const phrase = words.slice(start, end).join(' ');
      const matched = networkMatchers
        .filter((matcher) => matcher.phrases.has(phrase))
        .map((matcher) => matcher.network);
      if (matched.length > 0) {
        spans.push({ start, end, phrase, networks: matched });
      }
    }
  }

  // Longest match wins, so "bitcoin cash" beats the "bitcoin" inside it.
  // Track the furthest end per start index so subsumption checks stay O(n).
  const maxEndByStart = new Map<number, number>();
  for (const span of spans) {
    const prevEnd = maxEndByStart.get(span.start) ?? 0;
    if (span.end > prevEnd) {
      maxEndByStart.set(span.start, span.end);
    }
  }
  let candidates = spans.filter((span) => {
    const spanLength = span.end - span.start;
    const minStart = Math.max(0, span.end - MAX_NETWORK_NAME_WORDS);
    for (let s = minStart; s <= span.start; s += 1) {
      const otherEnd = maxEndByStart.get(s);
      if (
        otherEnd !== undefined &&
        otherEnd >= span.end &&
        otherEnd - s > spanLength
      ) {
        return false;
      }
    }
    return true;
  });

  if (candidates.length > 1) {
    // Several phrases look like networks. One that is also its own network's
    // gas-token symbol ("eth" -> Ethereum, symbol ETH) is really the TOKEN
    // term: in "eth base" the user wants the ETH token on Base. Drop those and
    // keep the phrase that can only be a network. If that leaves zero or
    // several (e.g. "eth sol", both token-like), the query is genuinely
    // ambiguous and is passed through untouched.
    candidates = candidates.filter(
      (span) =>
        !span.networks.some(
          (network) => network.symbol?.toLowerCase() === span.phrase,
        ),
    );
  }
  if (candidates.length !== 1) {
    return { keywords };
  }

  const [candidate] = candidates;
  const matchedNetworkIds = new Set(
    candidate.networks.map((network) => network.id),
  );
  const remainingWords = words.filter(
    (_, index) => index < candidate.start || index >= candidate.end,
  );
  if (matchedNetworkIds.size !== 1 || remainingWords.length === 0) {
    return { keywords };
  }

  const [networkId] = Array.from(matchedNetworkIds);
  const remaining = remainingWords.join(' ');
  // Text that is no search stays whole, so the request check still sees it.
  // Allow extracting single-token contract formats scoped to the matched
  // network (32-byte hex or Cardano 33-byte 00/ed asset IDs).
  const canExtract =
    remainingWords.length === 1 &&
    isNetworkScopedTokenContract(remaining, networkId)
      ? true
      : canUseSearchText(keywords, ESearchTextUse.Local);
  return canExtract ? { networkId, keywords: remaining } : { keywords };
}

// Splits a filtered & sorted flat token list into a current-network section and
// an other-networks section, expressed as one flat array with synthetic rows
// (TokenListView renders a plain ListView, not a SectionList). Input order is
// preserved within each section — strength/fiat sorting already happened in
// getFilteredTokenBySearchKey.
export function buildCrossNetworkSearchListData({
  tokens,
  currentNetworkId,
  hasSearchError,
}: {
  tokens: IAccountToken[];
  currentNetworkId: string;
  hasSearchError?: boolean;
}): ITokenSelectorListRow[] {
  const currentNetworkTokens: IAccountToken[] = [];
  const otherNetworkTokens: IAccountToken[] = [];
  for (const token of tokens) {
    if (token.networkId === currentNetworkId) {
      currentNetworkTokens.push(token);
    } else {
      otherNetworkTokens.push(token);
    }
  }

  // Both sections empty: return [] so ListEmptyComponent owns the state
  // (skeleton while searching, error view on failure, not-found view otherwise).
  if (currentNetworkTokens.length === 0 && otherNetworkTokens.length === 0) {
    return [];
  }

  const rows: ITokenSelectorListRow[] = [];

  if (currentNetworkTokens.length > 0) {
    rows.push(
      buildSyntheticRow(ETokenSelectorSyntheticRowType.CurrentNetworkHeader),
      ...currentNetworkTokens,
    );
  } else {
    rows.push(
      buildSyntheticRow(ETokenSelectorSyntheticRowType.CurrentNetworkNoMatch),
    );
  }

  if (otherNetworkTokens.length > 0) {
    rows.push(
      buildSyntheticRow(ETokenSelectorSyntheticRowType.OtherNetworksHeader),
      ...otherNetworkTokens,
    );
  } else if (hasSearchError) {
    // Local results exist but the backend cross-network search failed: surface
    // an inline error row instead of silently pretending there are no
    // cross-network matches.
    rows.push(
      buildSyntheticRow(ETokenSelectorSyntheticRowType.OtherNetworksHeader),
      buildSyntheticRow(
        ETokenSelectorSyntheticRowType.OtherNetworksSearchError,
      ),
    );
  }

  return rows;
}
