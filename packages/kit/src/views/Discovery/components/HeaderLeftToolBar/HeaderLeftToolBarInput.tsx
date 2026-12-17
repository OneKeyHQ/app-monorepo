import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { ColorTokens, IScrollViewRef, Icon } from '@onekeyhq/components';
import { Input, Popover, ScrollView, Stack } from '@onekeyhq/components';
import useListenTabFocusState from '@onekeyhq/kit/src/hooks/useListenTabFocusState';
import { useShortcutsOnRouteFocused } from '@onekeyhq/kit/src/hooks/useShortcutsOnRouteFocused';
import { usePrimeAvailable } from '@onekeyhq/kit/src/views/Prime/hooks/usePrimeAvailable';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { TranslatePopoverContent } from '../../hooks/usePageTranslation';
import { useSearchModalData } from '../../hooks/useSearchModalData';
import { useSearchPopover } from '../../hooks/useSearchPopover';
import { useSearchPopoverShortcutsFeatureFlag } from '../../hooks/useSearchPopoverFeatureFlag';
import { useWebSiteHandler } from '../../hooks/useWebSiteHandler';
import { SearchPopover } from '../../pages/Dashboard/Welcome/SearchPopover';
import { formatHiddenHttpsUrl } from '../../utils/explorerUtils';
import { DappInfoPopoverContent } from '../DappInfoPopoverContent';
import { SearchResultContent } from '../SearchResultContent';

import type { ISearchResultContentRef } from '../SearchResultContent';
import type { TextInputInstance } from 'react-native';

interface IHeaderLeftToolBarInputProps {
  iconConfig: {
    iconName: NonNullable<Parameters<typeof Icon>[0]['name']>;
    iconColor: ColorTokens;
  };
  url: string;
  isBookmark?: boolean;
  isPinned?: boolean;
  onBookmarkPress?: (bookmark: boolean) => void;
  onPinnedPress?: (pinned: boolean) => void;
  inputProps?: {
    onPress?: () => void;
  };
  hostSecurity: any;
  isLoading?: boolean;
  isTranslated?: boolean;
  onTranslate?: () => void;
  onRetranslate?: () => void;
  onTestAITranslateError?: (testFlag: string) => void;
}

function HeaderLeftToolBarInput({
  iconConfig,
  url,
  isBookmark,
  isPinned,
  onBookmarkPress,
  onPinnedPress,
  inputProps,
  hostSecurity,
  isLoading,
  isTranslated,
  onTranslate,
  onRetranslate,
  onTestAITranslateError,
}: IHeaderLeftToolBarInputProps) {
  const intl = useIntl();
  const { isPrimeAvailable } = usePrimeAvailable();
  const [translateIsOpen, setTranslateIsOpen] = useState(false);
  const [translateShowSettings, setTranslateShowSettings] = useState(false);
  const handleTranslateOpenChange = useCallback((isOpen: boolean) => {
    if (!isOpen) {
      setTranslateShowSettings(false);
    }
    setTranslateIsOpen(isOpen);
  }, []);
  const [dappInfoIsOpen, setDappInfoIsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [internalValue, setInternalValue] = useState('');
  const scrollViewRef = useRef<IScrollViewRef>(null);
  const searchResultRef = useRef<ISearchResultContentRef>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const { hiddenHttpsUrl } = formatHiddenHttpsUrl(url);
  const searchPopoverShortcutsFeatureFlag =
    useSearchPopoverShortcutsFeatureFlag();
  const handleWebSite = useWebSiteHandler();

  const resetInputToUrl = useCallback(() => {
    if (hiddenHttpsUrl) {
      setInternalValue(hiddenHttpsUrl);
      setSearchValue(hiddenHttpsUrl);
    }
  }, [hiddenHttpsUrl]);

  useEffect(() => {
    resetInputToUrl();
  }, [resetInputToUrl]);

  useEffect(() => {
    if (isLoading) {
      resetInputToUrl();
    }
  }, [isLoading, resetInputToUrl]);

  const {
    localData,
    searchList,
    displaySearchList,
    displayHistoryList,
    SEARCH_ITEM_ID,
    totalItems,
    refreshLocalData,
  } = useSearchModalData(searchValue);

  const {
    selectedIndex,
    handleKeyDown,
    handleCompositionStart,
    handleCompositionEnd,
    handleInputBlur,
    isPopoverOpen,
    isPopoverVisible,
    setIsPopoverOpen,
  } = useSearchPopover({
    refreshLocalData,
    scrollViewRef: scrollViewRef as any,
    totalItems,
    searchValue,
    displaySearchList,
    displayHistoryList,
    onEnterPress: () => {
      if (searchResultRef.current) {
        searchResultRef.current.openSelectedItem();
        setIsPopoverOpen(false);
      } else if (isPopoverOpen && searchValue) {
        // Nothing is listed: the web search row is withheld for a wallet
        // credential, or still is while new text is checked, and nothing
        // else matches. Enter submits the text with the same check.
        handleWebSite({
          webSite: {
            url: searchValue,
            title: searchValue,
            logo: undefined,
            sortIndex: undefined,
          },
          useCurrentWindow: !isPinned,
          enterMethod: EEnterMethod.search,
        });
        setIsPopoverOpen(false);
      }

      inputRef.current?.blur();
    },
    onEscape: () => {
      inputRef.current?.blur();
    },
  });

  useShortcutsOnRouteFocused(EShortcutEvents.ChangeCurrentTabUrl, () => {
    if (searchPopoverShortcutsFeatureFlag) {
      inputRef.current?.focus();
    }
  });

  useShortcutsOnRouteFocused(EShortcutEvents.Refresh, () => {
    if (searchPopoverShortcutsFeatureFlag) {
      inputRef.current?.blur();

      if (hiddenHttpsUrl) {
        setInternalValue(hiddenHttpsUrl);
      }
    }
  });

  useListenTabFocusState(ETabRoutes.Discovery, () => {
    resetInputToUrl();
  });

  return (
    <Stack
      flex={1}
      minWidth={platformEnv.isDesktop ? 0 : undefined}
      onPress={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Input
        ref={inputRef}
        containerProps={{ mx: '$6', flex: 1 } as any}
        size="small"
        leftAddOnProps={{
          ...iconConfig,
          iconSize: '$4',
          mr: '$-2',
          onPress: () => {
            setDappInfoIsOpen(true);
          },
        }}
        pb="$1.5"
        value={internalValue}
        onChangeText={(text) => {
          setInternalValue(text);
          setSearchValue(text);
          setIsPopoverOpen(true);
        }}
        onBlur={handleInputBlur}
        selectTextOnFocus
        testID="explore-index-search-input"
        onFocus={() => setIsPopoverOpen(true)}
        // RN-web maps onKeyPress to keydown; do not also bind onKeyDown.
        onKeyPress={handleKeyDown}
        // Ignored IME confirm Enter does not preventDefault; skip RN-web auto-blur.
        blurOnSubmit={false}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        addOns={[
          ...(isPrimeAvailable
            ? [
                {
                  iconName: isTranslated
                    ? ('TranslateSolid' as const)
                    : ('TranslateOutline' as const),
                  onPress: () => setTranslateIsOpen(true),
                  tooltipProps: {
                    renderContent: intl.formatMessage({
                      id: ETranslations.browser_translate_settings_title,
                    }),
                  },
                  testID: 'browser-bar-translate',
                  // Highlighted while the page is in translate mode.
                  ...(isTranslated && {
                    iconColor: '$iconSuccess' as const,
                  }),
                },
              ]
            : []),
          {
            iconName: isBookmark ? 'StarSolid' : 'StarOutline',
            onPress: () => onBookmarkPress?.(!isBookmark),
            tooltipProps: {
              shortcutKey: EShortcutEvents.AddOrRemoveBookmark,
              renderContent: intl.formatMessage({
                id: isBookmark
                  ? ETranslations.explore_remove_bookmark
                  : ETranslations.explore_add_bookmark,
              }),
            },
            testID: `action-header-item-${
              !isBookmark ? 'bookmark' : 'remove-bookmark'
            }`,
            ...(isBookmark && {
              iconColor: '$icon',
            }),
          },
          {
            iconName: isPinned ? 'ThumbtackSolid' : 'ThumbtackOutline',
            onPress: () => onPinnedPress?.(!isPinned),
            tooltipProps: {
              shortcutKey: EShortcutEvents.PinOrUnpinTab,
              renderContent: intl.formatMessage({
                id: isPinned
                  ? ETranslations.explore_unpin
                  : ETranslations.explore_pin,
              }),
            },
            testID: `action-header-item-${!isPinned ? 'pin' : 'un-pin'}`,
            ...(isPinned && {
              iconColor: '$icon',
            }),
          },
        ]}
        {...inputProps}
      />
      <Stack ml={24}>
        <Popover
          placement="bottom-start"
          title={intl.formatMessage({ id: ETranslations.global_info })}
          open={dappInfoIsOpen}
          onOpenChange={setDappInfoIsOpen}
          renderTrigger={<Stack />}
          renderContent={({ closePopover }) => (
            <DappInfoPopoverContent
              iconConfig={iconConfig}
              hostSecurity={hostSecurity}
              closePopover={closePopover}
            />
          )}
        />
        <Popover
          placement="bottom-end"
          title={intl.formatMessage({
            id: ETranslations.browser_translate_settings_title,
          })}
          open={translateIsOpen}
          onOpenChange={handleTranslateOpenChange}
          renderTrigger={<Stack />}
          renderContent={
            <TranslatePopoverContent
              isTranslated={!!isTranslated}
              onTranslate={onTranslate ?? (() => {})}
              onRetranslate={onRetranslate}
              onTestAITranslateError={onTestAITranslateError}
              showSettings={translateShowSettings}
              onShowSettingsChange={setTranslateShowSettings}
            />
          }
        />
      </Stack>

      <SearchPopover
        containerProps={{
          px: 24,
        }}
        isOpen={isPopoverVisible}
      >
        <ScrollView ref={scrollViewRef} maxHeight={310}>
          <Stack py="$2">
            <SearchResultContent
              useCurrentWindow={!isPinned}
              searchValue={searchValue}
              localData={localData}
              searchList={searchList}
              displaySearchList={displaySearchList}
              displayBookmarkList={false}
              displayHistoryList={displayHistoryList}
              SEARCH_ITEM_ID={SEARCH_ITEM_ID}
              selectedIndex={selectedIndex}
              innerRef={searchResultRef as any}
              onItemClick={() => {
                setIsPopoverOpen(false);
              }}
            />
          </Stack>
        </ScrollView>
      </SearchPopover>
    </Stack>
  );
}

export default HeaderLeftToolBarInput;
