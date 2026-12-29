import { isNil, isNumber } from 'lodash';
import WebViewCleaner from 'react-native-webview-cleaner';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { buildFuse } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IChangeHistoryUpdateItem } from '@onekeyhq/shared/src/types/changeHistory';
import {
  EChangeHistoryContentType,
  EChangeHistoryEntityType,
} from '@onekeyhq/shared/src/types/changeHistory';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import imageUtils from '@onekeyhq/shared/src/utils/imageUtils';
import {
  PROMISE_CONCURRENCY_LIMIT,
  promiseAllSettledEnhanced,
} from '@onekeyhq/shared/src/utils/promiseUtils';
import sortUtils from '@onekeyhq/shared/src/utils/sortUtils';
import timerUtils, {
  resolveBeforeTimeout,
} from '@onekeyhq/shared/src/utils/timerUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import {
  EHostSecurityLevel,
  type IBrowserBookmark,
  type IBrowserHistory,
  type ICategory,
  type IDApp,
  type IDiscoveryHomePageData,
  type IDiscoveryListParams,
  type IHostSecurity,
} from '@onekeyhq/shared/types/discovery';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import { type IDBCloudSyncItem } from '../dbs/local/types';
import { getEndpoints } from '../endpoints';
import { isWalletSecretSearchInput } from '../utils/walletSecretSearchUtils';

import ServiceBase from './ServiceBase';

// How long the check of a page waits for the logos in its answer.
const LOGO_WAIT_MS = timerUtils.getTimeDurationMs({ seconds: 2 });

@backgroundClass()
class ServiceDiscovery extends ServiceBase {
  /**
   * Announce a bookmark change. The snapshot entry itself is dropped by the UI
   * runtime, which owns the hook that writes it and receives both events —
   * see `kit/src/utils/swrCacheMutationInvalidation.ts`.
   */
  _clearDiscoveryHomeBookmarksSwr({
    invalidatePrefetch = false,
    refreshMountedViews = false,
  }: {
    invalidatePrefetch?: boolean;
    refreshMountedViews?: boolean;
  } = {}) {
    if (refreshMountedViews) {
      appEventBus.emit(EAppEventBusNames.RefreshBookmarkList, undefined);
    } else if (invalidatePrefetch) {
      appEventBus.emit(
        EAppEventBusNames.InvalidateDiscoveryHomeBookmarksPrefetch,
        undefined,
      );
    }
  }

  @backgroundMethod()
  async fetchHistoryData(
    page = 1,
    pageSize = 25,
  ): Promise<{ data: IBrowserHistory[]; hasMore: boolean }> {
    const end = page * pageSize;
    const { data: history, total } =
      await this.backgroundApi.simpleDb.browserHistory.getPage({
        limit: end,
        offset: 0,
      });
    const data = await Promise.all(
      history.map(async (i) => ({
        ...i,
        logo: i.logo || (await this.buildWebsiteIconUrl(i.url)),
      })),
    );
    return { data, hasMore: end < total };
  }

  @backgroundMethod()
  fetchDiscoveryHomePageData() {
    return this._fetchDiscoveryHomePageData();
  }

  _fetchDiscoveryHomePageData = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const res = await client.get<{ data: IDiscoveryHomePageData }>(
        '/utility/v1/discover/dapp/homepage',
      );
      return res.data.data;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }),
    },
  );

  // For the browser UI, which asks before it opens a web search for typed
  // text. The check runs here because it needs the core mnemonic validation.
  @backgroundMethod()
  async isWalletSecretSearchInput(input: string): Promise<boolean> {
    return isWalletSecretSearchInput(input);
  }

  @backgroundMethod()
  async searchDApp(keyword: string) {
    if (!keyword || isWalletSecretSearchInput(keyword)) {
      return [];
    }
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const {
      data: { data: dapps },
    } = await client.get<{ data: IDApp[]; next: string }>(
      '/utility/v1/discover/dapp/search',
      {
        params: {
          keyword,
        },
      },
    );
    return dapps;
  }

  @backgroundMethod()
  async fetchCategoryList() {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const res = await client.get<{ data: ICategory[] }>(
      '/utility/v1/discover/category/list',
    );
    return res.data.data;
  }

  @backgroundMethod()
  async fetchDAppListByCategory(listParams: IDiscoveryListParams) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const res = await client.get<{
      data: { data: IDApp[]; next: string };
    }>('/utility/v1/discover/dapp/list', {
      params: {
        cursor: listParams.cursor,
        limit: listParams.limit ?? 30,
        category: listParams.category,
        network: listParams.network,
      },
    });
    return res.data.data;
  }

  @backgroundMethod()
  async buildWebsiteIconUrl(url: string, size = 128) {
    const hostName = uriUtils.getHostNameFromUrl({ url });
    if (!hostName) return '';

    const endpoints = await getEndpoints();
    return `${endpoints.utility}/utility/v1/discover/icon?hostname=${hostName}&size=${size}`;
  }

  @backgroundMethod()
  async checkUrlSecurity(params: { url: string; from: 'app' | 'script' }) {
    const { url, from } = params;
    const isValidUrl = uriUtils.safeParseURL(url);
    if (!isValidUrl || (await this._isUrlExistInRiskWhiteList(url))) {
      return {
        host: url,
        level: EHostSecurityLevel.Unknown,
        attackTypes: [],
        phishingSite: false,
        alert: '',
        projectName: url,
        checkSources: [],
        createdAt: '',
        dapp: {
          name: '',
          logo: '',
          description: {
            text: '',
          },
          tags: [],
          origins: [],
        },
      } as IHostSecurity;
    }
    try {
      // The query of a web search results URL holds the typed text. The check
      // is about the page, so that query is not sent.
      const requestParams = { url: uriUtils.stripWebSearchQuery(url), from };
      if (from === 'script') {
        return await this._checkUrlSecurityInScript(requestParams);
      }
      return await this._checkUrlSecurity(requestParams);
    } catch (_e) {
      return {
        host: url,
        level: EHostSecurityLevel.Unknown,
        isCheckFailed: true,
        attackTypes: [],
        phishingSite: false,
        alert: appLocale.intl.formatMessage({
          id: ETranslations.feedback_risk_detection_timed_out,
        }),
        projectName: url,
        checkSources: [],
        createdAt: '',
        dapp: {
          name: '',
          logo: '',
          description: {
            text: '',
          },
          tags: [],
          origins: [],
        },
      } as IHostSecurity;
    }
  }

  _checkUrlSecurity = memoizee(
    async (params: { url: string; from: 'app' | 'script' }) => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      let authToken = '';
      try {
        authToken =
          await this.backgroundApi.simpleDb.prime.getActiveAuthToken();
      } catch {
        // ignore auth token errors, proceed without it
      }
      const res = await client.get<{ data: IHostSecurity }>(
        '/utility/v1/discover/check-host',
        {
          params: {
            url: params.url,
            from: params.from,
          },
          timeout: 5000,
          headers: authToken ? { 'X-Onekey-Request-Token': authToken } : {},
        },
      );
      return res.data.data;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  _checkUrlSecurityInScript = memoizee(
    async (params: { url: string; from: 'app' | 'script' }) => {
      const result = await this._checkUrlSecurity(params);
      // Directly accessing the URL might be blocked by browser security policies,
      //  so it needs to be converted to a base64 image
      const convertLogo = async (item: { logo: string }) => {
        if (!item.logo) {
          return;
        }
        const image = await imageUtils.getBase64ImageFromUrl(item.logo);
        if (image) {
          item.logo = image as string;
        }
      };
      const itemsWithLogo = result?.dapp
        ? [result.dapp, ...(result.dapp.origins ?? [])]
        : [];
      // A logo that is not loaded in time keeps its URL, like one that fails.
      // It is still converted when it arrives, so the cached result has it for
      // the next page.
      await resolveBeforeTimeout(
        promiseAllSettledEnhanced(
          itemsWithLogo.map((item) => () => convertLogo(item)),
          { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
        ),
        LOGO_WAIT_MS,
      );
      return result;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  @backgroundMethod()
  async getBookmarkData(
    options:
      | {
          generateIcon?: boolean;
          sliceCount?: number;
          keyword?: string;
        }
      | undefined,
  ): Promise<IBrowserBookmark[]> {
    const { generateIcon, sliceCount, keyword } = options ?? {};
    const data =
      await this.backgroundApi.simpleDb.browserBookmarks.getRawData();
    let dataSource = data?.data ?? [];
    if (keyword) {
      const fuse = buildFuse(dataSource, { keys: ['title', 'url'] });
      dataSource = fuse.search(keyword).map((i) => ({
        ...i.item,
        titleMatch: i.matches?.find((v) => v.key === 'title'),
        urlMatch: i.matches?.find((v) => v.key === 'url'),
      }));
    }
    if (isNumber(sliceCount)) {
      dataSource = dataSource.slice(0, sliceCount);
    }
    const bookmarks = (
      await promiseAllSettledEnhanced(
        dataSource.map((i) => async () => ({
          ...i,
          logo: generateIcon
            ? await this.buildWebsiteIconUrl(i.url).catch(() => undefined)
            : undefined,
        })),
        { concurrency: PROMISE_CONCURRENCY_LIMIT },
      )
    ).filter(Boolean);

    return bookmarks;
  }

  _isUrlExistInRiskWhiteList = memoizee(
    async (url: string) => {
      const data =
        (await this.backgroundApi.simpleDb.browserRiskWhiteList.getRawData()) ??
        {};
      return data[url];
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  @backgroundMethod()
  async addBrowserUrlToRiskWhiteList(url: string) {
    if (await this._isUrlExistInRiskWhiteList(url)) {
      return;
    }
    const data =
      (await this.backgroundApi.simpleDb.browserRiskWhiteList.getRawData()) ??
      {};
    data[url] = true;
    await this.backgroundApi.simpleDb.browserRiskWhiteList.setRawData(data);
    await this._isUrlExistInRiskWhiteList.delete(url);
  }

  @backgroundMethod()
  async getHistoryData(
    options:
      | {
          generateIcon?: boolean;
          sliceCount?: number;
          keyword?: string;
        }
      | undefined,
  ): Promise<IBrowserHistory[]> {
    const { generateIcon, sliceCount, keyword } = options ?? {};
    const limit = isNumber(sliceCount)
      ? Math.max(0, Math.floor(sliceCount))
      : undefined;
    let dataSource: IBrowserHistory[];
    if (limit === 0) {
      dataSource = [];
    } else if (keyword) {
      // Pre-filter in SQLite/IndexedDB so non-matching rows never enter JS
      // memory, then run Fuse on the bounded candidates for match highlights
      // and ranking parity.
      const candidates =
        await this.backgroundApi.simpleDb.browserHistory.search({
          keyword,
          limit,
        });
      const fuse = buildFuse(candidates, { keys: ['title', 'url'] });
      dataSource = fuse.search(keyword).map((i) => ({
        ...i.item,
        titleMatch: i.matches?.find((v) => v.key === 'title'),
        urlMatch: i.matches?.find((v) => v.key === 'url'),
      }));
      if (limit !== undefined) {
        dataSource = dataSource.slice(0, limit);
      }
    } else if (limit !== undefined) {
      const page = await this.backgroundApi.simpleDb.browserHistory.getPage({
        limit,
        offset: 0,
      });
      dataSource = page.data;
    } else {
      const data =
        await this.backgroundApi.simpleDb.browserHistory.getRawData();
      dataSource = data?.data ?? [];
    }
    const histories = await Promise.all(
      dataSource.map(async (i) => ({
        ...i,
        logo: generateIcon
          ? i.logo || (await this.buildWebsiteIconUrl(i.url))
          : i.logo,
      })),
    );

    return histories;
  }

  @backgroundMethod()
  async clearDiscoveryPageData() {
    const { simpleDb } = this.backgroundApi;
    await Promise.all([
      simpleDb.browserTabs.clearRawData(),
      simpleDb.browserBookmarks.clearRawData(),
      simpleDb.browserHistory.clearRawData(),
      simpleDb.dappConnection.clearRawData(),
      simpleDb.browserRiskWhiteList.clearRawData(),
    ]);
    this._isUrlExistInRiskWhiteList.clear();
    this._clearDiscoveryHomeBookmarksSwr({ refreshMountedViews: true });
  }

  @backgroundMethod()
  async clearCache() {
    if (platformEnv.isNative) {
      WebViewCleaner.clearAll();
    } else if (platformEnv.isDesktop) {
      void globalThis.desktopApiProxy?.webview.clearWebViewCache();
    }
  }

  @backgroundMethod()
  async setBrowserBookmarks({
    bookmarks,
    isRemove,
    skipSaveLocalSyncItem,
    skipEventEmit,
  }: {
    bookmarks: IBrowserBookmark[];
    isRemove?: boolean;
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
  }) {
    console.log('setBrowserBookmarks', bookmarks);
    // debugger;
    // Get current bookmarks to compare for changes
    const currentData =
      await this.backgroundApi.simpleDb.browserBookmarks.getRawData();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, no-param-reassign
    bookmarks = sortUtils.fillingSaveItemsSortIndex({
      oldList: currentData?.data ?? [],
      saveItems: bookmarks,
    });

    const syncManagers = this.backgroundApi.servicePrimeCloudSync.syncManagers;
    let syncItems: IDBCloudSyncItem[] = [];
    if (!skipSaveLocalSyncItem) {
      syncItems = (
        await Promise.all(
          bookmarks.map(async (bookmark) => {
            return syncManagers.browserBookmark.buildSyncItemByDBQuery({
              syncCredential:
                await syncManagers.browserBookmark.getSyncCredential(),
              dbRecord: bookmark,
              dataTime: undefined,
              isDeleted: isRemove,
            });
          }),
        )
      ).filter(Boolean);
    }

    let savedSuccess = false;

    const saveBookmarks = async () => {
      if (isRemove) {
        await this.backgroundApi.simpleDb.browserBookmarks.removeBookmarks({
          urls: bookmarks.map((i) => i.url),
        });
      } else {
        // Save the updated bookmarks
        await this.backgroundApi.simpleDb.browserBookmarks.saveBookmarks({
          bookmarks,
        });
      }

      savedSuccess = true;
    };

    await this.backgroundApi.localDb.addAndUpdateSyncItems({
      items: syncItems,
      fn: saveBookmarks,
    });

    if (savedSuccess) {
      this._clearDiscoveryHomeBookmarksSwr({
        invalidatePrefetch: true,
        refreshMountedViews: !skipEventEmit,
      });
    }

    if (savedSuccess && !isRemove) {
      const currentBookmarks = currentData?.data || [];
      const currentBookmarksMap = new Map(
        currentBookmarks.map((i) => [i.url, i]),
      );

      const changeHistoryUpdateItems: IChangeHistoryUpdateItem[] = [];
      // Check for title changes and record history
      for (const newBookmark of bookmarks) {
        const oldBookmark = currentBookmarksMap.get(newBookmark.url);
        if (oldBookmark && oldBookmark.title !== newBookmark.title) {
          // Generate a stable ID based on URL for the bookmark
          const bookmarkId = newBookmark.url;

          changeHistoryUpdateItems.push({
            entityType: EChangeHistoryEntityType.BrowserBookmark,
            entityId: bookmarkId,
            contentType: EChangeHistoryContentType.Name,
            oldValue: oldBookmark.title,
            value: newBookmark.title,
          });
        }
      }

      // Record history for title change
      await this.backgroundApi.simpleDb.changeHistory.addChangeHistory({
        items: changeHistoryUpdateItems,
      });
    }
  }

  @backgroundMethod()
  async getBrowserBookmarks() {
    const data =
      await this.backgroundApi.simpleDb.browserBookmarks.getRawData();
    return data?.data ?? [];
  }

  async getBrowserBookmarksWithFillingSortIndex() {
    const data = await this.getBrowserBookmarks();
    const hasMissingSortIndex = data.some((item) => isNil(item.sortIndex));
    if (hasMissingSortIndex) {
      const newList = sortUtils.fillingMissingSortIndex({ items: data });
      await this.backgroundApi.simpleDb.browserBookmarks.saveBookmarks({
        bookmarks: newList.items,
      });
    }
    return this.getBrowserBookmarks();
  }
}

export default ServiceDiscovery;
