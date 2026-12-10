import {
  type FC,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Empty,
  SearchBar,
  SectionList,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { ISectionListProps, ISectionListRef } from '@onekeyhq/components';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { NETWORK_SHOW_VALUE_THRESHOLD_USD } from '@onekeyhq/shared/src/consts/networkConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IChainSelectorParams } from '@onekeyhq/shared/src/routes/chainSelector';
import { EAppSWRCacheScopes } from '@onekeyhq/shared/src/storage/syncStorageKeys';

import { useAndroidFlashListInitialScrollFix } from '../../hooks/useAndroidFlashListInitialScrollFix';
import { usePureChainSelectorSections } from '../../hooks/usePureChainSelectorSections';
import { ChainSelectorTestIDs } from '../../testIDs';
import { CELL_HEIGHT } from '../../types';
import RecentNetworks from '../RecentNetworks';

import type {
  IPureChainSelectorSectionListItem,
  IServerNetworkMatch,
} from '../../types';

const ListEmptyComponent = () => {
  const intl = useIntl();
  return (
    <Empty
      illustration="BlockQuestionMark"
      title={intl.formatMessage({
        id: ETranslations.global_no_results,
      })}
    />
  );
};

type IChainSelectorSectionListContentProps = {
  sections: IPureChainSelectorSectionListItem[];
  networkId?: string;
  onPressItem?: (network: IServerNetworkMatch) => void;
  recentNetworksEnabled?: boolean;
  networks: IServerNetworkMatch[];
  listRef: React.RefObject<ISectionListRef<any>>;
  onScrollBeginDrag?: () => void;
  androidScrollProps?: Record<string, unknown>;
  accountNetworkValues?: Record<string, string>;
  accountNetworkValueCurrency?: string;
  hideLowValueNetworkValue?: boolean;
  highlightSelected?: boolean;
  featuredNetwork?: IChainSelectorParams['featuredNetwork'];
};

const ChainSelectorSectionListContent = ({
  sections,
  onPressItem,
  networkId,
  initialScrollIndex,
  listRef,
  onScrollBeginDrag,
  androidScrollProps,
  accountNetworkValues,
  accountNetworkValueCurrency,
  hideLowValueNetworkValue,
  highlightSelected,
  featuredNetwork,
}: IChainSelectorSectionListContentProps & {
  initialScrollIndex: ISectionListProps<any>['initialScrollIndex'];
}) => {
  const { bottom } = useSafeAreaInsets();
  const intl = useIntl();

  const renderSectionHeader = useCallback(
    (item: { section: IPureChainSelectorSectionListItem }) => {
      if (item.section.title) {
        return <SectionList.SectionHeader title={item.section.title} />;
      }
      return <Stack />;
    },
    [],
  );

  return (
    <SectionList
      ref={listRef}
      useFlashList
      contentContainerStyle={
        platformEnv.isNative
          ? undefined
          : {
              minHeight: '100vh',
            }
      }
      ListFooterComponent={<Stack h={bottom || '$2'} />}
      estimatedItemSize={48}
      sections={sections}
      keyExtractor={(item) => (item as IServerNetworkMatch).id}
      renderSectionHeader={renderSectionHeader}
      initialScrollIndex={initialScrollIndex}
      {...androidScrollProps}
      onScrollBeginDrag={onScrollBeginDrag}
      renderItem={({
        item,
        section,
      }: {
        item: IServerNetworkMatch;
        section: IPureChainSelectorSectionListItem;
      }) => {
        const networkValue = accountNetworkValues?.[item.id] ?? '0';
        const shouldShowValue =
          accountNetworkValues !== undefined &&
          (!hideLowValueNetworkValue ||
            new BigNumber(networkValue || 0).gt(
              NETWORK_SHOW_VALUE_THRESHOLD_USD,
            ));
        const isSelected = networkId === item.id;
        const isFeaturedNetwork = item.id === featuredNetwork?.networkId;
        const isFeaturedDisabled = Boolean(
          isFeaturedNetwork && featuredNetwork.disabled,
        );

        return (
          <ListItem
            h={48}
            renderAvatar={
              <NetworkAvatarBase
                logoURI={item.logoURI}
                isCustomNetwork={item.isCustomNetwork}
                isAllNetworks={item.isAllNetworks}
                networkName={item.name}
                size="$8"
                allNetworksIconProps={{
                  color: '$iconActive',
                }}
              />
            }
            title={
              item.isAllNetworks
                ? intl.formatMessage({ id: ETranslations.global_all_networks })
                : item.name
            }
            bg={isSelected && highlightSelected ? '$bgActive' : undefined}
            opacity={section.isUnavailable ? 0.7 : 1}
            titleMatch={item.titleMatch}
            renderItemText={
              isFeaturedNetwork ? (
                <XStack flex={1} minWidth={0} alignItems="center" gap="$2">
                  <SizableText
                    size="$bodyLgMedium"
                    numberOfLines={1}
                    flexShrink={1}
                  >
                    {item.name}
                  </SizableText>
                  <Badge badgeSize="sm" px="$1.5" flexShrink={0}>
                    <Badge.Text>{featuredNetwork.badgeText}</Badge.Text>
                  </Badge>
                </XStack>
              ) : undefined
            }
            disabled={isFeaturedDisabled}
            onPress={
              !section.isUnavailable && !isFeaturedDisabled
                ? () => onPressItem?.(item)
                : undefined
            }
            testID={`select-item-${item.id}`}
          >
            {/* eslint-disable no-nested-ternary */}
            {highlightSelected ? null : isSelected ? (
              <ListItem.CheckMark key="checkmark" />
            ) : accountNetworkValues !== undefined ? (
              <Stack w="$5" />
            ) : null}
            {/* eslint-enable no-nested-ternary */}
            {shouldShowValue ? (
              <Currency
                hideValue
                numberOfLines={1}
                flexShrink={1}
                size="$bodyLgMedium"
                sourceCurrency={accountNetworkValueCurrency}
              >
                {networkValue}
              </Currency>
            ) : null}
          </ListItem>
        );
      }}
    />
  );
};

type IChainSelectorSectionListProps = {
  networks: IServerNetworkMatch[];
  networkId?: string;
  onPressItem?: (network: IServerNetworkMatch) => void;
  unavailable?: IServerNetworkMatch[];
  recentNetworksEnabled?: boolean;
  accountNetworkValues?: Record<string, string>;
  accountNetworkValueCurrency?: string;
  hideLowValueNetworkValue?: boolean;
  // Lift networks above the value threshold into a top "Networks with assets"
  // section, like the wallet network selector. Opt-in per caller.
  groupByNetworkValue?: boolean;
  highlightSelected?: boolean;
  // Listed first with its badge, above the sections; see IChainSelectorParams.
  featuredNetwork?: IChainSelectorParams['featuredNetwork'];
};

const usePending = () => {
  const [isPending, setIsPending] = useState(false);
  const timerIdRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const clearPendingTimer = useCallback(() => {
    clearTimeout(timerIdRef.current);
    timerIdRef.current = setTimeout(() => {
      setIsPending(false);
    }, 50);
  }, []);
  const changeIsPending = useCallback(
    (pending: boolean) => {
      setIsPending(pending);
      if (pending) {
        clearPendingTimer();
      }
    },
    [clearPendingTimer],
  );
  useEffect(
    () => () => {
      clearTimeout(timerIdRef.current);
    },
    [],
  );
  return [isPending, changeIsPending] as ReturnType<typeof useState>;
};

export const ChainSelectorSectionList: FC<IChainSelectorSectionListProps> = ({
  networks,
  networkId,
  unavailable,
  onPressItem,
  recentNetworksEnabled,
  accountNetworkValues,
  accountNetworkValueCurrency,
  hideLowValueNetworkValue,
  groupByNetworkValue,
  highlightSelected,
  featuredNetwork,
}) => {
  const [text, setText] = useState('');
  const intl = useIntl();
  const [isPending, _setIsPending] = usePending();
  const listRef = useRef<ISectionListRef<any> | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const onChangeText = useCallback((value: string) => {
    clearTimeout(typingTimerRef.current);
    if (!platformEnv.isNative) {
      // @ts-ignore
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
      if (listRef?.current?._listRef?._scrollRef) {
        // @ts-ignore
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
        listRef?.current?._listRef?._scrollRef?.scrollTo?.({
          y: 0,
          animated: false,
        });
      }

      if (listRef?.current && listRef.current.scrollToOffset) {
        listRef.current.scrollToOffset({
          offset: 0,
          animated: false,
        });
      }
    }
    setIsTyping(true);
    typingTimerRef.current = setTimeout(() => {
      setIsTyping(false);
    }, 100);
    setText(value.trim());
  }, []);

  const { sections } = usePureChainSelectorSections({
    networks,
    searchKey: text,
    unavailableNetworks: unavailable,
    accountNetworkValues: groupByNetworkValue
      ? accountNetworkValues
      : undefined,
    featuredNetworkId: featuredNetwork?.networkId,
  });

  const layoutList = useMemo(() => {
    let offset = 16;
    const layouts: {
      offset: number;
      length: number;
      index: number;
      sectionIndex?: number;
    }[] = [];
    sections.forEach((section, sectionIndex) => {
      if (sectionIndex !== 0) {
        layouts.push({
          offset,
          length: 20,
          index: layouts.length,
          sectionIndex,
        });
        offset += 20;
      }
      const headerHeight = section.title ? 36 : 0;
      layouts.push({
        offset,
        length: headerHeight,
        index: layouts.length,
        sectionIndex,
      });
      offset += headerHeight;
      section.data.forEach(() => {
        layouts.push({
          offset,
          length: CELL_HEIGHT,
          index: layouts.length,
          sectionIndex,
        });
        offset += CELL_HEIGHT;
      });
      const footerHeight = 0;
      layouts.push({
        offset,
        length: footerHeight,
        index: layouts.length,
        sectionIndex,
      });
      offset += footerHeight;
    });
    layouts.push({ offset, length: 16, index: layouts.length });
    return layouts;
  }, [sections]);

  const initialScrollIndex = useMemo(() => {
    if (text.trim()) {
      return undefined;
    }
    let _initialScrollIndex:
      | { sectionIndex: number; itemIndex?: number }
      | undefined;
    sections.forEach((section, sectionIndex) => {
      section.data.forEach((item, itemIndex) => {
        if (item.id === networkId && _initialScrollIndex === undefined) {
          _initialScrollIndex = {
            sectionIndex,
            itemIndex: itemIndex - ((section?.title?.length ?? 0) > 0 ? 1 : 0),
          };
          if (
            _initialScrollIndex &&
            _initialScrollIndex.itemIndex !== undefined
          ) {
            // if (!platformEnv.isNative) {
            //   _initialScrollIndex.itemIndex += 1;
            // }
            const _itemIndex = _initialScrollIndex?.itemIndex ?? 0;
            if (_itemIndex === -1) {
              _initialScrollIndex.itemIndex = undefined;
            }
            if (
              _itemIndex === section.data.length &&
              sectionIndex !== sections.length - 1
            ) {
              _initialScrollIndex.sectionIndex += 1;
              _initialScrollIndex.itemIndex = undefined;
            }
          }
        }
      });
    });

    // Nothing is selected: open at the very top, so the first section title
    // is not scrolled out of view.
    if (_initialScrollIndex === undefined) {
      return {
        sectionIndex: 0,
        itemIndex: undefined,
        initialScrollIndexNumber: 0,
      };
    }

    const initialScrollIndexNumber =
      sections
        .slice(0, _initialScrollIndex?.sectionIndex ?? 0)
        .reduce((prev, section) => prev + section.data.length + 3, 0) +
      (_initialScrollIndex?.itemIndex ?? 0) +
      1;

    if (
      _initialScrollIndex?.sectionIndex !== undefined &&
      sections
        .slice(0, _initialScrollIndex.sectionIndex)
        .reduce((prev, section) => prev + section.data.length, 0) +
        (_initialScrollIndex?.itemIndex ?? 0) <=
        7
    ) {
      return {
        sectionIndex: 0,
        itemIndex: undefined,
        initialScrollIndexNumber: 0,
      };
    }

    return {
      sectionIndex: _initialScrollIndex?.sectionIndex ?? 0,
      itemIndex: _initialScrollIndex?.itemIndex ?? 0,
      initialScrollIndexNumber,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, networkId, text]);

  useEffect(() => {
    // For non-native platforms, initialScrollIndex causes display bugs
    // Handle it by manually scrolling to the target position
    if (!platformEnv.isNative) {
      if (!initialScrollIndex || layoutList.length === 0) return;

      let offset = 0;

      if (initialScrollIndex.sectionIndex === 0) {
        offset = CELL_HEIGHT * (initialScrollIndex.itemIndex ?? 0);
      } else {
        const index = layoutList.findIndex(
          (item) => item.sectionIndex === initialScrollIndex.sectionIndex,
        );

        if (index === -1) return;

        offset =
          layoutList[index].offset +
          CELL_HEIGHT * (initialScrollIndex.itemIndex ?? 0);
      }

      setTimeout(() => {
        // @ts-ignore
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
        listRef.current?.scrollTo?.({
          y: offset,
          animated: false,
        });
      }, 100);
    }
  }, [initialScrollIndex, layoutList]);

  const loading = useMemo(() => {
    return platformEnv.isNative ? isPending || isTyping : isPending;
  }, [isPending, isTyping]);

  const { scrollProps: androidScrollProps, onScrollBeginDrag } =
    useAndroidFlashListInitialScrollFix({
      listRef,
      initialIndex: initialScrollIndex?.initialScrollIndexNumber,
      enabled: !loading && !text.trim() && sections.length > 0,
      contentKey: sections,
    });

  const renderSections = useCallback(
    () =>
      sections.length ? (
        <ChainSelectorSectionListContent
          networks={networks}
          sections={sections}
          networkId={networkId}
          onPressItem={onPressItem}
          initialScrollIndex={initialScrollIndex?.initialScrollIndexNumber ?? 0}
          recentNetworksEnabled={recentNetworksEnabled}
          listRef={listRef as any}
          onScrollBeginDrag={onScrollBeginDrag}
          androidScrollProps={androidScrollProps}
          accountNetworkValues={accountNetworkValues}
          accountNetworkValueCurrency={accountNetworkValueCurrency}
          hideLowValueNetworkValue={hideLowValueNetworkValue}
          highlightSelected={highlightSelected}
          featuredNetwork={featuredNetwork}
        />
      ) : (
        <ListEmptyComponent />
      ),
    [
      initialScrollIndex,
      networkId,
      onPressItem,
      sections,
      recentNetworksEnabled,
      networks,
      accountNetworkValues,
      accountNetworkValueCurrency,
      hideLowValueNetworkValue,
      highlightSelected,
      featuredNetwork,
      onScrollBeginDrag,
      androidScrollProps,
    ],
  );

  const loadingElement = useMemo(
    () =>
      platformEnv.isNative ? (
        <YStack flex={1} justifyContent="center" alignItems="center">
          <Spinner size="large" />
        </YStack>
      ) : null,
    [],
  );

  return (
    <Stack flex={1}>
      <Stack px="$5" pb="$4">
        <SearchBar
          testID={ChainSelectorTestIDs.sectionListSearchBar}
          placeholder={intl.formatMessage({ id: ETranslations.global_search })}
          value={text}
          onChangeText={onChangeText}
        />
      </Stack>
      {recentNetworksEnabled ? (
        <RecentNetworks
          onPressItem={onPressItem}
          availableNetworks={networks}
          swrKeyScope={EAppSWRCacheScopes.pureChainSelector}
        />
      ) : null}
      {/* Re-render the entire list after each text update */}
      {loading ? loadingElement : renderSections()}
    </Stack>
  );
};
