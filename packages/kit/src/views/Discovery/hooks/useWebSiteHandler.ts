import { useCallback } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import {
  ESearchTextUse,
  canUseSearchText,
} from '@onekeyhq/shared/src/utils/searchInputUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type { IDApp } from '@onekeyhq/shared/types/discovery';

import { useActiveTabId } from './useWebTabs';

import type { IBrowserBookmark, IBrowserHistory } from '../types';

interface IHandleWebSiteParams {
  webSite?: IBrowserBookmark | IBrowserHistory;
  dApp?: IDApp;
  useSystemBrowser?: boolean;
  useCurrentWindow?: boolean;
  enterMethod: EEnterMethod;
  tabId?: string;
}

// Typed text that is no address opens a web search, whose address and title
// repeat the text. Only a listed dApp is logged as it is.
function getEntryForAnalytics({
  url,
  title,
  dApp,
}: {
  url: string;
  title: string;
  dApp?: IDApp;
}) {
  if (dApp && !dApp.isExactUrl) {
    return { dappDomain: url, dappName: title };
  }
  const dappDomain = uriUtils.getHostNameFromUrl({
    url: uriUtils.validateUrl(url, { allowLocalhostUrl: true }),
  });
  const isTypedTitle =
    Boolean(dApp) || title === url || /(?:^|\.)google\.com$/.test(dappDomain);
  return { dappDomain, dappName: isTypedTitle ? dappDomain : title };
}

// Typed text comes as its own title or as the whole query of a web search. A
// saved page of search results has more in its address and is not typed text.
function getTypedText({ url, title }: { url: string; title: string }) {
  if (url === title) {
    return title;
  }
  const searchUrl = uriUtils.buildGoogleSearchUrl('');
  const query = url.startsWith(searchUrl) ? url.slice(searchUrl.length) : '';
  try {
    const text = decodeURIComponent(query);
    return encodeURIComponent(text) === query ? text : undefined;
  } catch {
    return undefined;
  }
}

// Only newly entered search/address-bar submissions are treated as typed user
// input; saved bookmarks and history entries stay in-app even when their URL
// is a Google search page with only a `q` query parameter.
const TYPED_SEARCH_ENTER_METHODS = new Set<EEnterMethod>([
  EEnterMethod.search,
  EEnterMethod.addressBar,
]);

export const useWebSiteHandler = () => {
  const { handleOpenWebSite } = useBrowserAction().current;
  const navigation = useAppNavigation();
  const { activeTabId } = useActiveTabId();

  return useCallback(
    (props: IHandleWebSiteParams) => {
      const {
        webSite,
        dApp,
        useSystemBrowser,
        enterMethod,
        useCurrentWindow,
        tabId,
      } = props;

      const isDapp = !!dApp;
      const url = isDapp ? dApp?.url : webSite?.url;
      const title = isDapp ? dApp?.name : webSite?.title;
      const effectiveTabId = tabId || activeTabId || '';

      if (!url || !title) {
        return;
      }

      const isTypedSearchEntry =
        !isDapp && TYPED_SEARCH_ENTER_METHODS.has(enterMethod);
      const typedText = isTypedSearchEntry
        ? getTypedText({ url, title })
        : undefined;
      const isSearchable = canUseSearchText(typedText, ESearchTextUse.Local);
      if (!isSearchable && typedText === title) {
        return;
      }

      if (
        typedText &&
        isSearchable &&
        !canUseSearchText(typedText, ESearchTextUse.Name)
      ) {
        // A tab would keep the text in the tab list and the history, and send
        // the address of the page to the site check.
        openUrlExternal(uriUtils.buildGoogleSearchUrl(typedText.trim()), {
          useSystemBrowser: true,
        });
      } else if (useSystemBrowser) {
        openUrlExternal(url, { useSystemBrowser: true });
      } else {
        handleOpenWebSite({
          webSite,
          dApp,
          navigation,
          useCurrentWindow,
          tabId: effectiveTabId,
        });
      }

      defaultLogger.discovery.dapp.enterDapp({
        ...getEntryForAnalytics({ url, title, dApp }),
        enterMethod,
      });
    },
    [navigation, handleOpenWebSite, activeTabId],
  );
};
