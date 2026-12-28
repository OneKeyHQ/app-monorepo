import { useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import { Icon, Image } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useUniversalSearchActions } from '@onekeyhq/kit/src/states/jotai/contexts/universalSearch';
import { isGoogleSearchItem } from '@onekeyhq/shared/src/consts/discovery';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  openUrlExternal,
  openUrlInSystemBrowser,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type {
  EUniversalSearchSource,
  IUniversalSearchDapp,
} from '@onekeyhq/shared/types/search';

import { useWebSiteHandler } from '../../../Discovery/hooks/useWebSiteHandler';
import { confirmHex64WebSearch } from '../confirmHex64WebSearch';

interface IUniversalSearchDappItemProps {
  item: IUniversalSearchDapp;
  getSearchInput: () => string;
  source: EUniversalSearchSource;
  // Set only on the web search row that universal search offers for bare
  // 32-byte hex, which may be a transaction hash or a private key: the text
  // that the row shows. A press asks first, and then searches for this text
  // outside the app.
  hex64WebSearchText?: string;
}

function openInSystemBrowser(url: string) {
  if (platformEnv.isNative) {
    // The error of a failed open holds the address, so it ends here.
    void openUrlInSystemBrowser(url).catch(() => {});
    return;
  }
  openUrlExternal(url);
}

export function UniversalSearchDappItem({
  item,
  getSearchInput,
  source,
  hex64WebSearchText,
}: IUniversalSearchDappItemProps) {
  const intl = useIntl();
  const { name, dappId, logo, isExactUrl } = item.payload;
  const isGoogle = isGoogleSearchItem(dappId);
  const handleWebSite = useWebSiteHandler();
  const universalSearchActions = useUniversalSearchActions();
  const isAskingRef = useRef(false);

  // Format text content based on display rules
  const formatDisplayText = useCallback((text: string): string => {
    // Short content (≤12 characters): show all
    if (text.length <= 12) {
      return text;
    }
    // Long content (>12 characters): show first 12 characters with ellipsis
    return `${text.substring(0, 12)}...`;
  }, []);

  // Extract main domain from URL and apply display rules
  const extractMainDomain = useCallback(
    (url: string): string => {
      try {
        // Remove protocol and www
        let domain = url.replace(/^https?:\/\//, '').replace(/^www\./, '');

        // Remove path, query, and fragment
        domain = domain.split('/')[0].split('?')[0].split('#')[0];

        // Apply display rules to domain
        return formatDisplayText(domain);
      } catch {
        return formatDisplayText(url);
      }
    },
    [formatDisplayText],
  );

  // Check if input is URL and process display text
  const processSearchInput = useCallback(
    (searchInput: string, fallbackText: string) => {
      const isUrl =
        searchInput.match(/^https?:\/\//) || searchInput.includes('.');

      // For display: use formatted text
      const displayText = isUrl
        ? extractMainDomain(searchInput)
        : formatDisplayText(fallbackText);

      // For auto-fill: use original full text
      const autoFillText = isUrl ? searchInput : fallbackText;

      return {
        isUrl,
        displayText,
        autoFillText,
        originalInput: searchInput,
      };
    },
    [extractMainDomain, formatDisplayText],
  );

  const handlePress = useCallback(async () => {
    // Read once: the steps below run later, and the field may have changed by
    // then.
    const searchInput = hex64WebSearchText ?? getSearchInput();
    const isHex64WebSearch =
      isGoogle &&
      hex64WebSearchText !== undefined &&
      isHex64KeyFormat(hex64WebSearchText);
    // The web search row sends this text to the search engine. For a wallet
    // credential the press does nothing: no step below runs. Bare 32-byte hex
    // may be one, so there the user decides.
    if (isHex64WebSearch) {
      // A second press can come before the dialog covers the row.
      if (isAskingRef.current) {
        return;
      }
      isAskingRef.current = true;
      const isConfirmed = await confirmHex64WebSearch({
        intl,
        text: searchInput,
      });
      isAskingRef.current = false;
      if (!isConfirmed) {
        return;
      }
    } else if (
      isGoogle &&
      (await backgroundApiProxy.serviceDiscovery.isWalletSecretSearchInput(
        searchInput,
      ))
    ) {
      return;
    }

    defaultLogger.universalSearch.search.universalSearchClick({
      source,
      searchText: searchInput,
      type: item.type,
      // The row of a typed address is not a listed dApp, whatever ID it has.
      itemId: isExactUrl ? '' : (dappId ?? ''),
      itemTitle: name,
    });

    // Not in the in-app browser, which keeps the address with its tab. Web and
    // the extension have none: `handleWebSite` opens a browser tab there.
    if (isHex64WebSearch && (platformEnv.isDesktop || platformEnv.isNative)) {
      openInSystemBrowser(uriUtils.buildGoogleSearchUrl(searchInput));
      return;
    }

    setTimeout(() => {
      handleWebSite({
        dApp: isGoogle ? undefined : item.payload,
        // @ts-expect-error
        webSite: isGoogle
          ? {
              title: 'Google',
              // Always open a search results page: passing the raw input would
              // let URL validation turn queries like "baidu.com" into a site.
              url: uriUtils.buildGoogleSearchUrl(searchInput),
            }
          : undefined,
        enterMethod: EEnterMethod.search,
      });
    }, 100);

    // Bare 32-byte hex is the format of a private key too: not kept.
    if (isHex64WebSearch) {
      return;
    }

    // Add to recent search list
    setTimeout(() => {
      const { isUrl, displayText, autoFillText } = processSearchInput(
        searchInput,
        isGoogle ? searchInput : name,
      );

      if (isGoogle) {
        const encodedSearchInput = encodeURIComponent(searchInput);
        universalSearchActions.current.addIntoRecentSearchList({
          id: `dapp-google-search-${encodedSearchInput}`,
          text: displayText,
          type: item.type,
          timestamp: Date.now(),
          extra: {
            isGoogleSearch: 'true',
            searchQuery: searchInput,
            originalUrl: searchInput,
            autoFillText,
          },
        });
      } else {
        const recordId = isUrl
          ? `dapp-url-${encodeURIComponent(searchInput)}`
          : `dapp-${dappId}-${encodeURIComponent(name)}`;

        universalSearchActions.current.addIntoRecentSearchList({
          id: recordId,
          text: displayText,
          type: item.type,
          timestamp: Date.now(),
          extra: {
            dappId,
            dappName: name,
            dappUrl: item.payload.url || '',
            autoFillText,
            ...(isUrl
              ? {
                  isUrlSearch: 'true',
                  originalUrl: searchInput,
                }
              : {}),
          },
        });
      }
    }, 10);
  }, [
    hex64WebSearchText,
    intl,
    getSearchInput,
    handleWebSite,
    isGoogle,
    item,
    name,
    dappId,
    isExactUrl,
    universalSearchActions,
    processSearchInput,
    source,
  ]);

  return (
    <ListItem
      onPress={handlePress}
      renderAvatar={
        <Image
          size="$10"
          borderRadius="$2"
          borderWidth={StyleSheet.hairlineWidth}
          borderColor="$borderSubdued"
          source={{ uri: logo }}
          fallback={
            <Image.Fallback
              bg="$bgStrong"
              justifyContent="center"
              alignItems="center"
            >
              <Icon name="GlobusOutline" size="$10" />
            </Image.Fallback>
          }
        />
      }
      title={name}
      titleProps={{
        color: isGoogle ? '$textSubdued' : '$text',
      }}
    />
  );
}
