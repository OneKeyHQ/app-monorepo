import { useCallback } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  getBrowserInputTextsToCheck,
  useBrowserAction,
} from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type { IDApp } from '@onekeyhq/shared/types/discovery';

import { hasWalletSecretInBrowserInput } from '../utils/browserInputCredentialCheck';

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
          });
        }

        defaultLogger.discovery.dapp.enterDapp({
          ...uriUtils.sanitizeWebsiteEntryForTelemetry({ url, title }),
          enterMethod,
        });
      };

      // Text that is not a URL opens as a web search, and input with a
      // localhost host as a local page. A wallet credential is opened as
      // neither: the submit is dropped as a whole, before any step of `open`
      // runs.
      const textsToCheck = getBrowserInputTextsToCheck(url);
      if (textsToCheck.length > 0) {
        void hasWalletSecretInBrowserInput(textsToCheck).then(
          (isWalletSecret) => {
            if (!isWalletSecret && openRequest === lastOpenRequest) {
              open();
            }
          },
        );
        return;
      }
      open();
    },
    [navigation, handleOpenWebSite, activeTabId],
  );
};
