import type { ReactElement } from 'react';
import { memo, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  ESwitchSize,
  Empty,
  Icon,
  Image,
  Input,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { TokenSelectorLpTokenSwitch } from '@onekeyhq/kit/src/components/TokenSelectorFilter';
import { MarketWatchListProviderMirrorV2 } from '@onekeyhq/kit/src/views/Market/MarketWatchListProviderMirrorV2';
import {
  EJotaiContextStoreNames,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  useSwapFavoriteWatchlist,
  useSwapTokenSelectorFavorites,
} from '../../hooks/useSwapTokenSelectorFavorites';
import { SwapTestIDs } from '../../testIDs';
import { SwapFavoriteSuggestions } from '../SwapFavoriteSuggestions';
import SwapPopularTokenGroup from '../SwapPopularTokenGroup';

import { SwapTokenSelectListSkeleton } from './SwapTokenSelectListSkeleton';
import {
  removeImeCompositionSpaces,
  resolveSwapTokenSelectorAssetNetworks,
  resolveSwapTokenSelectorNetworkGroups,
  updateSwapTokenSelectorNetworkSnapshot,
} from './SwapTokenSelectorDesktop.utils';
import { SwapTokenSelectorNativeList } from './SwapTokenSelectorNativeList';

import type {
  ISwapNetworkAsset,
  ISwapTokenSelectorNetworkSnapshot,
} from './SwapTokenSelectorDesktop.utils';
import type { ISwapTokenRowsProps } from './SwapTokenSelectorNativeList';
import type { ISwapFavoriteWatchlist } from '../../hooks/useSwapTokenSelectorFavorites';
import type { useSwapTokenSelectorSearch } from '../../hooks/useSwapTokenSelectorSearch';

// An iPad's search boxes are tall enough for a finger.
const SEARCH_BOX_PROPS = platformEnv.isNative
  ? ({
      size: 'large',
      containerProps: {
        bg: '$bgStrong',
        borderWidth: 0,
        borderRadius: '$3',
      },
    } as const)
  : ({
      size: 'medium',
      height: 38,
      pl: 34,
      containerProps: {
        height: 38,
        bg: '$bgStrong',
        borderWidth: 0,
        borderRadius: '$3',
      },
    } as const);
// With the keyboard up, the first tap on a network selects it.
const NETWORK_LIST_KEYBOARD_PROPS = platformEnv.isNative
  ? ({
      keyboardShouldPersistTaps: 'handled',
      keyboardDismissMode: 'on-drag',
    } as const)
  : undefined;

type ISwapTokenSelectorDesktopProps = ISwapTokenRowsProps & {
  sessionScopeKey: string;
  networksReady: boolean;
  allNetwork: ISwapNetwork;
  networks: ISwapNetwork[];
  sameChainNetwork?: ISwapNetwork;
  selectedNetwork?: ISwapNetwork;
  assetNetworks?: ISwapNetworkAsset[];
  tokenSearchValue: string;
  allNetworksLabel: string;
  sameChainLabel: string;
  onTokenSearchChange: (value: string) => void;
  onSelectNetwork: (network: ISwapNetwork) => void;
  popularTokens: ISwapToken[];
  showPopularTokens: boolean;
  enablePopularTokenKeyboard?: boolean;
  showLpTokenFilterSwitch: boolean;
  showLpTokensOnly: boolean;
  onLpTokenFilterChange: (value: boolean) => void;
  hideNetworkColumn?: boolean;
  networkListPlaceholder?: ReactElement;
  favorites?: ReturnType<typeof useSwapTokenSelectorSearch>['favorites'];
  favoriteNetworks?: ISwapNetwork[];
  favoriteNetworksReady?: boolean;
  walletTokens?: ISwapToken[];
  onSearchEmptyFavorites: (network: ISwapNetwork) => void;
};

const NetworkLogo = memo(function NetworkLogo({
  logoURI,
  isAllNetworks,
}: Pick<ISwapNetwork, 'logoURI' | 'isAllNetworks'>) {
  if (isAllNetworks) {
    return <Icon name="AllNetworksSolid" size="$6" color="$iconActive" />;
  }
  if (logoURI) {
    return <Image size="$6" borderRadius="$full" src={logoURI} />;
  }
  return <Icon name="GlobusOutline" size="$6" color="$iconSubdued" />;
});

// Sections of the network column that may list the same network.
type INetworkSection = 'sameChain' | 'assets' | 'all';

// One selectable row of the network column.
function ColumnRow({
  testID,
  logo,
  label,
  selected,
  disabled = false,
  indented,
  badgeText,
  fiatValue,
  currencySymbol,
  onPress,
}: {
  testID?: string;
  logo: ReactElement;
  label: string;
  selected: boolean;
  disabled?: boolean;
  indented?: boolean;
  badgeText?: string;
  fiatValue?: string;
  currencySymbol?: string;
  onPress: () => void;
}) {
  return (
    <XStack
      testID={testID}
      role="button"
      focusable
      userSelect="none"
      alignItems="center"
      height={44}
      px={9}
      // Indent child rows with margin, not padding, so the selected
      // border/background starts right of the group guide line.
      ml={indented ? 26 : 0}
      gap="$2"
      borderWidth={1}
      borderColor={selected ? '$border' : '$transparent'}
      borderRadius="$3"
      bg={selected ? '$bgSubdued' : undefined}
      opacity={disabled ? 0.5 : 1}
      hoverStyle={disabled ? undefined : { bg: '$bgHover' }}
      pressStyle={disabled ? undefined : { bg: '$bgActive' }}
      focusVisibleStyle={{
        outlineColor: '$focusRing',
        outlineStyle: 'solid',
        outlineWidth: 2,
        outlineOffset: 2,
      }}
      onPress={onPress}
    >
      {logo}
      <SizableText size="$bodyMdMedium" flex={1} minWidth={0} numberOfLines={1}>
        {label}
      </SizableText>
      {badgeText ? (
        <Badge badgeType="default" badgeSize="sm" borderRadius="$1.5">
          <Badge.Text>{badgeText}</Badge.Text>
        </Badge>
      ) : null}
      {fiatValue ? (
        <NumberSizeableTextWrapper
          hideValue
          size="$bodySm"
          color="$textSubdued"
          autoFormatter="price-marketCap"
          autoFormatterThreshold={1000}
          formatterOptions={{
            currency: currencySymbol,
            minLeadingZeros: 3,
          }}
          numberOfLines={1}
          ellipsizeMode="tail"
          // Native has no ch unit.
          maxWidth={platformEnv.isNative ? 64 : '8ch'}
          minWidth={0}
          flexShrink={1}
          textAlign="right"
        >
          {fiatValue}
        </NumberSizeableTextWrapper>
      ) : null}
    </XStack>
  );
}

function NetworkRow({
  network,
  ...rowProps
}: {
  network: ISwapNetwork;
  selected: boolean;
  disabled: boolean;
  indented?: boolean;
  badgeText?: string;
  fiatValue?: string;
  currencySymbol: string;
  onPress: () => void;
}) {
  return (
    <ColumnRow
      logo={
        <NetworkLogo
          logoURI={network.logoURI}
          isAllNetworks={network.isAllNetworks}
        />
      }
      label={network.name}
      {...rowProps}
    />
  );
}

function NetworkSearchEmpty({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <YStack
      flex={1}
      alignItems="center"
      justifyContent="center"
      px="$5"
      gap="$2"
    >
      <Icon name="SearchOutline" size="$6" color="$iconSubdued" />
      <SizableText size="$bodyMd" color="$textSubdued">
        {title}
      </SizableText>
      <SizableText size="$bodySm" color="$textDisabled">
        {description}
      </SizableText>
    </YStack>
  );
}

function NetworkSectionLabel({
  children,
  paddingTop,
  paddingBottom,
}: {
  children: string;
  paddingTop: number;
  paddingBottom: number;
}) {
  return (
    <SizableText
      size="$bodySmMedium"
      color="$textSubdued"
      pl={10}
      pt={paddingTop}
      pb={paddingBottom}
    >
      {children}
    </SizableText>
  );
}

function SwapTokenSelectorWithWatchlist(props: ISwapTokenSelectorDesktopProps) {
  const watchlist = useSwapFavoriteWatchlist();
  return <SwapTokenSelectorContent {...props} watchlist={watchlist} />;
}

export function SwapTokenSelectorDesktop(
  props: ISwapTokenSelectorDesktopProps,
) {
  if (
    props.favorites &&
    travelModeManager.getRuntimeEnvironmentSync().profile.kind !== 'travel-mode'
  ) {
    return (
      <MarketWatchListProviderMirrorV2
        storeName={EJotaiContextStoreNames.marketWatchListV2}
      >
        <SwapTokenSelectorWithWatchlist {...props} />
      </MarketWatchListProviderMirrorV2>
    );
  }
  return <SwapTokenSelectorContent {...props} />;
}

function SwapTokenSelectorContent({
  sessionScopeKey,
  networksReady,
  allNetwork: latestAllNetwork,
  networks,
  sameChainNetwork: latestSameChainNetwork,
  selectedNetwork,
  assetNetworks: latestAssetNetworks,
  disableNetworks: latestDisableNetworks,
  tokenSearchValue,
  rowSearchKeyword,
  allNetworksLabel,
  sameChainLabel,
  onTokenSearchChange,
  onSelectNetwork,
  onDisableNetworksClick,
  onSelectToken,
  popularTokens,
  showPopularTokens,
  enablePopularTokenKeyboard,
  showLpTokenFilterSwitch,
  showLpTokensOnly,
  onLpTokenFilterChange,
  tokens,
  nativeListRef,
  currencySymbol,
  tokenListEmptyComponent,
  hideNetworkColumn,
  networkListPlaceholder,
  favorites: favoriteState,
  favoriteNetworks,
  favoriteNetworksReady = networksReady,
  walletTokens,
  watchlist,
  onSearchEmptyFavorites,
  oppositeToken,
  otherNetworkStartIndex,
  warningIndex,
  searchSectionTitles,
}: ISwapTokenSelectorDesktopProps & { watchlist?: ISwapFavoriteWatchlist }) {
  const [networkSearchInputValue, onNetworkSearchChange] = useState('');
  const [settings] = useSettingsPersistAtom();
  const favorites = watchlist && !hideNetworkColumn ? favoriteState : undefined;
  const favoritesSelected = favorites?.selected === true;
  const favoriteView = useSwapTokenSelectorFavorites({
    watchlist,
    active: favoritesSelected,
    networks: favoriteNetworks ?? networks,
    networksReady: favoriteNetworksReady,
    walletTokens,
    currency: settings.currencyInfo.id,
    searchKeyword: favoritesSelected
      ? rowSearchKeyword
      : tokenSearchValue.trim(),
  });
  // Swap supplies the allowed destinations, including All when available.
  // Earn keeps All separate from its list of payment networks.
  const emptyFavoritesNetwork = favoriteNetworks
    ? favoriteNetworks[0]
    : latestAllNetwork;
  const searchNetworkOfEmptyFavorites =
    favoriteView.emptyReason && favorites?.searchEmpty
      ? emptyFavoritesNetwork
      : undefined;
  useEffect(() => {
    if (searchNetworkOfEmptyFavorites) {
      onSearchEmptyFavorites(searchNetworkOfEmptyFavorites);
    }
  }, [onSearchEmptyFavorites, searchNetworkOfEmptyFavorites]);
  const intl = useIntl();
  const { bottom } = useSafeAreaInsets();
  const [networkSnapshot, setNetworkSnapshot] =
    useState<ISwapTokenSelectorNetworkSnapshot>({ scopeKey: sessionScopeKey });
  const currentSnapshot = updateSwapTokenSelectorNetworkSnapshot({
    snapshot: networkSnapshot,
    scopeKey: sessionScopeKey,
    networksReady,
    allNetwork: latestAllNetwork,
    sameChainNetwork: latestSameChainNetwork,
    networks,
    assetNetworks: latestAssetNetworks,
  });
  if (currentSnapshot !== networkSnapshot) {
    setNetworkSnapshot(currentSnapshot);
  }
  const networkSearchValue = removeImeCompositionSpaces(
    networkSearchInputValue,
  );
  const networkMap = useMemo(
    () =>
      new Map(
        [
          latestAllNetwork,
          ...networks,
          ...(latestSameChainNetwork ? [latestSameChainNetwork] : []),
        ].map((network) => [network.networkId, network]),
      ),
    [latestAllNetwork, latestSameChainNetwork, networks],
  );
  const allNetwork = currentSnapshot.structure?.allNetwork ?? latestAllNetwork;
  const snapshotSameChainNetwork = currentSnapshot.structure?.sameChainNetwork;
  const sameChainNetwork = snapshotSameChainNetwork
    ? (networkMap.get(snapshotSameChainNetwork.networkId) ??
      snapshotSameChainNetwork)
    : undefined;
  const networkGroups = useMemo(
    () =>
      resolveSwapTokenSelectorNetworkGroups({
        groups: currentSnapshot.structure?.groups ?? [],
        networkMap,
        searchValue: networkSearchValue,
      }),
    [currentSnapshot.structure, networkMap, networkSearchValue],
  );
  const assetNetworks = useMemo(
    () =>
      resolveSwapTokenSelectorAssetNetworks({
        snapshot: currentSnapshot.assetNetworks,
        assetNetworks: latestAssetNetworks,
        networkMap,
      }),
    [currentSnapshot.assetNetworks, latestAssetNetworks, networkMap],
  );
  const disableNetworks = useMemo(() => {
    const snapshotNetworks = [
      ...networkGroups.flatMap(({ network, children }) => [
        network,
        ...children,
      ]),
      ...assetNetworks.map(({ network }) => network),
      ...(sameChainNetwork ? [sameChainNetwork] : []),
    ];
    return [
      ...latestDisableNetworks,
      ...snapshotNetworks
        .filter((network) => !networkMap.has(network.networkId))
        .map((network) => network.networkId),
    ];
  }, [
    assetNetworks,
    latestDisableNetworks,
    networkGroups,
    networkMap,
    sameChainNetwork,
  ]);
  const hasNetworkSearch = networkSearchValue.trim().length > 0;
  const normalizedNetworkSearch = networkSearchValue.trim().toLowerCase();
  // The rows pinned above the network sections stay while the search is
  // empty or matches one of their names.
  const matchesNetworkSearch = (names: string[]) =>
    !hasNetworkSearch ||
    names.some((name) => name.toLowerCase().includes(normalizedNetworkSearch));
  const allNetworkMatches = matchesNetworkSearch([
    allNetwork.name,
    allNetwork.symbol,
    allNetwork.networkId,
    allNetworksLabel,
  ]);
  const favoritesLabel = intl.formatMessage({
    id: ETranslations.global_favorites,
  });
  const favoritesMatches =
    favorites !== undefined && matchesNetworkSearch([favoritesLabel]);
  const showNetworkSearchEmpty = hasNetworkSearch && networkGroups.length === 0;
  const networkListEmpty =
    networkListPlaceholder ??
    (showNetworkSearchEmpty && !allNetworkMatches && !favoritesMatches ? (
      <NetworkSearchEmpty
        title={intl.formatMessage({
          id: ETranslations.empty_no_networks_found,
        })}
        description={intl.formatMessage({
          id: ETranslations.description_try_different_name,
        })}
      />
    ) : undefined);
  // Favorites is one more choice of the column's single selection.
  const selectedNetworkId = favoritesSelected
    ? undefined
    : selectedNetwork?.networkId;
  const selectedIsAllNetworks =
    !favoritesSelected && selectedNetwork?.isAllNetworks;
  // One network can be listed in up to three sections (same-chain shortcut,
  // networks with assets, A–Z). Only one row may show the selected state:
  // the row the user pressed, or, before any press, the first visible section
  // in the order above. While searching only the A–Z groups are rendered.
  const [pickedRow, setPickedRow] = useState<{
    section: INetworkSection;
    networkId: string;
  }>();
  const sameChainNetworkId = sameChainNetwork?.networkId;
  const selectedInAssets = assetNetworks.some(
    ({ network }) => network.networkId === selectedNetworkId,
  );
  const resolveSelectedSection = (): INetworkSection => {
    if (hasNetworkSearch) {
      return 'all';
    }
    const picked =
      pickedRow && pickedRow.networkId === selectedNetworkId
        ? pickedRow.section
        : undefined;
    if (
      picked === 'sameChain' &&
      sameChainNetworkId !== undefined &&
      selectedNetworkId === sameChainNetworkId
    ) {
      return 'sameChain';
    }
    if (picked === 'assets' && selectedInAssets) {
      return 'assets';
    }
    if (picked === 'all') {
      return 'all';
    }
    if (
      sameChainNetworkId !== undefined &&
      selectedNetworkId === sameChainNetworkId
    ) {
      return 'sameChain';
    }
    if (selectedInAssets) {
      return 'assets';
    }
    return 'all';
  };
  const selectedSection = resolveSelectedSection();
  let tokenListTitle = intl.formatMessage(
    { id: ETranslations.title_tokens_on_network },
    { network: selectedNetwork?.name ?? '' },
  );
  if (favoritesSelected && favorites) {
    tokenListTitle = favoritesLabel;
  } else if (selectedNetwork?.isAllNetworks) {
    tokenListTitle = allNetworksLabel;
  }
  let otherNetworkFavoritesText: string | undefined;
  if (favoriteView.otherNetworks !== 'none') {
    otherNetworkFavoritesText = intl.formatMessage({
      id:
        favoriteView.otherNetworks === 'all'
          ? ETranslations.swap_favorites_unavailable__desc
          : ETranslations.swap_favorites_supported_networks_only__desc,
    });
  }
  const favoritesFooter =
    otherNetworkFavoritesText &&
    !favoriteView.emptyReason &&
    !rowSearchKeyword ? (
      <SizableText size="$bodySm" color="$textSubdued" px="$3" py="$3">
        {otherNetworkFavoritesText}
      </SizableText>
    ) : undefined;
  let listEmpty = tokenListEmptyComponent;
  if (favoritesSelected) {
    if (favoriteView.loading) {
      listEmpty = <SwapTokenSelectListSkeleton />;
    } else if (favoriteView.emptyReason === 'noneAvailable') {
      listEmpty = (
        <Empty
          illustration="QuestionMark"
          title={intl.formatMessage({
            id: ETranslations.swap_favorites_unavailable__title,
          })}
          description={otherNetworkFavoritesText}
          buttonProps={
            emptyFavoritesNetwork
              ? {
                  testID: SwapTestIDs.tokenSelectorSeeAll,
                  onPress: () => onSearchEmptyFavorites(emptyFavoritesNetwork),
                  children: intl.formatMessage({
                    id: ETranslations.explore_see_all,
                  }),
                }
              : undefined
          }
        />
      );
    } else if (favoriteView.emptyReason === 'noneSaved') {
      listEmpty = (
        <Empty
          illustration="QuestionMark"
          title={intl.formatMessage({
            id: ETranslations.market_favorites_empty,
          })}
          description={intl.formatMessage({
            id: ETranslations.market_favorites_empty_desc,
          })}
          button={
            favoriteView.suggestions.length ? (
              <SwapFavoriteSuggestions
                tokens={favoriteView.suggestions}
                onAdd={favoriteView.addSuggestions}
              />
            ) : null
          }
        />
      );
    } else {
      listEmpty = (
        <Empty
          illustration="TwoBlocks"
          title={intl.formatMessage({ id: ETranslations.global_no_results })}
          description={intl.formatMessage({
            id: ETranslations.token_no_search_results_desc,
          })}
        />
      );
    }
  }
  const isRowSelected = (section: INetworkSection, networkId: string) =>
    selectedNetworkId === networkId && selectedSection === section;

  return (
    <XStack testID="swap-token-selector-desktop" flex={1} minHeight={0}>
      {!hideNetworkColumn ? (
        <YStack
          width={264}
          minHeight={0}
          borderRightWidth={1}
          borderColor="$borderSubdued"
        >
          <YStack p="$3" pb="$2">
            <Input
              testID="swap-token-selector-network-search"
              {...SEARCH_BOX_PROPS}
              leftIconName="SearchOutline"
              allowClear
              value={networkSearchInputValue}
              placeholder={intl.formatMessage({
                id: ETranslations.placeholder_search_networks,
              })}
              onChangeText={onNetworkSearchChange}
            />
          </YStack>
          {networkListEmpty ?? (
            <ScrollView
              flex={1}
              {...NETWORK_LIST_KEYBOARD_PROPS}
              contentContainerStyle={{
                paddingHorizontal: 12,
                paddingBottom: 4 + bottom,
              }}
            >
              {allNetworkMatches ? (
                <NetworkRow
                  network={allNetwork}
                  selected={selectedIsAllNetworks === true}
                  disabled={disableNetworks.includes(allNetwork.networkId)}
                  currencySymbol={currencySymbol}
                  onPress={() => {
                    if (disableNetworks.includes(allNetwork.networkId)) {
                      onDisableNetworksClick();
                    } else {
                      onSelectNetwork(allNetwork);
                    }
                  }}
                />
              ) : null}
              {favorites && favoritesMatches ? (
                <ColumnRow
                  testID="swap-token-selector-favorites"
                  logo={<Icon name="StarSolid" size="$6" color="$iconActive" />}
                  label={favoritesLabel}
                  selected={favoritesSelected}
                  onPress={() => {
                    favorites.onSelect();
                    nativeListRef.current?.scrollToOffset({
                      offset: 0,
                      animated: false,
                    });
                  }}
                />
              ) : null}
              {!hasNetworkSearch && sameChainNetwork ? (
                <>
                  <NetworkSectionLabel paddingTop={6} paddingBottom={6}>
                    {intl.formatMessage({
                      id: ETranslations.label_same_network,
                    })}
                  </NetworkSectionLabel>
                  <NetworkRow
                    network={sameChainNetwork}
                    selected={isRowSelected(
                      'sameChain',
                      sameChainNetwork.networkId,
                    )}
                    disabled={disableNetworks.includes(
                      sameChainNetwork.networkId,
                    )}
                    badgeText={sameChainLabel}
                    currencySymbol={currencySymbol}
                    onPress={() => {
                      if (
                        disableNetworks.includes(sameChainNetwork.networkId)
                      ) {
                        onDisableNetworksClick();
                      } else {
                        setPickedRow({
                          section: 'sameChain',
                          networkId: sameChainNetwork.networkId,
                        });
                        onSelectNetwork(sameChainNetwork);
                      }
                    }}
                  />
                </>
              ) : null}
              {!hasNetworkSearch && assetNetworks.length > 0 ? (
                <>
                  <NetworkSectionLabel paddingTop={22} paddingBottom={6}>
                    {intl.formatMessage({
                      id: ETranslations.network_found_assets_on_networks,
                    })}
                  </NetworkSectionLabel>
                  {assetNetworks.map(({ network, fiatValue }) => (
                    <NetworkRow
                      key={`asset-${network.networkId}`}
                      network={network}
                      selected={isRowSelected('assets', network.networkId)}
                      disabled={disableNetworks.includes(network.networkId)}
                      fiatValue={fiatValue}
                      currencySymbol={currencySymbol}
                      onPress={() => {
                        if (disableNetworks.includes(network.networkId)) {
                          onDisableNetworksClick();
                        } else {
                          setPickedRow({
                            section: 'assets',
                            networkId: network.networkId,
                          });
                          onSelectNetwork(network);
                        }
                      }}
                    />
                  ))}
                </>
              ) : null}
              {!hasNetworkSearch ? (
                <NetworkSectionLabel paddingTop={4} paddingBottom={8}>
                  {`${allNetworksLabel} · A–Z`}
                </NetworkSectionLabel>
              ) : null}
              {networkGroups.map(({ network, children }) => (
                <YStack key={network.networkId}>
                  <NetworkRow
                    network={network}
                    selected={isRowSelected('all', network.networkId)}
                    disabled={disableNetworks.includes(network.networkId)}
                    currencySymbol={currencySymbol}
                    onPress={() => {
                      if (disableNetworks.includes(network.networkId)) {
                        onDisableNetworksClick();
                      } else {
                        setPickedRow({
                          section: 'all',
                          networkId: network.networkId,
                        });
                        onSelectNetwork(network);
                      }
                    }}
                  />
                  {children.length > 0 ? (
                    <YStack>
                      {/* One continuous guide line for the whole child group,
                        centered under the parent network logo. */}
                      <Stack
                        position="absolute"
                        left={20}
                        top="$0"
                        bottom="$0"
                        width={1.5}
                        bg="$borderSubdued"
                      />
                      {children.map((child) => (
                        <NetworkRow
                          key={child.networkId}
                          network={child}
                          selected={isRowSelected('all', child.networkId)}
                          disabled={disableNetworks.includes(child.networkId)}
                          indented
                          currencySymbol={currencySymbol}
                          onPress={() => {
                            if (disableNetworks.includes(child.networkId)) {
                              onDisableNetworksClick();
                            } else {
                              setPickedRow({
                                section: 'all',
                                networkId: child.networkId,
                              });
                              onSelectNetwork(child);
                            }
                          }}
                        />
                      ))}
                    </YStack>
                  ) : null}
                </YStack>
              ))}
            </ScrollView>
          )}
        </YStack>
      ) : null}
      <YStack flex={1} minWidth={0} minHeight={0}>
        <YStack px="$4" pt="$3" pb="$2">
          <Input
            testID="swap-token-selector-token-search"
            {...SEARCH_BOX_PROPS}
            leftIconName="SearchOutline"
            allowPaste={tokenSearchValue.length === 0}
            allowClear
            value={tokenSearchValue}
            placeholder={intl.formatMessage({
              id: ETranslations.token_selector_search_placeholder,
            })}
            onChangeText={onTokenSearchChange}
          />
        </YStack>
        {showPopularTokens && !favoritesSelected ? (
          <YStack px="$5" pt="$1">
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.swap_token_selector_popular_token,
              })}
            </SizableText>
            <SwapPopularTokenGroup
              tokens={popularTokens}
              onSelectToken={onSelectToken}
              variant="desktop"
              enableKeyboard={enablePopularTokenKeyboard}
            />
          </YStack>
        ) : null}
        {!tokenSearchValue.trim() ? (
          <XStack
            height={38}
            alignItems="center"
            justifyContent="space-between"
            pl="$5"
            pr="$4"
          >
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {tokenListTitle}
            </SizableText>
            {showLpTokenFilterSwitch && !favoritesSelected ? (
              <TokenSelectorLpTokenSwitch
                value={showLpTokensOnly}
                onChange={onLpTokenFilterChange}
                size={ESwitchSize.small}
              />
            ) : null}
          </XStack>
        ) : null}
        <YStack flex={1} minHeight={0}>
          <SwapTokenSelectorNativeList
            desktop
            listFooter={
              favoritesFooter || bottom ? (
                <Stack pb={bottom}>{favoritesFooter}</Stack>
              ) : undefined
            }
            nativeListRef={nativeListRef}
            tokens={tokens}
            onSelectToken={onSelectToken}
            disableNetworks={disableNetworks}
            onDisableNetworksClick={onDisableNetworksClick}
            currencySymbol={currencySymbol}
            oppositeToken={oppositeToken}
            rowSearchKeyword={rowSearchKeyword}
            otherNetworkStartIndex={
              favoritesSelected ? -1 : otherNetworkStartIndex
            }
            warningIndex={favoritesSelected ? -1 : warningIndex}
            searchSectionTitles={
              favoritesSelected ? undefined : searchSectionTitles
            }
            favoriteView={favorites ? favoriteView : undefined}
            showFavoritesView={favoritesSelected}
            tokenListEmptyComponent={listEmpty}
          />
        </YStack>
      </YStack>
    </XStack>
  );
}
