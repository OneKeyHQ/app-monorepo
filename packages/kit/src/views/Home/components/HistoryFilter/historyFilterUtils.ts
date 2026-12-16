import BigNumber from 'bignumber.js';

import type { IDateRange } from '@onekeyhq/components';
import { SEARCH_KEY_MIN_LENGTH } from '@onekeyhq/shared/src/consts/walletConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { getFilteredHistoryBySearchKey } from '@onekeyhq/shared/src/utils/historyUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { TX_RISKY_LEVEL_SPAM } from '@onekeyhq/shared/src/walletConnect/constant';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { ETokenRiskLevel } from '@onekeyhq/shared/types/swap/types';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';
import { EDecodedTxActionType } from '@onekeyhq/shared/types/tx';

import { buildHistoryActivityRow } from '../HomeHistoryListView/historyActivityRows';

import type {
  IHistoryFilterCategory,
  IHistoryFilterConditions,
  IHistoryFilterNetworkInfo,
  IHistoryFilterToken,
} from './types';
import type { IntlShape } from 'react-intl';

export const defaultHistoryFilterConditions: IHistoryFilterConditions = {
  category: 'all',
  tokenKey: undefined,
  range: undefined,
  search: '',
};

// The search in effect. History search starts at two characters, so a lone
// one neither narrows the list nor counts as a filter.
export function getHistorySearchKey(c: IHistoryFilterConditions) {
  const key = c.search.trim().toLowerCase();
  return key.length >= SEARCH_KEY_MIN_LENGTH ? key : '';
}

export function isHistoryFilterActive(c: IHistoryFilterConditions) {
  return (
    c.category !== 'all' ||
    !!c.tokenKey ||
    !!c.range?.start ||
    !!getHistorySearchKey(c)
  );
}

// An error's class for a log line, never its message (which can carry
// addresses or URLs).
export function historyErrorKind(error: unknown): string {
  const e = error as { className?: unknown; name?: unknown } | null | undefined;
  if (typeof e?.className === 'string') return e.className;
  if (typeof e?.name === 'string') return e.name;
  return typeof error;
}

export function getHistoryTxTime(tx: IAccountHistoryTx) {
  return tx.decodedTx.updatedAt ?? tx.decodedTx.createdAt ?? 0;
}

// EVM contract addresses arrive in either case from different sources.
export function historyFilterTokenKey(
  networkId: string,
  tokenIdOnNetwork: string | undefined,
) {
  const id = tokenIdOnNetwork || 'native';
  return `${networkId}__${networkId.startsWith('evm--') ? id.toLowerCase() : id}`;
}

// The token search: every word typed names the token or its network, so
// "Arbitrum" lists the tokens on Arbitrum and "eth arb" finds ETH there.
export function matchesHistoryFilterToken(
  token: Pick<IHistoryFilterToken, 'symbol' | 'networkName'>,
  query: string,
) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const symbol = token.symbol.toLowerCase();
  const network = token.networkName?.toLowerCase() ?? '';
  return words.every((w) => symbol.includes(w) || network.includes(w));
}

const categoryCache = new WeakMap<
  IAccountHistoryTx,
  { isUTXO: boolean; category: IHistoryFilterCategory }
>();

// A row is categorized by the title the list shows for it, so the filter and
// the row always use the same word. Both sides are formatted with the same
// intl, which keeps the comparison independent of the app language.
export function getHistoryFilterCategory(
  tx: IAccountHistoryTx,
  intl: IntlShape,
  // As the row gets it: a UTXO send with change still reads as a send.
  isUTXO = false,
): IHistoryFilterCategory {
  const cached = categoryCache.get(tx);
  if (cached?.isUTXO === isUTXO) return cached.category;
  const { title } = buildHistoryActivityRow({
    history: tx,
    intl,
    tableLayout: true,
    hideValue: true,
    currency: 'usd',
    isUTXO,
  }).row;
  const is = (id: ETranslations) => title === intl.formatMessage({ id });
  let category: IHistoryFilterCategory = 'other';
  if (
    is(ETranslations.global_send) ||
    is(ETranslations.private_send_private_send)
  )
    category = 'send';
  else if (is(ETranslations.global_receive)) category = 'receive';
  else if (is(ETranslations.global_swap)) category = 'swap';
  else if (
    tx.decodedTx.actions.some(
      (a) => a.type === EDecodedTxActionType.TOKEN_APPROVE,
    )
  )
    category = 'approve';
  categoryCache.set(tx, { isUTXO, category });
  return category;
}

type ITokenRef = {
  key: string;
  networkId: string;
  tokenIdOnNetwork: string;
  symbol: string;
  icon: string;
  value: number;
};

function getTxTokenRefs(tx: IAccountHistoryTx): ITokenRef[] {
  const refs: ITokenRef[] = [];
  const { networkId } = tx.decodedTx;
  tx.decodedTx.actions.forEach((action) => {
    const transfer = action.assetTransfer;
    [...(transfer?.sends ?? []), ...(transfer?.receives ?? [])].forEach((t) => {
      if (t.isNFT) return;
      const value = Math.abs(Number(t.amount) * Number(t.price ?? 0));
      const refNetworkId = t.networkId ?? networkId;
      refs.push({
        key: historyFilterTokenKey(refNetworkId, t.tokenIdOnNetwork),
        networkId: refNetworkId,
        tokenIdOnNetwork: t.tokenIdOnNetwork ?? '',
        symbol: t.symbol,
        icon: t.icon,
        value: Number.isFinite(value) ? value : 0,
      });
    });
    if (action.tokenApprove) {
      refs.push({
        key: historyFilterTokenKey(
          networkId,
          action.tokenApprove.tokenIdOnNetwork,
        ),
        networkId,
        tokenIdOnNetwork: action.tokenApprove.tokenIdOnNetwork ?? '',
        symbol: action.tokenApprove.symbol,
        icon: '',
        value: 0,
      });
    }
  });
  return refs;
}

type ISeenHistoryToken = IHistoryFilterToken & {
  risky: boolean;
  lastTime: number;
};

// Every token seen in the loaded rows, latest transaction first.
export function collectHistoryTokens(
  txs: IAccountHistoryTx[],
  networkInfo: IHistoryFilterNetworkInfo,
): ISeenHistoryToken[] {
  const map = new Map<string, ISeenHistoryToken>();
  txs.forEach((tx) => {
    const risky = (tx.decodedTx.riskyLevel ?? 0) >= TX_RISKY_LEVEL_SPAM;
    const time = getHistoryTxTime(tx);
    getTxTokenRefs(tx).forEach((ref) => {
      if (!ref.symbol) return;
      const existing = map.get(ref.key);
      if (existing) {
        existing.count += 1;
        existing.value += ref.value;
        existing.risky &&= risky;
        existing.lastTime = Math.max(existing.lastTime, time);
        if (!existing.icon && ref.icon) existing.icon = ref.icon;
        return;
      }
      const network = networkInfo.get(ref.networkId);
      map.set(ref.key, {
        key: ref.key,
        networkId: ref.networkId,
        tokenIdOnNetwork: ref.tokenIdOnNetwork,
        symbol: ref.symbol,
        icon: ref.icon,
        networkLogoURI: network?.logoURI ?? tx.decodedTx.networkLogoURI,
        networkName: network?.name,
        count: 1,
        value: ref.value,
        risky,
        lastTime: time,
      });
    });
  });
  return [...map.values()].toSorted(
    (a, b) => b.lastTime - a.lastTime || b.value - a.value || b.count - a.count,
  );
}

// One list of the tokens in the loaded rows, latest transaction first, so
// every option matches something. Held tokens the home list files as risky
// stay out, as they do on the home list: an airdropped address can hold
// thousands of them. With the risk filter on, risky or unpriced tokens the
// user does not hold count as airdrops too: the server's risk list misses
// many of them. A single network asks the server for older records, so held
// tokens with no loaded rows follow there, by value.
export function buildHistoryFilterTokenOptions({
  txs,
  heldTokens,
  riskyKeys,
  fiatMap,
  hideRisk,
  networkInfo,
  includeUnseenHeld,
}: {
  txs: IAccountHistoryTx[];
  heldTokens: IAccountToken[];
  // `$key`s of the home list's risky tokens.
  riskyKeys: Set<string>;
  fiatMap: Record<string, ITokenFiat>;
  hideRisk: boolean;
  networkInfo: IHistoryFilterNetworkInfo;
  includeUnseenHeld: boolean;
}): IHistoryFilterToken[] {
  const held = new Map<string, IHistoryFilterToken>();
  heldTokens.forEach((token) => {
    const fiat = fiatMap[token.$key];
    // All Networks also lists cross-chain aggregate rows; history rows are
    // always on a real network, so only real-network tokens can match.
    if (
      !token.networkId ||
      networkUtils.isAggregateNetwork({ networkId: token.networkId }) ||
      !new BigNumber(fiat?.balanceParsed ?? 0).gt(0)
    )
      return;
    if (
      riskyKeys.has(token.$key) ||
      (token.riskLevel ?? 0) >= ETokenRiskLevel.SPAM
    )
      return;
    const tokenIdOnNetwork = token.isNative ? '' : token.address;
    const key = historyFilterTokenKey(token.networkId, tokenIdOnNetwork);
    if (held.has(key)) return;
    const network = networkInfo.get(token.networkId);
    held.set(key, {
      key,
      networkId: token.networkId,
      tokenIdOnNetwork,
      symbol: token.symbol,
      icon: token.logoURI ?? '',
      networkLogoURI: network?.logoURI,
      networkName: network?.name,
      count: 0,
      value: Number(fiat?.fiatValue) || 0,
    });
  });
  const seen: IHistoryFilterToken[] = collectHistoryTokens(txs, networkInfo)
    .filter((t) => held.has(t.key) || !(hideRisk && (t.risky || t.value === 0)))
    .map(({ risky: _risky, lastTime: _lastTime, ...t }) => {
      // A held token keeps the home list's name and icon.
      const owned = held.get(t.key);
      return owned
        ? { ...t, symbol: owned.symbol, icon: owned.icon || t.icon }
        : t;
    });
  if (!includeUnseenHeld) return seen;
  const seenKeys = new Set(seen.map((t) => t.key));
  const unseenHeld = [...held.values()]
    .filter((t) => !seenKeys.has(t.key))
    .toSorted((a, b) => b.value - a.value);
  return [...seen, ...unseenHeld];
}

function inRange(tx: IAccountHistoryTx, range: IDateRange | undefined) {
  if (!range?.start) return true;
  const time = getHistoryTxTime(tx);
  const start = new Date(range.start);
  start.setHours(0, 0, 0, 0);
  const end = new Date(range.end ?? range.start);
  end.setHours(23, 59, 59, 999);
  return time >= start.getTime() && time <= end.getTime();
}

export function filterHistory(
  txs: IAccountHistoryTx[],
  c: IHistoryFilterConditions,
  intl: IntlShape,
  // Networks whose history the list reads as UTXO.
  utxoNetworkIds?: ReadonlySet<string>,
) {
  // Nothing to narrow: the same array, so the list doesn't rebuild its rows.
  if (!isHistoryFilterActive(c)) return txs;
  const key = getHistorySearchKey(c);
  let base = txs;
  if (key) {
    // The shared search matches part of an address but only a whole hash;
    // part of a hash matches here too.
    const matched = new Set(
      getFilteredHistoryBySearchKey({ history: txs, searchKey: key }),
    );
    base = txs.filter(
      (tx) => matched.has(tx) || tx.decodedTx.txid.toLowerCase().includes(key),
    );
  }
  return base.filter((tx) => {
    if (
      c.category !== 'all' &&
      getHistoryFilterCategory(
        tx,
        intl,
        !!utxoNetworkIds?.has(tx.decodedTx.networkId),
      ) !== c.category
    )
      return false;
    if (c.tokenKey && !getTxTokenRefs(tx).some((ref) => ref.key === c.tokenKey))
      return false;
    return inRange(tx, c.range);
  });
}
