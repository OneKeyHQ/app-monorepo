import { useCallback } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  shouldCheckBrowserInput,
  useBrowserAction,
} from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { isListedDapp } from '@onekeyhq/shared/src/consts/discovery';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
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

// Opens are numbered in the order they are asked for. A web search that is
// still being checked opens only if nothing was opened after it.
let lastOpenRequest = 0;

// Entries that open a saved or listed link, not text the user typed or
// submitted. Any other entry counts as typed text.
const LINK_ENTER_METHODS = new Set<EEnterMethod>([
  EEnterMethod.banner,
  EEnterMethod.trending,
  EEnterMethod.dashboard,
  EEnterMethod.history,
  EEnterMethod.bookmark,
  EEnterMethod.bookmarkInSearch,
  EEnterMethod.historyInSearch,
  EEnterMethod.externalNavigation,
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
      const isLinkOpen = LINK_ENTER_METHODS.has(enterMethod);

      if (!url || !title) {
        return;
      }
      lastOpenRequest += 1;
      const openRequest = lastOpenRequest;

      const open = () => {
        if (useSystemBrowser) {
          openUrlExternal(url, { useSystemBrowser: true });
        } else {
          handleOpenWebSite({
            webSite,
            dApp,
            navigation,
            useCurrentWindow,
            tabId: effectiveTabId,
            isLinkOpen,
          });
        }

        defaultLogger.discovery.dapp.enterDapp({
          ...uriUtils.sanitizeWebsiteEntryForTelemetry({
            url,
            // The row of a typed address is titled with the whole address, so
            // it logs its domain as the name.
            title: dApp && !isListedDapp(dApp) ? url : title,
          }),
          enterMethod,
        });
      };

      // Text that is not a URL opens as a web search, and typed text with a
      // localhost host as a local page. A wallet credential is opened as
      // neither: the submit is dropped as a whole, before any step of `open`
      // runs.
      if (shouldCheckBrowserInput(url, { isLinkOpen })) {
        void backgroundApiProxy.serviceDiscovery
          .isWalletSecretSearchInput(url)
          .then((isWalletSecret) => {
            if (!isWalletSecret && openRequest === lastOpenRequest) {
              open();
            }
          });
        return;
      }
      open();
    },
    [navigation, handleOpenWebSite, activeTabId],
  );
};
