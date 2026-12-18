import { useCallback, useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IDApp } from '@onekeyhq/shared/types/discovery';

import { useReviewControl } from '../../../components/ReviewControl';
import {
  buildDiscoverySearchDebugSnapshot,
  buildDiscoverySearchListFromFactors,
  setLatestDiscoverySearchDebugSnapshot,
} from '../utils/searchDebugSnapshot';
import {
  DISCOVERY_LOCAL_SEARCH_CANDIDATE_LIMIT,
  DISCOVERY_RANKING_HISTORY_LIMIT,
  shouldSkipRemoteSearchByKeyword,
} from '../utils/searchResultRanking';

import type { IBrowserBookmark, IBrowserHistory } from '../types';

export interface ILocalDataType {
  bookmarkData: IBrowserBookmark[];
  historyData: IBrowserHistory[];
}

export function useSearchModalData(searchValue: string) {
  const intl = useIntl();
  const { serviceDiscovery } = backgroundApiProxy;
  const showSearchResult = useReviewControl();

  const { result: localData, run: refreshDisplayLocalData } =
    usePromiseResult<ILocalDataType | null>(async () => {
      const [bookmarkData, historyData] = await Promise.all([
        serviceDiscovery.getBookmarkData({
          generateIcon: true,
          sliceCount: 6,
        }),
        serviceDiscovery.getHistoryData({
          generateIcon: true,
          sliceCount: 6,
        }),
      ]);
      return {
        bookmarkData,
        historyData,
      };
    }, [serviceDiscovery]);

  const { result: localSearchData, run: refreshLocalSearchData } =
    usePromiseResult<ILocalDataType>(
      async () => {
        if (!searchValue) {
          return {
            bookmarkData: [],
            historyData: [],
          };
        }
        const [bookmarkData, historyData] = await Promise.all([
          serviceDiscovery.getBookmarkData({
            generateIcon: true,
            keyword: searchValue,
            sliceCount: DISCOVERY_LOCAL_SEARCH_CANDIDATE_LIMIT,
          }),
          serviceDiscovery.getHistoryData({
            generateIcon: true,
            keyword: searchValue,
            sliceCount: DISCOVERY_LOCAL_SEARCH_CANDIDATE_LIMIT,
          }),
        ]);
        return {
          bookmarkData,
          historyData,
        };
      },
      [serviceDiscovery, searchValue],
      {
        initResult: {
          bookmarkData: [],
          historyData: [],
        },
      },
    );

  const { result: rankingHistoryData, run: refreshRankingHistoryData } =
    usePromiseResult(async () => {
      return serviceDiscovery.getHistoryData({
        generateIcon: false,
        sliceCount: DISCOVERY_RANKING_HISTORY_LIMIT,
      });
    }, [serviceDiscovery]);

  const { result: trendingData, run: refreshTrendingData } = usePromiseResult(
    async (): Promise<IDApp[]> => {
      return (
        (await serviceDiscovery.fetchDiscoveryHomePageData())?.trending ?? []
      );
    },
    [serviceDiscovery],
    {
      initResult: [],
    },
  );

  const refreshLocalData = useCallback(async () => {
    await Promise.all([
      refreshDisplayLocalData(),
      refreshLocalSearchData(),
      refreshRankingHistoryData(),
      refreshTrendingData(),
    ]);
  }, [
    refreshDisplayLocalData,
    refreshLocalSearchData,
    refreshRankingHistoryData,
    refreshTrendingData,
  ]);

  const shouldSkipRemoteSearch = useMemo(
    () => shouldSkipRemoteSearchByKeyword(searchValue),
    [searchValue],
  );

  // Search for DApps
  const { result: searchResult } = usePromiseResult(async () => {
    if (!showSearchResult || shouldSkipRemoteSearch) {
      return [];
    }
    const res = await serviceDiscovery.searchDApp(searchValue);
    return res;
  }, [searchValue, serviceDiscovery, showSearchResult, shouldSkipRemoteSearch]);

  // A wallet credential is offered no web search. While a new value is being
  // checked the row stays as it was, so it does not blink on every keystroke:
  // opening a web search asks again.
  const { result: withholdWebSearch } = usePromiseResult(
    async () =>
      Boolean(searchValue) &&
      serviceDiscovery.isWalletSecretSearchInput(searchValue),
    [searchValue, serviceDiscovery],
    {
      initResult: false,
    },
  );

  const searchActionTitle = useMemo(
    () =>
      `${intl.formatMessage({
        id: ETranslations.explore_search_placeholder,
      })} "${searchValue}"`,
    [intl, searchValue],
  );

  const searchList = useMemo(() => {
    return buildDiscoverySearchListFromFactors({
      searchValue,
      searchActionTitle,
      searchResult,
      rankingHistoryData,
      localSearchData,
      trendingData,
      withholdWebSearch,
    }).searchList;
  }, [
    localSearchData,
    rankingHistoryData,
    searchActionTitle,
    searchResult,
    searchValue,
    trendingData,
    withholdWebSearch,
  ]);

  useEffect(() => {
    setLatestDiscoverySearchDebugSnapshot(
      buildDiscoverySearchDebugSnapshot({
        source: 'latest-hook',
        searchValue,
        searchActionTitle,
        showSearchResult,
        shouldSkipRemoteSearch,
        localData: localData ?? null,
        localSearchData,
        rankingHistoryData: rankingHistoryData ?? [],
        trendingData,
        searchResult,
        withholdWebSearch,
      }),
    );
  }, [
    localData,
    localSearchData,
    rankingHistoryData,
    searchActionTitle,
    searchResult,
    searchValue,
    shouldSkipRemoteSearch,
    showSearchResult,
    trendingData,
    withholdWebSearch,
  ]);

  // Determine what to display
  const displaySearchList =
    Boolean(searchValue) && Array.isArray(searchList) && searchList.length > 0;
  const displayBookmarkList =
    !searchValue && (localData?.bookmarkData ?? []).length > 0;
  const displayHistoryList =
    !searchValue && (localData?.historyData ?? []).length > 0;

  // Calculate total items
  const totalItems = useMemo(() => {
    const searchCount = displaySearchList ? searchList.length : 0;
    const historyCount = displayHistoryList
      ? localData?.historyData?.length || 0
      : 0;
    return searchCount + historyCount;
  }, [
    displaySearchList,
    searchList.length,
    displayHistoryList,
    localData?.historyData?.length,
  ]);

  return {
    localData: localData ?? null,
    refreshLocalData,
    searchList,
    displaySearchList,
    displayBookmarkList,
    displayHistoryList,
    SEARCH_ITEM_ID,
    isEmpty: !displaySearchList && !displayBookmarkList && !displayHistoryList,
    totalItems,
  };
}
