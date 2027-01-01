import { useCallback } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { isUnsearchableInput } from '@onekeyhq/shared/src/utils/searchInputUtils';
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

      // Typed text comes as its own title, with itself or a web search as url.
      if (
        !isDapp &&
        isUnsearchableInput(title) &&
        (url === title || url === uriUtils.buildGoogleSearchUrl(title))
      ) {
        return;
      }

      if (useSystemBrowser) {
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
