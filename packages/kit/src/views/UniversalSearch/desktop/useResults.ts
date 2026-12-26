// What the search finds, asked for the way the page of other platforms does (UniversalSearch.tsx) and in its order; in one
// round, so that a list a person is already moving through never gets rows pushed in above.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { isGoogleSearchItem } from '@onekeyhq/shared/src/consts/discovery';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getSearchTypeTrackingName } from '@onekeyhq/shared/src/logger/scopes/universalSearch/types';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';
import type {
  EUniversalSearchSource,
  IUniversalSearchAddress,
  IUniversalSearchBatchResult,
  IUniversalSearchResultItem,
} from '@onekeyhq/shared/types/search';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { useHomeTokenListSnapshot } from '../../../states/jotai/contexts/tokenList/cells';
import { useMarketStockSelectorList } from '../../Market/MarketDetailV2/components/TokenSelector/useMarketStockSelectorList';
import { isDetailSearchChainToken } from '../../Market/utils/marketSearchList';
import { SETTINGS_CONTACT_US_ITEM_ID } from '../../Setting/pages/Tab/settingsSearchUtils';
import { toUniversalSearchStockItem } from '../components/UniversalSearchMarketResults';
import {
  findContractAddressToken,
  matchContractAddress,
} from '../contractAddressToken';
import { isCustomerSupportSearchQuery } from '../customerSupportSearch';
import { useSettingsSearch } from '../hooks/useSettingsSearch';

const T = EUniversalSearchType;
const service = backgroundApiProxy.serviceUniversalSearch;

const NONE: IUniversalSearchResultItem[] = [];
const NO_GROUPS: IGroup[] = [];

// Travel mode offers no trending tokens, support or address lookup.
export const isTravel = () =>
  travelModeManager.getRuntimeEnvironmentSync().profile.kind === 'travel-mode';

const isWeb = (item: IUniversalSearchResultItem) =>
  item.type === T.Dapp && isGoogleSearchItem(item.payload.dappId);

// Typing pauses this long before asking.
const PAUSE_MS = 250;
// Stocks and help come from slower places of their own; the rest waits for them this long at most.
const STOCKS_MS = 3000;
const HELP_MS = 1500;
// How many of a kind show among the others.
const PREVIEW = 5;

// The order of the app's own tabs.
export const KINDS = [
  T.Address,
  T.MarketStock,
  T.V2MarketToken,
  T.Perp,
  T.AccountAssets,
  T.Dapp,
  T.Settings,
  T.HelpCenter,
] as const;
export type IKind = (typeof KINDS)[number] | typeof T.CustomerSupport;
const MARKET_FIRST: IKind[] = [T.MarketStock, T.V2MarketToken, T.Perp];

export const KIND_NAME: Record<IKind, ETranslations> = {
  [T.Address]: ETranslations.global_universal_search_tabs_wallets,
  [T.MarketStock]: ETranslations.perps_token_selector_stocks,
  [T.V2MarketToken]: ETranslations.global_universal_search_tabs_tokens,
  [T.Perp]: ETranslations.global_perp,
  [T.AccountAssets]: ETranslations.global_universal_search_tabs_my_assets,
  [T.Dapp]: ETranslations.global_universal_search_tabs_dapps,
  [T.Settings]: ETranslations.global_settings,
  [T.HelpCenter]: ETranslations.settings_help_center,
  [T.CustomerSupport]: ETranslations.settings_support_hub,
};

export type IGroup = {
  kind: IKind;
  items: IUniversalSearchResultItem[];
  // Those shown among the other kinds, and whether its own tab has more.
  few: IUniversalSearchResultItem[];
  more: boolean;
};
type IFound = {
  query: string;
  byKind: Partial<Record<IKind, IUniversalSearchResultItem[]>>;
  // Text that may be a private key, so it was not searched; it can still be looked up as an address.
  secret?: boolean;
  isLookedUp?: boolean;
  hasFailed?: boolean;
};

const within = <R>(work: Promise<R>, ms: number) =>
  Promise.race([work, timerUtils.wait(ms).then(() => undefined)]).catch(
    () => undefined,
  );

export function useResults({
  query,
  kinds,
  marketFirst,
  source,
}: {
  query: string;
  kinds?: EUniversalSearchType[];
  marketFirst: boolean;
  source: EUniversalSearchSource;
}) {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const owned = useHomeTokenListSnapshot();
  const searchSettings = useSettingsSearch();
  const [found, setFound] = useState<IFound>();
  // The words last asked about, and those whose stocks took too long.
  const [asked, setAsked] = useState('');
  const [late, setLate] = useState('');
  const stocks = useMarketStockSelectorList({ query: asked, searchOnly: true });
  const input = query.trim();

  // Known from the words alone, so it is there before the rest.
  const support = useMemo((): IUniversalSearchResultItem | undefined => {
    const title = intl.formatMessage({ id: ETranslations.global_contact_us });
    return !isTravel() &&
      (!kinds?.length || kinds.includes(T.CustomerSupport)) &&
      isCustomerSupportSearchQuery(input, title)
      ? { type: T.CustomerSupport, payload: { title } }
      : undefined;
  }, [input, intl, kinds]);

  const latest = useRef({ activeAccount, owned, searchSettings, support });
  latest.current = { activeAccount, owned, searchSettings, support };
  const running = useRef('');

  useEffect(() => {
    running.current = input;
    setLate('');
    if (!input) {
      setFound(undefined);
      setAsked('');
      return undefined;
    }
    const allowed = (kind: EUniversalSearchType) =>
      !kinds?.length || kinds.includes(kind);
    const run = async () => {
      const { activeAccount: who, owned: list } = latest.current;
      const isOwners =
        list.accountId === who?.account?.id &&
        list.networkId === who?.network?.id;
      const [got, help] = await Promise.all([
        service.universalSearch({
          input,
          networkId: who?.network?.id,
          accountId: who?.account?.id,
          indexedAccountId: who?.indexedAccount?.id,
          tokenListCache: isOwners ? list.tokens : undefined,
          tokenListCacheMap: isOwners ? list.map : undefined,
          searchTypes: [
            T.V2MarketToken,
            T.Perp,
            T.Address,
            T.AccountAssets,
            T.Dapp,
          ].filter(allowed),
        }) as Promise<IUniversalSearchBatchResult>,
        allowed(T.HelpCenter)
          ? within(service.universalSearchOfHelpCenter({ input }), HELP_MS)
          : undefined,
      ]);
      if (running.current !== input) return;

      const tokens = (got[T.V2MarketToken]?.items ?? []).filter((item) =>
        isDetailSearchChainToken(item.payload),
      );
      setFound({
        query: input,
        byKind: {
          [T.Address]: got[T.Address]?.items,
          [T.V2MarketToken]: tokens,
          [T.Perp]: got[T.Perp]?.items,
          [T.AccountAssets]: got[T.AccountAssets]?.items,
          [T.Dapp]: got[T.Dapp]?.items,
          // Support already leads, so its entry in the settings would only repeat it.
          [T.Settings]: allowed(T.Settings)
            ? latest.current
                .searchSettings(input)
                .filter(
                  (item) =>
                    !latest.current.support ||
                    item.payload.id !== SETTINGS_CONTACT_US_ITEM_ID,
                )
            : [],
          [T.HelpCenter]: help?.items,
        },
        secret: !isTravel() && isHex64KeyFormat(input) && allowed(T.Address),
      });
    };
    let lateTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      setAsked(allowed(T.MarketStock) ? input : '');
      run()
        .catch(() => {
          if (running.current === input) {
            setFound({ query: input, byKind: {}, hasFailed: true });
          }
        })
        .finally(() => {
          lateTimer = setTimeout(() => {
            if (running.current === input) setLate(input);
          }, STOCKS_MS);
        });
    }, PAUSE_MS);
    return () => {
      running.current = '';
      clearTimeout(timer);
      clearTimeout(lateTimer);
    };
  }, [input, kinds]);

  // Only a press runs this; the text is never kept or logged.
  const lookUp = useCallback(async () => {
    const accounts = (await service.searchUrlAccount({
      input,
      networkId: latest.current.activeAccount?.network?.id,
      isHex64AddressLookup: true,
    })) as { items: IUniversalSearchAddress[] };
    if (running.current !== input) return;
    setFound({
      query: input,
      byKind: { [T.Address]: accounts.items },
      secret: true,
      isLookedUp: true,
    });
  }, [input]);

  const pending =
    Boolean(input) &&
    (found?.query !== input ||
      (asked === input && stocks.isLoading && late !== input));
  // A pasted contract address: tokens go first, its own at their top, and the records the search adds without a symbol are
  // left out.
  const tokens = found?.byKind[T.V2MarketToken] ?? NONE;
  const lead = useMemo(
    () => (found ? findContractAddressToken(tokens, found.query) : undefined),
    [found, tokens],
  );
  const groups = useMemo((): IGroup[] => {
    if (!found) return NO_GROUPS;
    const isStocks = asked === found.query;
    const byKind: IFound['byKind'] = {
      ...found.byKind,
      [T.MarketStock]: isStocks
        ? stocks.items.map(toUniversalSearchStockItem)
        : [],
    };
    let order: IKind[] = [...KINDS];
    const first = (kinds2: IKind[]) => {
      order = [...kinds2, ...order.filter((kind) => !kinds2.includes(kind))];
    };
    if (marketFirst) first(MARKET_FIRST);
    if (lead) first([T.V2MarketToken]);
    const full = order.filter(
      (kind) =>
        byKind[kind]?.length ||
        // A failed first page keeps its place, to offer another try.
        (kind === T.MarketStock && isStocks && stocks.isError),
    );
    const isMatched = matchContractAddress(tokens, found.query).length > 0;
    return full.map((kind) => {
      const items = byKind[kind] ?? NONE;
      const isMarket = kind === T.MarketStock || kind === T.V2MarketToken;
      // Alone, stocks or tokens list every row.
      const isAlone = isMarket && full.length === 1;
      // The way out to the web stays in sight, whatever is left out before it.
      const web = items.find(isWeb);
      let rest = web ? items.filter((item) => item !== web) : items;
      if (kind === T.V2MarketToken && isMatched) {
        rest = tokens
          .filter(
            (item) =>
              item.type === T.V2MarketToken && item.payload.symbol?.trim(),
          )
          .toSorted((a, b) => Number(b === lead) - Number(a === lead));
      }
      const few = isAlone ? rest : rest.slice(0, PREVIEW);
      return {
        kind,
        items,
        few: web ? [...few, web] : few,
        more:
          !isAlone &&
          (rest.length > PREVIEW ||
            (kind === T.MarketStock && stocks.canLoadMore)),
      };
    });
  }, [
    asked,
    found,
    lead,
    marketFirst,
    stocks.canLoadMore,
    stocks.isError,
    stocks.items,
    tokens,
  ]);

  // Each search is logged once, when its answer is all in. A lookup is not a search, and a failed search with nothing to show
  // is not logged either.
  const logged = useRef<IFound | undefined>(undefined);
  useEffect(() => {
    if (pending || !found || found.isLookedUp || logged.current === found) {
      return;
    }
    logged.current = found;
    const counts: [EUniversalSearchType, number][] = KINDS.filter(
      (kind) => kind !== T.MarketStock,
    ).map((kind) => [
      kind,
      (found.byKind[kind] ?? NONE).filter((item) => !isWeb(item)).length,
    ]);
    if (support) counts.unshift([T.CustomerSupport, 1]);
    const some = counts.filter(([, count]) => count);
    if (found.hasFailed && !some.length) return;
    if (asked === found.query && stocks.items.length) {
      some.push([T.MarketStock, stocks.items.length]);
    }
    defaultLogger.universalSearch.search.universalSearchQuery({
      source,
      searchText: found.query,
      resultCount: some.reduce((sum, [, count]) => sum + count, 0),
      exposedTypes: some
        .map(([kind, count]) => `${getSearchTypeTrackingName(kind)}:${count}`)
        .join(','),
    });
  }, [asked, found, pending, source, stocks.items, support]);

  return {
    answered: pending ? undefined : found?.query,
    pending,
    groups: pending ? NO_GROUPS : groups,
    support,
    isMatched: Boolean(lead),
    secret: Boolean(found?.secret),
    isLookedUp: Boolean(found?.isLookedUp),
    stocks,
    lookUp,
    // Whether these are still the words in the field.
    isStill: useCallback((words: string) => running.current === words, []),
  };
}

// Kept from the last time, so it is there at once; undefined while the first is on its way.
let trendingKept: IUniversalSearchResultItem[] | undefined;
export function useTrending(on: boolean) {
  const [items, setItems] = useState(trendingKept);
  const [times, setTimes] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const take = (found: IUniversalSearchResultItem[]) => {
      if (found.length) trendingKept = found;
      if (live) setItems(trendingKept ?? []);
    };
    void service
      .universalSearchRecommend({ searchTypes: [T.V2MarketToken] })
      .then((found: IUniversalSearchBatchResult) =>
        take(found[T.V2MarketToken]?.items ?? []),
      )
      .catch(() => take([]));
    return () => {
      live = false;
    };
  }, [on, times]);
  return {
    trending: on ? items : NONE,
    // Neither list the app asks for came, which is what being offline looks like.
    isTrendingError: on && items?.length === 0,
    askAgain: () => {
      setItems(undefined);
      setTimes((count) => count + 1);
    },
  };
}
