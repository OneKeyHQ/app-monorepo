import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  Image,
  SizableText,
  Skeleton,
  Stack,
  XStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import {
  EDiscoveryModalRoutes,
  EModalRoutes,
  EModalSettingRoutes,
} from '@onekeyhq/shared/src/routes';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

import { useWebSiteHandler } from '../hooks/useWebSiteHandler';
import { DappSearchModalSectionHeader } from '../pages/SearchModal/DappSearchModalSectionHeader';
import { DiscoveryTestIDs } from '../testIDs';

import { DiscoveryIcon } from './DiscoveryIcon';

import type { ILocalDataType } from '../hooks/useSearchModalData';
import type { IDiscoverySearchListItem } from '../utils/searchResultRanking';

const URL_PROTOCOL_PREFIX_REGEXP = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//u;

const LoadingSkeleton = (
  <Image.Loading>
    <Skeleton width="100%" height="100%" />
  </Image.Loading>
);

export interface ISearchResultContentRef {
  openSelectedItem: () => void;
}

interface ISearchResultContentProps {
  searchValue: string;
  localData: ILocalDataType | null;
  searchList: IDiscoverySearchListItem[];
  displaySearchList: boolean;
  displayBookmarkList: boolean;
  displayHistoryList: boolean;
  SEARCH_ITEM_ID: string;
  useCurrentWindow?: boolean;
  tabId?: string;
  onItemClick?: (item: { url: string; title: string; logo?: string }) => void;
  selectedIndex?: number;
  innerRef?: React.RefObject<ISearchResultContentRef>;
}

const HTML_ANCHOR_TAG_REGEXP = /<\/?a(?:\s[^>]*)?>/giu;

function escapeRegExp(value: string) {
  return value.replace(/[[\]()+?*^$.|\\{}]/g, '\\$&');
}

function stripSearchResultTitleMarkup(title: string) {
  return title.replace(HTML_ANCHOR_TAG_REGEXP, '');
}

function getSearchResultTitleParts({
  title,
  keyword,
}: {
  title: string;
  keyword?: string;
}) {
  const normalizedTitle = stripSearchResultTitleMarkup(title);
  const normalizedKeyword = keyword?.trim();
  if (!normalizedKeyword) {
    return [{ text: normalizedTitle, highlighted: false }];
  }

  const keywordRegExp = new RegExp(
    `(${escapeRegExp(normalizedKeyword)})`,
    'ig',
  );
  return normalizedTitle
    .split(keywordRegExp)
    .filter(Boolean)
    .map((text) => ({
      text,
      highlighted: text.toLowerCase() === normalizedKeyword.toLowerCase(),
    }));
}

function DappSearchResultTitle({
  item,
}: {
  item: Extract<IDiscoverySearchListItem, { type: 'dapp' }>;
}) {
  const titleParts = getSearchResultTitleParts({
    title: item.title,
    keyword: item.keyword,
  });

  return (
    <SizableText numberOfLines={1} size="$bodyLgMedium" flex={1}>
      {titleParts.map((part, index) =>
        part.highlighted ? (
          <SizableText
            key={`${part.text}-${index}`}
            size="$bodyLgMedium"
            color="$textInfo"
          >
            {part.text}
          </SizableText>
        ) : (
          part.text
        ),
      )}
    </SizableText>
  );
}

export function SearchResultContent({
  searchValue,
  localData,
  searchList,
  displaySearchList,
  displayBookmarkList,
  displayHistoryList,
  SEARCH_ITEM_ID,
  useCurrentWindow,
  tabId,
  onItemClick,
  selectedIndex = -1,
  innerRef,
}: ISearchResultContentProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const handleWebSite = useWebSiteHandler();
  const [devSettings] = useDevSettingsPersistAtom();

  // State for keeping track of which section is active
  const [selectedSection, setSelectedSection] = useState<
    'search' | 'bookmark' | 'history'
  >('search');

  // References to track the number of items in each section
  const searchListRef = useRef<any>(null);
  const bookmarkListRef = useRef<any>(null);
  const historyListRef = useRef<any>(null);

  // References to track individual item elements
  const searchItemsRef = useRef<any[]>([]);
  const bookmarkItemsRef = useRef<any[]>([]);
  const historyItemsRef = useRef<any[]>([]);

  // Get total number of items in each section
  const searchCount = displaySearchList ? searchList.length : 0;
  const bookmarkCount = displayBookmarkList
    ? localData?.bookmarkData?.length || 0
    : 0;
  const historyCount = displayHistoryList
    ? localData?.historyData?.length || 0
    : 0;
  const showLocalhostDevSettingHint =
    devSettings.enabled &&
    !devSettings.settings?.allowLocalhostUrlInDAppBrowser &&
    uriUtils.isLocalhostOrPrivateIpUrl(searchValue);

  const handleOpenLocalhostDevSetting = useCallback(() => {
    navigation.pushModal(EModalRoutes.SettingModal, {
      screen: EModalSettingRoutes.SettingListSubModal,
      params: {
        name: 'Dev',
      },
    });
  }, [navigation]);

  // Helper functions to calculate adjusted indices
  const getAdjustedBookmarkIndex = useCallback(() => {
    if (selectedSection !== 'bookmark') return -1;
    return displaySearchList ? selectedIndex - searchCount : selectedIndex;
  }, [selectedSection, selectedIndex, displaySearchList, searchCount]);

  const getAdjustedHistoryIndex = useCallback(() => {
    if (selectedSection !== 'history') return -1;

    if (displaySearchList && displayBookmarkList) {
      return selectedIndex - searchCount - bookmarkCount;
    }

    if (displaySearchList) {
      return selectedIndex - searchCount;
    }

    if (displayBookmarkList) {
      return selectedIndex - bookmarkCount;
    }

    return selectedIndex;
  }, [
    selectedSection,
    selectedIndex,
    displaySearchList,
    displayBookmarkList,
    searchCount,
    bookmarkCount,
  ]);

  // Section-specific index calculation as memoized values
  const searchIndex = useCallback(
    (index: number) => selectedSection === 'search' && selectedIndex === index,
    [selectedSection, selectedIndex],
  );

  const bookmarkIndex = useCallback(
    (index: number) =>
      selectedSection === 'bookmark' && getAdjustedBookmarkIndex() === index,
    [selectedSection, getAdjustedBookmarkIndex],
  );

  const historyIndex = useCallback(
    (index: number) =>
      selectedSection === 'history' && getAdjustedHistoryIndex() === index,
    [selectedSection, getAdjustedHistoryIndex],
  );

  // Update selectedSection based on displayedSections and selectedIndex
  useEffect(() => {
    // Default section based on what's displayed
    if (selectedIndex === -1) {
      if (displaySearchList) {
        setSelectedSection('search');
      } else if (displayBookmarkList) {
        setSelectedSection('bookmark');
      } else if (displayHistoryList) {
        setSelectedSection('history');
      }
      return;
    }

    // Determine which section the selectedIndex belongs to
    if (displaySearchList && selectedIndex < searchCount) {
      setSelectedSection('search');
    } else if (displayBookmarkList) {
      const adjustedIndex = displaySearchList
        ? selectedIndex - searchCount
        : selectedIndex;
      if (adjustedIndex >= 0 && adjustedIndex < bookmarkCount) {
        setSelectedSection('bookmark');
      }
    } else if (displayHistoryList) {
      const combinedCount =
        (displaySearchList ? searchCount : 0) +
        (displayBookmarkList ? bookmarkCount : 0);
      if (selectedIndex >= combinedCount) {
        setSelectedSection('history');
      }
    }
  }, [
    selectedIndex,
    displaySearchList,
    displayBookmarkList,
    displayHistoryList,
    searchCount,
    bookmarkCount,
    historyCount,
  ]);

  const handleBookmarkItemClick = useCallback(
    (item: { url: string; title: string; logo?: string }) => {
      onItemClick?.(item);

      handleWebSite({
        webSite: {
          url: item.url,
          title: item.title,
          logo: item.logo,
          sortIndex: undefined,
        },
        useCurrentWindow,
        tabId,
        enterMethod: EEnterMethod.bookmarkInSearch,
      });
    },
    [handleWebSite, onItemClick, tabId, useCurrentWindow],
  );

  const handleHistoryItemClick = useCallback(
    (item: { url: string; title: string; logo?: string }) => {
      onItemClick?.(item);

      handleWebSite({
        webSite: {
          url: item.url,
          title: item.title,
          logo: item.logo,
          sortIndex: undefined,
        },
        useCurrentWindow,
        tabId,
        enterMethod: EEnterMethod.historyInSearch,
      });
    },
    [handleWebSite, onItemClick, tabId, useCurrentWindow],
  );

  const openWebSearch = useCallback(
    async (query: string) => {
      const searchUrl = uriUtils.buildGoogleSearchUrl(query);
      // The list closes at the press, as for any row: once the check below
      // answers, the field or the screen may hold something else.
      onItemClick?.({
        url: searchUrl,
        title: query,
        logo: undefined,
      });
      // A wallet credential gets no web search: the URL built above is not
      // opened.
      if (
        await backgroundApiProxy.serviceDiscovery.isWalletSecretSearchInput(
          query,
        )
      ) {
        return;
      }
      handleWebSite({
        webSite: {
          url: searchUrl,
          title: query,
          logo: undefined,
          sortIndex: undefined,
        },
        useCurrentWindow,
        tabId,
        enterMethod: EEnterMethod.search,
      });
    },
    [handleWebSite, onItemClick, tabId, useCurrentWindow],
  );

  // Handlers for different types of items
  const handleSearchItemClick = useCallback(
    (item: IDiscoverySearchListItem) => {
      if (item.type === 'bookmark') {
        handleBookmarkItemClick(item.bookmark);
        return;
      }
      if (item.type === 'history') {
        handleHistoryItemClick(item.history);
        return;
      }

      if (item.type === 'search-action') {
        void openWebSearch(searchValue);
        return;
      }

      const trimmedSearchValue = searchValue.trim();
      let dappToOpen = item.dapp;
      if (
        item.isExactUrl &&
        trimmedSearchValue &&
        !URL_PROTOCOL_PREFIX_REGEXP.test(trimmedSearchValue) &&
        (uriUtils.isLocalhostUrl(trimmedSearchValue) ||
          uriUtils.isIpAddressUrl(trimmedSearchValue))
      ) {
        const normalizedUrl = uriUtils.ensureHttpPrefix(trimmedSearchValue);
        dappToOpen = {
          ...item.dapp,
          url: normalizedUrl,
          name: item.dapp.name.includes(item.dapp.url)
            ? item.dapp.name.replace(item.dapp.url, normalizedUrl)
            : item.dapp.name,
        };
      }

      onItemClick?.({
        url: dappToOpen.url,
        title: dappToOpen.name,
        logo: dappToOpen.logo,
      });
      handleWebSite({
        dApp: dappToOpen,
        useCurrentWindow,
        tabId,
        enterMethod: EEnterMethod.search,
      });
    },
    [
      handleBookmarkItemClick,
      handleHistoryItemClick,
      handleWebSite,
      onItemClick,
      openWebSearch,
      searchValue,
      tabId,
      useCurrentWindow,
    ],
  );

  const openSelectedItem = useCallback(() => {
    // Priority: Check if first item is exact URL match when no item is manually selected
    try {
      if (
        displaySearchList &&
        searchList.length > 0 &&
        searchList[0].type === 'dapp' &&
        searchList[0].isExactUrl &&
        selectedIndex === -1
      ) {
        handleSearchItemClick(searchList[0]);
        return { type: 'exactUrl' };
      }
    } catch (error) {
      console.error('SearchResultContent.openSelectedItem failed:', error);
    }

    if (
      selectedSection === 'search' &&
      displaySearchList &&
      searchList[selectedIndex]
    ) {
      handleSearchItemClick(searchList[selectedIndex]);
      return { type: 'search' };
    }

    if (
      selectedSection === 'bookmark' &&
      displayBookmarkList &&
      localData?.bookmarkData
    ) {
      const adjustedIndex = getAdjustedBookmarkIndex();
      if (adjustedIndex >= 0 && adjustedIndex < localData.bookmarkData.length) {
        handleBookmarkItemClick(localData.bookmarkData[adjustedIndex]);
      }
      return { type: 'bookmark' };
    }

    if (
      selectedSection === 'history' &&
      displayHistoryList &&
      localData?.historyData
    ) {
      const adjustedIndex = getAdjustedHistoryIndex();
      if (adjustedIndex >= 0 && adjustedIndex < localData.historyData.length) {
        handleHistoryItemClick(localData.historyData[adjustedIndex]);
      }
      return { type: 'history' };
    }

    if (searchValue) {
      handleSearchItemClick({
        type: 'search-action',
        key: SEARCH_ITEM_ID,
        title: searchValue,
        url: searchValue,
        logo: '',
      });
      return { type: 'search' };
    }
    return { type: 'null' };
  }, [
    selectedSection,
    displaySearchList,
    searchList,
    selectedIndex,
    displayBookmarkList,
    localData?.bookmarkData,
    localData?.historyData,
    displayHistoryList,
    searchValue,
    handleSearchItemClick,
    getAdjustedBookmarkIndex,
    handleBookmarkItemClick,
    getAdjustedHistoryIndex,
    handleHistoryItemClick,
    SEARCH_ITEM_ID,
  ]);

  // Expose functions to parent components
  useImperativeHandle(
    innerRef,
    () => ({
      openSelectedItem,
    }),
    [openSelectedItem],
  );

  const renderList = useCallback(
    (list: IDiscoverySearchListItem[]) =>
      list.map((item, index) => (
        <ListItem
          key={item.key}
          // @ts-expect-error
          ref={
            ((el: any) => {
              searchItemsRef.current[index] = el;
            }) as any
          }
          avatarProps={{
            src:
              item.type === 'dapp' ? item.logo || item.originLogo : item.logo,
            loading: LoadingSkeleton,
            bg: '$bgStrong',
            fallbackProps: {
              bg: '$transparent',
              justifyContent: 'center',
              alignItems: 'center',
              children: <Icon name="GlobusOutline" />,
            },
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: '$borderSubdued',
          }}
          {...(item.type === 'dapp'
            ? {
                renderItemText: () => <DappSearchResultTitle item={item} />,
                subtitleProps: {
                  numberOfLines: 1,
                },
              }
            : {
                title: item.title,
                titleMatch:
                  item.type === 'search-action' ? undefined : item.titleMatch,
                titleProps: {
                  numberOfLines: 1,
                },
                subtitle: item.type === 'search-action' ? undefined : item.url,
                subTitleMatch:
                  item.type === 'search-action' ? undefined : item.urlMatch,
                subtitleProps: {
                  numberOfLines: 1,
                },
              })}
          bg={searchIndex(index) ? '$bgActive' : undefined}
          onPress={() => handleSearchItemClick(item)}
          testID={DiscoveryTestIDs.dappSearchItem(index)}
        />
      )),
    [handleSearchItemClick, searchIndex],
  );

  return (
    <>
      {showLocalhostDevSettingHint ? (
        <ListItem
          icon="CodeOutline"
          title={intl.formatMessage({
            id: ETranslations.browser_local_urls_blocked__title,
          })}
          subtitle={intl.formatMessage({
            id: ETranslations.browser_local_urls_dev_setting__desc,
          })}
          subtitleProps={{
            numberOfLines: 2,
          }}
          drillIn
          onPress={handleOpenLocalhostDevSetting}
          testID="discovery-localhost-dev-setting-hint"
        />
      ) : null}
      {displaySearchList ? (
        <Stack ref={searchListRef}>{renderList(searchList)}</Stack>
      ) : null}

      {displayBookmarkList ? (
        <Stack ref={bookmarkListRef}>
          <DappSearchModalSectionHeader
            title={intl.formatMessage({
              id: ETranslations.explore_bookmarks,
            })}
            onMorePress={() => {
              navigation.pushModal(EModalRoutes.DiscoveryModal, {
                screen: EDiscoveryModalRoutes.BookmarkListModal,
              });
            }}
          />
          <XStack $gtMd={{ px: '$3' }}>
            {localData?.bookmarkData?.map((item, index) => (
              <Stack
                key={index}
                ref={(el) => {
                  bookmarkItemsRef.current[index] = el;
                }}
                flexBasis="25%"
                alignItems="center"
                py="$2"
                $gtMd={{
                  flexBasis: '16.66666667%',
                }}
                onPress={() => handleBookmarkItemClick(item)}
                focusStyle={{ bg: '$bgActive' }}
                hoverStyle={{ bg: '$bgHover' }}
                pressStyle={{ bg: '$bgActive' }}
                borderRadius="$3"
                bg={bookmarkIndex(index) ? '$bgActive' : undefined}
              >
                <DiscoveryIcon uri={item.logo} size="$14" borderRadius="$3" />
                <SizableText
                  mt="$2"
                  px="$2"
                  size="$bodyLgMedium"
                  textAlign="center"
                  $gtMd={{
                    size: '$bodyMdMedium',
                  }}
                  numberOfLines={1}
                >
                  {item.title}
                </SizableText>
              </Stack>
            ))}
          </XStack>
        </Stack>
      ) : null}
      {displayHistoryList ? (
        <Stack pt="$5" ref={historyListRef}>
          <DappSearchModalSectionHeader
            title={intl.formatMessage({
              id: ETranslations.browser_recently_closed,
            })}
            onMorePress={() => {
              navigation.pushModal(EModalRoutes.DiscoveryModal, {
                screen: EDiscoveryModalRoutes.HistoryListModal,
              });
            }}
          />
          {localData?.historyData.map((item, index) => (
            <ListItem
              key={index}
              // @ts-expect-error
              ref={(el: any) => {
                historyItemsRef.current[index] = el;
              }}
              avatarProps={{
                src: item.logo,
                loading: LoadingSkeleton,
                fallbackProps: {
                  bg: '$bgStrong',
                  justifyContent: 'center',
                  alignItems: 'center',
                  children: <Icon name="GlobusOutline" />,
                },
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: '$borderSubdued',
              }}
              title={item.title}
              titleMatch={item.titleMatch}
              titleProps={{
                numberOfLines: 1,
              }}
              subtitle={item.url}
              subTitleMatch={item.urlMatch}
              subtitleProps={{
                numberOfLines: 1,
              }}
              testID={DiscoveryTestIDs.searchModalItem(item.title)}
              bg={historyIndex(index) ? '$bgActive' : undefined}
              onPress={() => handleHistoryItemClick(item)}
            />
          ))}
        </Stack>
      ) : null}
    </>
  );
}
