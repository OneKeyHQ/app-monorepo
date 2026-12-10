import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isEqual, memoize, uniqBy } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { ISubsidyRecord } from '@onekeyhq/shared/types/subsidy';

import {
  SUBSIDY_PAGE_SIZE_MAX,
  SUBSIDY_RECENT_RECORD_LIMIT,
  buildSubsidyRecordRow,
  buildSubsidySummaryView,
  hasPendingSubsidyRecord,
} from './subsidyRecordUtils';

import type {
  ISubsidyRecordRow,
  ISubsidySummaryView,
} from './subsidyRecordUtils';

export type ISubsidyQuery<T> = {
  data: T | undefined;
  isLoading: boolean;
  isError: boolean;
  // `data` still belongs to the previous scope (the page shown before a page
  // change) while the requested one is on its way.
  isPreviousData: boolean;
  // A request for the current scope is in flight. `data` can already be on
  // screen (a cached or kept result) and is not final until this clears.
  isFetching: boolean;
  // The last refresh of `data` failed. `data` is the result of an earlier
  // request and stays on screen, but it may be out of date: after a claim it
  // does not hold the new record yet.
  isRefreshError: boolean;
  reload: () => void;
};

export type ISubsidyHistoryView = {
  items: ISubsidyRecordRow[];
  // A source failed, so the list may miss records. Not the same as empty.
  isPartial: boolean;
  // More records exist after this page.
  hasMore: boolean;
  nextCursor?: string;
  // Records in the 90-day window. A number on a first page (0 = none), null
  // when the server could not count them, undefined on every later page.
  total: number | null | undefined;
};

// The identity used when a signed-in session carries no OneKey ID. Nothing
// is cached under it: it cannot tell two users apart.
const UNKNOWN_IDENTITY = 'signed-in';

// The OneKey ID behind an identity: what a request made for that member is
// pinned to. Undefined when the session carries none.
export function getSubsidyMemberId(identity: string | undefined) {
  return identity === UNKNOWN_IDENTITY ? undefined : identity;
}

const HISTORY_PAGE_SCOPE = 'history-page';

// The display currency of the user. Every request carries it and the server
// converts the amounts to it, so the same query has one answer per currency.
function useSubsidyDisplayCurrency(): string {
  const [{ currencyInfo }] = useSettingsPersistAtom();
  return currencyInfo?.id ?? '';
}

// Last result per signed-in identity, then per scope, kept for the app
// session. Reopening the page paints it at once and refreshes behind it, so
// the page does not rebuild from placeholders (and reflow) on every open.
// Keyed by identity first: one user's records are never painted for another,
// and one user's issuance never drops the pages of another.
const subsidyQueryCache = new Map<string, Map<string, unknown>>();

// The records a list of each member last showed as pending. A list that later
// loads one of them in its final state has seen a settlement that the totals
// and the other lists of the member may not hold yet.
const subsidyPendingRecordIds = new Map<string, Set<string>>();

export function clearSubsidyRecordsCache() {
  subsidyQueryCache.clear();
  subsidyPendingRecordIds.clear();
}

// Takes note of the rows a list just loaded. True when one of them reached its
// final state since a list of this member showed it as pending.
function noteSubsidyRecords(identity: string, rows: ISubsidyRecordRow[]) {
  const pendingIds = subsidyPendingRecordIds.get(identity) ?? new Set<string>();
  let hasSettled = false;
  rows.forEach((row) => {
    if (row.isPending) {
      pendingIds.add(row.id);
    } else if (pendingIds.delete(row.id)) {
      hasSettled = true;
    }
  });
  if (pendingIds.size > 0) {
    subsidyPendingRecordIds.set(identity, pendingIds);
  } else {
    subsidyPendingRecordIds.delete(identity);
  }
  return hasSettled;
}

function getCachedScopes(identity: string | undefined) {
  return identity && identity !== UNKNOWN_IDENTITY
    ? subsidyQueryCache.get(identity)
    : undefined;
}

function readCache<T>(identity: string | undefined, scope: string) {
  return getCachedScopes(identity)?.get(scope) as T | undefined;
}

function writeCache(identity: string, scope: string, data: unknown) {
  if (identity === UNKNOWN_IDENTITY) {
    return;
  }
  const scopes = subsidyQueryCache.get(identity) ?? new Map<string, unknown>();
  scopes.set(scope, data);
  subsidyQueryCache.set(identity, scopes);
}

// Called with the member a signal is for and, when a query sent it, a token
// of that query.
type ISubsidySignalListener = (identity: string, origin?: unknown) => void;

// Mounted queries and lists that follow `refreshSubsidyRecords`, called with
// the identity the issuance was made for. A listener leaves the set on
// unmount, so a signal that arrives late (an issuance that completes after
// the page was closed) starts no request for a page that is gone and cannot
// store a response under an identity it no longer shows.
const subsidyRefreshListeners = new Set<ISubsidySignalListener>();

// A claim or a redemption adds a record and can change the totals of the
// member it was issued to: whatever that member has on screen loads again.
// Their cached pages of the full list are dropped as well, because a new
// record moves every page boundary. `identity` is the member who started the
// issuance, not whoever is signed in when it completes: the response can
// arrive after an account switch, and the next member's records did not
// change.
export function refreshSubsidyRecords(identity: string | undefined) {
  if (!identity) {
    return;
  }
  const scopes = getCachedScopes(identity);
  if (scopes) {
    Array.from(scopes.keys()).forEach((scope) => {
      if (scope.startsWith(`${HISTORY_PAGE_SCOPE}:`)) {
        scopes.delete(scope);
      }
    });
  }
  Array.from(subsidyRefreshListeners).forEach((listener) => listener(identity));
}

// Calls `listener` for the signals of `identity` only, while mounted.
function useSubsidySignal(
  listeners: Set<ISubsidySignalListener>,
  identity: string | undefined,
  listener: (origin?: unknown) => void,
) {
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  useEffect(() => {
    const handleSignal: ISubsidySignalListener = (signalled, origin) => {
      if (signalled === identityRef.current) {
        listenerRef.current(origin);
      }
    };
    listeners.add(handleSignal);
    return () => {
      listeners.delete(handleSignal);
    };
  }, [listeners]);
}

// Calls `listener` for the issuances of `identity` only.
export function useSubsidyRecordsRefresh(
  identity: string | undefined,
  listener: () => void,
) {
  useSubsidySignal(subsidyRefreshListeners, identity, listener);
}

// A pending record (a settlement in its queue, an issuance on its way to the
// supplier) reaches its final state on the server without a signal to the
// App, a settlement usually within a few minutes. While a
// list shows one, everything the member has on screen is asked for again at
// this interval. It is deliberately long: history and summary share a
// per-member rate limit on the server.
export const SUBSIDY_PENDING_POLL_INTERVAL = timerUtils.getTimeDurationMs({
  minute: 1,
});

// Mounted queries, called with the member whose records are polled.
const subsidyPollListeners = new Set<ISubsidySignalListener>();

// Asks every mounted query of `identity` for its data again, silently. The
// query behind `origin` is left out: it sent the signal and holds the answer.
function pollSubsidyRecords(identity: string, origin?: unknown) {
  Array.from(subsidyPollListeners).forEach((listener) =>
    listener(identity, origin),
  );
}

// One timer per member, shared by every list of theirs that shows a pending
// record: the overview and the full list open together still poll once.
const subsidyPollTimers = new Map<
  string,
  { lists: number; timer: ReturnType<typeof setInterval> }
>();

function startSubsidyPendingPoll(identity: string) {
  const entry = subsidyPollTimers.get(identity) ?? {
    lists: 0,
    timer: setInterval(
      () => pollSubsidyRecords(identity),
      SUBSIDY_PENDING_POLL_INTERVAL,
    ),
  };
  entry.lists += 1;
  subsidyPollTimers.set(identity, entry);
  return () => {
    entry.lists -= 1;
    if (entry.lists === 0) {
      clearInterval(entry.timer);
      subsidyPollTimers.delete(identity);
    }
  };
}

// Polls the records of `identity` for as long as the caller needs it: while
// it shows a pending record, or while a poll of its own data has failed. It
// stops with the last of those and with the page.
function useSubsidyPendingPoll(
  identity: string | undefined,
  isNeeded: boolean,
) {
  useEffect(() => {
    if (!identity || !isNeeded) {
      return undefined;
    }
    return startSubsidyPendingPoll(identity);
  }, [identity, isNeeded]);
}

type ISubsidyQueryState<T> = {
  // The identity this state was produced for. A state of another identity is
  // never rendered, not even for the one render before the effect below
  // replaces it.
  identity: string | undefined;
  data: T | undefined;
  // The scope `data` was loaded for.
  dataScope: string | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  isRefreshError: boolean;
  // The last poll of `data` brought nothing to show (it failed, or the list
  // came back partial), so `data` can be behind what the server and the other
  // queries already say: a settled record next to totals that do not count it
  // yet. The poll keeps running until a response replaces `data`.
  isPollMissed: boolean;
};

// What a query shows before its first response: nothing while signed out,
// the cached result when there is one, a placeholder otherwise.
function getInitialQueryState<T>({
  identity,
  scope,
  enabled,
}: {
  identity: string | undefined;
  scope: string;
  enabled: boolean;
}): ISubsidyQueryState<T> {
  const base = {
    identity,
    data: undefined,
    dataScope: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    isRefreshError: false,
    isPollMissed: false,
  };
  if (!identity) {
    return base;
  }
  const cached = readCache<T>(identity, scope);
  return cached === undefined
    ? { ...base, isLoading: true, isFetching: enabled }
    : { ...base, data: cached, dataScope: scope, isFetching: enabled };
}

// Loads once per signed-in identity and scope. History and summary share a
// per-member rate limit on the server, so there is no refetch on focus; the
// other triggers are a scope change (another page), an explicit reload (a
// retry), `refreshSubsidyRecords` (after a claim), the poll that runs only
// while a pending record is on screen, and one silent refresh when another
// list of the member loads a settlement this query has not seen.
//
// What stays on screen while a request is in flight:
// - reload: the current data, replaced when the response arrives and kept,
//   flagged with `isRefreshError`, if the refresh fails;
// - poll: the current data, without any loading or error state. Nobody asked
//   for it, so a poll that fails, or that answers with a partial list, changes
//   nothing on screen and the next one asks again;
// - scope change with `keepPreviousData`: the previous scope's data, so a
//   page change does not blank the list;
// - identity change: nothing. Another user's records never stay visible.
function useSubsidyQuery<T>({
  identity,
  scope: queryScope,
  enabled = true,
  keepPreviousData = false,
  followRefresh = true,
  getRecords,
  startsPoll = true,
  isPartialData,
  fetcher,
}: {
  identity: string | undefined;
  scope: string;
  // False while an input of the request is still unknown; sends nothing.
  enabled?: boolean;
  keepPreviousData?: boolean;
  // False when the owner answers `refreshSubsidyRecords` itself.
  followRefresh?: boolean;
  // The records in the data. A pending one keeps the poll of this member
  // running. Omitted by a query without records.
  getRecords?: (data: T) => ISubsidyRecordRow[];
  // False while the records of this query are not on the screen the user is
  // looking at. Its pending records then start no poll; it still follows one
  // that a list on screen keeps running.
  startsPoll?: boolean;
  // Whether the data misses records because a source failed. A poll does not
  // show such an answer: the complete list on screen is the better one.
  isPartialData?: (data: T) => boolean;
  // `onekeyUserId` is the member the result will be shown and cached for;
  // the request must be answered for that member or fail. `isPoll` tells a
  // query that refreshes less than it loads when the poll is asking.
  fetcher: (
    onekeyUserId: string | undefined,
    request: { isPoll: boolean },
  ) => Promise<T>;
}): ISubsidyQuery<T> {
  // A result is cached, and counts as loaded, only for the display currency
  // it was asked in: after a change of currency the query loads again
  // instead of painting amounts of the currency the user left.
  const currency = useSubsidyDisplayCurrency();
  const scope = `${queryScope}@${currency}`;
  const [state, setState] = useState<ISubsidyQueryState<T>>(() =>
    getInitialQueryState<T>({ identity, scope, enabled }),
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const requestRef = useRef(0);
  const mountedRef = useRef(true);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const isPartialDataRef = useRef(isPartialData);
  isPartialDataRef.current = isPartialData;
  const getRecordsRef = useRef(getRecords);
  getRecordsRef.current = getRecords;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(
    async ({
      isReload,
      isPoll = false,
    }: {
      isReload: boolean;
      isPoll?: boolean;
    }) => {
      if (!mountedRef.current) {
        return;
      }
      if (isPoll) {
        // A poll only refreshes what is on screen. It never takes the place
        // of a request the page or the user started, and it leaves a query
        // that has nothing to show (a placeholder, a retry) alone.
        const shown = stateRef.current;
        if (
          !identity ||
          !enabled ||
          shown.identity !== identity ||
          shown.data === undefined ||
          shown.dataScope !== scope ||
          shown.isFetching
        ) {
          return;
        }
      }
      requestRef.current += 1;
      const request = requestRef.current;
      const idle = {
        identity,
        data: undefined,
        dataScope: undefined,
        isLoading: false,
        isError: false,
        isFetching: false,
        isRefreshError: false,
        isPollMissed: false,
      };
      // A poll that brought nothing leaves the screen as it is and only keeps
      // the timer running, so the next tick asks again.
      const markPollMissed = () =>
        setState((prev) =>
          prev.identity === identity &&
          prev.data !== undefined &&
          prev.dataScope === scope
            ? { ...prev, isPollMissed: true }
            : prev,
        );
      if (!identity) {
        setState(idle);
        return;
      }
      if (!enabled) {
        setState((prev) =>
          prev.identity === identity && prev.data !== undefined
            ? { ...prev, isFetching: false }
            : { ...idle, isLoading: true },
        );
        return;
      }
      const cached = readCache<T>(identity, scope);
      // The scope names the query and its page, never the member.
      defaultLogger.reward.subsidy.recordsQuery({
        scope: queryScope,
        phase: 'start',
        isReload,
        isPoll,
        fromCache: cached !== undefined,
      });
      if (!isPoll) {
        setState((prev) => {
          const ownsData =
            prev.identity === identity && prev.data !== undefined;
          if (isReload && ownsData && prev.dataScope === scope) {
            // `isRefreshError` stays until a response replaces the data, so
            // the retry that started this request stays on screen as loading.
            return { ...prev, isFetching: true };
          }
          if (cached !== undefined) {
            return {
              ...idle,
              data: cached,
              dataScope: scope,
              isFetching: true,
            };
          }
          if (keepPreviousData && ownsData) {
            return {
              ...prev,
              isLoading: false,
              isError: false,
              isFetching: true,
              isRefreshError: false,
              isPollMissed: false,
            };
          }
          return { ...idle, isLoading: true, isFetching: true };
        });
      }
      try {
        const data = await fetcherRef.current(getSubsidyMemberId(identity), {
          isPoll,
        });
        const isCurrent = requestRef.current === request;
        // A partial list can miss the very record the poll is waiting for.
        // Shown, it would replace complete rows with a retry notice nobody
        // asked for and, without that record, end the poll.
        const isSkipped =
          isCurrent && isPoll && Boolean(isPartialDataRef.current?.(data));
        let phase: 'loaded' | 'dropped' | 'skipped' = 'dropped';
        if (isSkipped) {
          phase = 'skipped';
        } else if (isCurrent) {
          phase = 'loaded';
        }
        defaultLogger.reward.subsidy.recordsQuery({
          scope: queryScope,
          phase,
          isReload,
          isPoll,
        });
        if (isSkipped) {
          markPollMissed();
        } else if (isCurrent) {
          writeCache(identity, scope, data);
          setState({ ...idle, data, dataScope: scope });
          // A record this member's lists held as pending came back settled.
          // A list that still shows it as pending may be off screen and so
          // start no poll (the wide page, the overview under the full list),
          // which would leave the totals behind the row for good: everything
          // else the member has mounted is asked again, once. A poll already
          // asks every query in the same tick.
          const rows = getRecordsRef.current?.(data);
          const hasSettled =
            rows !== undefined &&
            identity !== UNKNOWN_IDENTITY &&
            noteSubsidyRecords(identity, rows);
          if (hasSettled && !isPoll) {
            pollSubsidyRecords(identity, requestRef);
          }
        }
      } catch (error) {
        // The service already silenced the toast. Data of this scope is
        // better than an error, so it stays, marked as not refreshed: the
        // view must not present it as the current answer. Data of another
        // scope would be mislabelled, so it gives way to the retry state.
        if (requestRef.current !== request) {
          defaultLogger.reward.subsidy.recordsQuery({
            scope: queryScope,
            phase: 'dropped',
            isReload,
            isPoll,
            error,
          });
          return;
        }
        if (isPoll) {
          markPollMissed();
        } else {
          setState((prev) => {
            const keepsData =
              prev.identity === identity &&
              prev.data !== undefined &&
              prev.dataScope === scope;
            return keepsData
              ? { ...prev, isFetching: false, isRefreshError: true }
              : { ...idle, isError: true };
          });
        }
        defaultLogger.reward.subsidy.recordsQuery({
          scope: queryScope,
          phase: 'failed',
          isReload,
          isPoll,
          error,
        });
      }
    },
    [identity, scope, queryScope, enabled, keepPreviousData],
  );

  useEffect(() => {
    void load({ isReload: false });
    return () => {
      // Drop the response of a request that outlives its identity or scope.
      requestRef.current += 1;
    };
  }, [load]);

  const reload = useCallback(() => {
    void load({ isReload: true });
  }, [load]);

  useSubsidyRecordsRefresh(identity, () => {
    if (followRefresh) {
      reload();
    }
  });

  useSubsidySignal(subsidyPollListeners, identity, (origin) => {
    if (origin !== requestRef) {
      void load({ isReload: true, isPoll: true });
    }
  });

  // The effect above replaces a state of another identity only after this
  // render is committed; until then it must read as "nothing loaded yet".
  const visible =
    state.identity === identity
      ? state
      : getInitialQueryState<T>({ identity, scope, enabled });

  const showsPendingRecord =
    getRecords !== undefined &&
    visible.data !== undefined &&
    hasPendingSubsidyRecord(getRecords(visible.data));
  useSubsidyPendingPoll(
    identity,
    (startsPoll && showsPendingRecord) || visible.isPollMissed,
  );

  return {
    data: visible.data,
    isLoading: visible.isLoading,
    isError: visible.isError,
    isPreviousData: visible.data !== undefined && visible.dataScope !== scope,
    isFetching: visible.isFetching,
    isRefreshError: visible.isRefreshError,
    reload,
  };
}

async function fetchSubsidySummaryView(
  onekeyUserId: string | undefined,
): Promise<ISubsidySummaryView> {
  return buildSubsidySummaryView(
    await backgroundApiProxy.serviceGas.fetchSubsidySummary({ onekeyUserId }),
  );
}

async function getSubsidyRecordRows(
  records: ISubsidyRecord[],
): Promise<ISubsidyRecordRow[]> {
  if (!records.length) return [];

  // Share lookups within this page. A later refresh can pick up account renames.
  const getAccountLabel = memoize(
    async (networkId: string, address: string | null) => {
      if (!address) return undefined;
      const matches = await backgroundApiProxy.serviceAccount
        .getAccountNameFromAddress({ networkId, address })
        .catch(() => undefined);
      // The address lookup already orders matches by wallet priority.
      const account = matches?.find((match) => match.accountName);
      if (!account) return accountUtils.shortenAddress({ address });
      return [account.walletName, account.accountName]
        .filter(Boolean)
        .join(' · ');
    },
    (networkId, address) => `${networkId}:${address}`,
  );

  return Promise.all(
    records.map(async (record) => ({
      ...buildSubsidyRecordRow(record),
      accountLabel: await getAccountLabel(record.networkId, record.address),
    })),
  );
}

async function fetchSubsidyHistoryView({
  page,
  limit,
  cursor,
  onekeyUserId,
}: {
  page: number;
  limit: number;
  cursor?: string;
  onekeyUserId: string | undefined;
}): Promise<ISubsidyHistoryView> {
  const history = await backgroundApiProxy.serviceGas.fetchSubsidyHistory({
    onekeyUserId,
    limit,
    // The plain first page is the one that carries `total`.
    ...(cursor ? { cursor } : { page: page > 1 ? page : undefined }),
  });
  let total: number | null | undefined;
  if (page === 1) {
    total =
      typeof history?.total === 'number' && Number.isFinite(history.total)
        ? history.total
        : null;
  }
  const view: ISubsidyHistoryView = {
    items: await getSubsidyRecordRows(
      Array.isArray(history?.items) ? history.items : [],
    ),
    isPartial: history?.complete === false,
    hasMore: Boolean(history?.nextCursor),
    ...(history?.nextCursor && { nextCursor: history.nextCursor }),
    total,
  };
  defaultLogger.reward.subsidy.historyPageLoaded({
    page,
    limit,
    count: view.items.length,
    total: view.total,
    isPartial: view.isPartial,
    hasMore: view.hasMore,
  });
  return view;
}

function getHistoryRecords(view: ISubsidyHistoryView) {
  return view.items;
}

function isPartialHistory(view: ISubsidyHistoryView) {
  return view.isPartial;
}

// The signed-in OneKey ID the records belong to; undefined while signed out,
// which clears the data and sends nothing. Switching accounts reloads.
export function useSubsidyIdentity(): string | undefined {
  const { isLoggedIn, user } = useOneKeyAuth();
  if (!isLoggedIn) {
    return undefined;
  }
  return user?.onekeyUserId || UNKNOWN_IDENTITY;
}

export function useSubsidySummary(identity: string | undefined) {
  return useSubsidyQuery({
    identity,
    scope: 'summary',
    fetcher: fetchSubsidySummaryView,
  });
}

// The newest records for the overview, plus the 90-day total. `isShown` is
// whether the overview lists these records on the screen the user is looking
// at. The wide page only takes the total from them, and the narrow overview
// stays mounted under the full list: a pending record nobody sees starts no
// poll there.
export function useSubsidyRecentHistory(
  identity: string | undefined,
  { isShown = true }: { isShown?: boolean } = {},
) {
  return useSubsidyQuery({
    identity,
    scope: 'history-recent',
    getRecords: getHistoryRecords,
    startsPoll: isShown,
    isPartialData: isPartialHistory,
    fetcher: (onekeyUserId) =>
      fetchSubsidyHistoryView({
        page: 1,
        limit: SUBSIDY_RECENT_RECORD_LIMIT,
        onekeyUserId,
      }),
  });
}

// One page of the full list. `pageSize` is undefined until the list has been
// laid out; nothing is requested before that. Changing the page keeps the
// previous page on screen until the new one arrives. The list answers
// `refreshSubsidyRecords` itself, because it may have to change page.
export function useSubsidyHistoryPage(
  identity: string | undefined,
  { page, pageSize }: { page: number; pageSize: number | undefined },
) {
  return useSubsidyQuery({
    identity,
    scope: `${HISTORY_PAGE_SCOPE}:${pageSize ?? 0}:${page}`,
    enabled: pageSize !== undefined,
    keepPreviousData: true,
    followRefresh: false,
    getRecords: getHistoryRecords,
    isPartialData: isPartialHistory,
    fetcher: (onekeyUserId) =>
      fetchSubsidyHistoryView({ page, limit: pageSize ?? 1, onekeyUserId }),
  });
}

// The desktop panel packs local pages by height. Continue from the server
// cursor only when the user reaches the end of the buffered records.
//
// The panel reports the rows of the local page on screen with `setPageRows`.
// Only a record among them that is pending in the buffer keeps the poll
// running: one on another local page asks for nothing until the user turns
// to it.
//
// A poll asks for the newest batch, which carries the total, and for each
// later batch that holds a pending row of that page. Their rows are replaced
// where they are, and every batch stays in the buffer with its cursor, so the
// local page stays in place.
export function useDesktopSubsidyHistory(identity: string | undefined) {
  type IBuffer = ISubsidyHistoryView & {
    batch: number;
    emptyBatches: number;
    // The newest batch misses records. `isPartial` also covers later batches.
    isHeadPartial: boolean;
    // The batches after the newest: the cursor each was loaded with and the
    // records it added to the buffer.
    laterBatches: { cursor: string; ids: string[] }[];
  };
  // A buffer is continued only for the member and the display currency it
  // was loaded for: its rows hold amounts in that currency.
  const currency = useSubsidyDisplayCurrency();
  const appendFrom = useRef<
    { identity: string; currency: string; data: IBuffer } | undefined
  >(undefined);
  const shownRef = useRef<IBuffer | undefined>(undefined);
  const [pageIds, setPageIds] = useState<string[]>([]);
  const pendingPageIdsRef = useRef<string[]>([]);
  const query = useSubsidyQuery<IBuffer>({
    identity,
    scope: `${HISTORY_PAGE_SCOPE}:desktop`,
    followRefresh: false,
    getRecords: getHistoryRecords,
    // The buffer holds more than the screen shows: the local page decides.
    startsPoll: false,
    // A buffer that is already partial further down still takes a complete
    // newest batch.
    isPartialData: (buffer) => buffer.isHeadPartial,
    fetcher: async (onekeyUserId, { isPoll }) => {
      const shown = isPoll ? shownRef.current : undefined;
      if (shown && shown.batch > 1) {
        const pendingIds = new Set(pendingPageIdsRef.current);
        const [head, ...later] = await Promise.all([
          fetchSubsidyHistoryView({
            page: 1,
            limit: SUBSIDY_PAGE_SIZE_MAX,
            onekeyUserId,
          }),
          ...shown.laterBatches.flatMap(({ cursor, ids }, index) =>
            ids.some((id) => pendingIds.has(id))
              ? [
                  fetchSubsidyHistoryView({
                    page: index + 2,
                    limit: SUBSIDY_PAGE_SIZE_MAX,
                    cursor,
                    onekeyUserId,
                  }),
                ]
              : [],
          ),
        ]);
        // A later batch only refreshes rows the buffer already holds: a row
        // it no longer returns (it answered partial) keeps its place.
        const refreshed = new Map(
          later.flatMap((view) => view.items).map((row) => [row.id, row]),
        );
        return {
          ...shown,
          // The fresh rows win, and records issued since come first.
          items: uniqBy(
            [
              ...head.items,
              ...shown.items.map((row) => refreshed.get(row.id) ?? row),
            ],
            'id',
          ),
          total: head.total,
          isPartial: shown.isPartial || head.isPartial,
          isHeadPartial: head.isPartial,
        };
      }
      // A poll of a single batch loads it again in place of continuing.
      const continuation = isPoll ? undefined : appendFrom.current;
      const previous =
        continuation &&
        continuation.identity === identity &&
        continuation.currency === currency
          ? continuation.data
          : undefined;
      const batch = (previous?.batch ?? 0) + 1;
      const next = await fetchSubsidyHistoryView({
        page: batch,
        limit: SUBSIDY_PAGE_SIZE_MAX,
        cursor: previous?.nextCursor,
        onekeyUserId,
      });
      const items = previous
        ? uniqBy([...previous.items, ...next.items], 'id')
        : next.items;
      const stalled = next.hasMore && next.nextCursor === previous?.nextCursor;
      const emptyBatches =
        items.length === (previous?.items.length ?? 0)
          ? (previous?.emptyBatches ?? 0) + 1
          : 0;
      const laterBatches = previous?.laterBatches ?? [];
      const addedIds = items
        .slice(previous?.items.length ?? 0)
        .map((row) => row.id);
      return {
        ...next,
        batch,
        emptyBatches,
        items,
        total: previous ? previous.total : next.total,
        isPartial: Boolean(previous?.isPartial || next.isPartial || stalled),
        isHeadPartial: previous ? previous.isHeadPartial : next.isPartial,
        hasMore: next.hasMore && !stalled,
        laterBatches:
          previous?.nextCursor && addedIds.length
            ? [...laterBatches, { cursor: previous.nextCursor, ids: addedIds }]
            : laterBatches,
      };
    },
  });
  const { data, reload } = query;
  shownRef.current = data;
  // Read from the buffer, so a row that a poll settled ends the poll without
  // the panel reporting its page again.
  const pendingPageIds = useMemo(() => {
    const ids = new Set(pageIds);
    return (data?.items ?? [])
      .filter((row) => row.isPending && ids.has(row.id))
      .map((row) => row.id);
  }, [data, pageIds]);
  pendingPageIdsRef.current = pendingPageIds;
  useSubsidyPendingPoll(identity, pendingPageIds.length > 0);
  const setPageRows = useCallback((rows: ISubsidyRecordRow[] | undefined) => {
    const ids = (rows ?? []).map((row) => row.id);
    setPageIds((prev) => (isEqual(prev, ids) ? prev : ids));
  }, []);
  const loadMore = useCallback(() => {
    if (identity && data?.hasMore) {
      appendFrom.current = { identity, currency, data };
      reload();
    }
  }, [currency, data, identity, reload]);
  const restart = useCallback(() => {
    appendFrom.current = undefined;
    reload();
  }, [reload]);
  // After three consecutive empty or duplicate-only batches, continue at the
  // saved cursor on demand instead of making unbounded background requests.
  const needsManualLoad = Boolean(data?.hasMore && data.emptyBatches >= 3);
  return { ...query, loadMore, restart, needsManualLoad, setPageRows };
}
