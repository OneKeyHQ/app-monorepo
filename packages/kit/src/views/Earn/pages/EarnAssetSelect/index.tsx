import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { useNavigation } from '@react-navigation/native';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  ActionList,
  Button,
  Icon,
  Input,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
  useClipboard,
  useMedia,
} from '@onekeyhq/components';
import type { ColorTokens, IScrollViewRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import NetworkToggleGroup from '@onekeyhq/kit/src/components/NetworkToggleGroup';
import type { INetworkToggleGroupItem } from '@onekeyhq/kit/src/components/NetworkToggleGroup';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import useConfigurableChainSelector from '@onekeyhq/kit/src/views/ChainSelector/hooks/useChainSelector';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { IEarnAssetContractMatch } from '@onekeyhq/shared/types/earn/earnAssetSelect';
import { swapNetworksCommonCountMD } from '@onekeyhq/shared/types/swap/SwapProvider.constants';

import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';

import { getEarnAssetClassLabel } from './earnAssetClassLabel';
import { EarnAssetKindLogos, EarnAssetLogos } from './EarnAssetLogos';
import {
  buildAssetSelectGroups,
  buildAssetSelectView,
  getAssetSearchRecovery,
  getAssetSelectOpening,
  isAddressKeyword,
  isSameAssetPick,
  listAssetSelectHeldNetworks,
  listAssetSelectNetworks,
  matchesAssetPickContract,
  orderAssetSelectPhoneNetworks,
  scopeAssetSelectContract,
  scopeAssetSelectTokens,
  splitClassMembers,
} from './earnAssetSelect.utils';
import { EarnAssetSelectNetworkColumn } from './EarnAssetSelectNetworkColumn';
import { EARN_ASSET_SELECT_SIZE } from './earnAssetSelectSize';

import type {
  IEarnAssetPick,
  IEarnAssetSelectClassRow,
  IEarnAssetSelectPurpose,
  IEarnAssetSelectToken,
} from './earnAssetSelect.utils';
import type { IEarnAssetSelectColumnNetwork } from './EarnAssetSelectNetworkColumn';

// The rows sit where Swap's selector puts its own: inset from the column's
// edges, their content 20px in at either width
const ROW_INSET_WIDE = { mx: '$4', px: '$1' } as const;

const formatRate = (rate: number) => `${rate.toFixed(2)}%`;
// From the figures' right edge to the row's: the check, the menu, their gaps
const FIGURE_END_INSET = 20 + 24 + 12 * 2;
// The picked row, which the list opens on
const SELECTED_ROW_TEST_ID = 'earn-asset-select-picked';
// A token row's second line, which the figure's second line matches
const SECOND_LINE_HEIGHT = 20;

const ALL_NETWORKS_ID = getNetworkIdsMap().onekeyall;
// What the row's right side says: Earn's best rate, a loan's lowest, or what
// the wallet holds of a collateral. Under it, what the wallet holds in the
// currency; its line is kept where it holds none, so every figure sits on
// its symbol's line
function RowFigure({
  purpose,
  rate,
  balance,
  fiatValue,
  isKind,
}: {
  purpose: IEarnAssetSelectPurpose;
  rate?: number;
  balance?: string;
  fiatValue?: number;
  isKind?: boolean;
}) {
  const none = (text: string) => (
    <SizableText size="$bodyLgMedium" color="$textDisabled" numberOfLines={1}>
      {text}
    </SizableText>
  );
  let figure: ReactNode;
  if (purpose === 'loanSupply' && isKind) {
    // A kind's amounts don't add up across its tokens; their value does
    figure = fiatValue ? (
      <Currency
        hideValue
        size="$bodyLgMedium"
        formatter="value"
        sourceCurrency={USD_CURRENCY_ID}
        numberOfLines={1}
      >
        {String(fiatValue)}
      </Currency>
    ) : (
      none('0')
    );
  } else if (purpose === 'loanSupply') {
    figure = balance ? (
      <NumberSizeableTextWrapper
        hideValue
        size="$bodyLgMedium"
        formatter="balance"
        numberOfLines={1}
      >
        {balance}
      </NumberSizeableTextWrapper>
    ) : (
      none('0')
    );
  } else if (rate !== undefined) {
    figure = (
      <SizableText size="$bodyLgMedium" numberOfLines={1}>
        {formatRate(rate)}
      </SizableText>
    );
  } else {
    figure = none('--');
  }
  const showsHeld = Boolean(fiatValue) && !(purpose === 'loanSupply' && isKind);
  return (
    <YStack ai="flex-end" flexShrink={0}>
      {figure}
      {showsHeld ? (
        <Currency
          hideValue
          size="$bodyMd"
          color="$textSubdued"
          formatter="value"
          sourceCurrency={USD_CURRENCY_ID}
          numberOfLines={1}
        >
          {String(fiatValue)}
        </Currency>
      ) : (
        <Stack h={SECOND_LINE_HEIGHT} />
      )}
    </YStack>
  );
}

// The pick's check, its place kept on every row so the figures line up
function RowCheck({ isSelected }: { isSelected: boolean }) {
  return isSelected ? (
    <Icon
      name="CheckLargeOutline"
      size="$5"
      color="$iconActive"
      flexShrink={0}
    />
  ) : (
    <Stack w="$5" h="$5" flexShrink={0} />
  );
}

// The one network a token is offered on, where it is on one alone
const getOnlyNetwork = (token: IEarnAssetSelectToken) =>
  token.networks.length === 1 ? token.networks[0] : undefined;

// Where the token is offered when that is more than one network: their logos
// after its name
function NetworkLogos({ token }: { token: IEarnAssetSelectToken }) {
  if (token.networks.length < 2) {
    return null;
  }
  const shown = token.networks.slice(0, 3);
  return (
    <XStack ai="center" gap="$1" flexShrink={0}>
      {shown.map((network) => (
        <Token key={network.id} size="xxs" tokenImageUri={network.logoURI} />
      ))}
      {token.networks.length > shown.length ? (
        <SizableText size="$bodySm" color="$textSubdued">
          {`+${token.networks.length - shown.length}`}
        </SizableText>
      ) : null}
    </XStack>
  );
}

// A row's menu place (its button's width), where the row has none
function MenuPlace({ isDesktopWide }: { isDesktopWide: boolean }) {
  return isDesktopWide ? (
    <Stack w={38} h={38} ml={-8} mr={-4} flexShrink={0} />
  ) : (
    <Stack w="$6" flexShrink={0} />
  );
}

// Where the token has one contract to name: a network's own coin has none,
// a token across several networks has one on each
function TokenMenu({
  token,
  isDesktopWide,
}: {
  token: IEarnAssetSelectToken;
  isDesktopWide: boolean;
}) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const contract =
    token.addresses.length === 1 && token.networks.length === 1
      ? token.addresses[0]
      : undefined;
  if (!contract) {
    return <MenuPlace isDesktopWide={isDesktopWide} />;
  }
  return (
    <Stack
      alignSelf="center"
      {...(isDesktopWide
        ? {
            w: 38,
            h: 38,
            ml: -8,
            mr: -4,
            flexShrink: 0,
            ai: 'center',
            jc: 'center',
          }
        : undefined)}
    >
      <ActionList
        title={token.symbol}
        renderTrigger={
          <ListItem.IconButton
            testID={`earn-asset-select-menu-${token.symbol}`}
            icon="DotVerSolid"
            variant="tertiary"
            {...(isDesktopWide ? { m: 0 } : undefined)}
          />
        }
        items={[
          {
            icon: 'Copy3Outline',
            label: intl.formatMessage({
              id: ETranslations.global_copy_token_contract,
            }),
            onPress: () => copyText(contract.address),
          },
          {
            icon: 'OpenOutline',
            label: intl.formatMessage({
              id: ETranslations.swap_token_selector_contract_info,
            }),
            onPress: async () => {
              const url =
                await backgroundApiProxy.serviceExplorer.buildExplorerUrl({
                  networkId: contract.networkId,
                  type: 'token',
                  param: contract.address,
                });
              openUrlExternal(url);
            },
          },
        ]}
      />
    </Stack>
  );
}

function TokenRow({
  token,
  purpose,
  networkId,
  isSelected,
  isWide,
  matchedAddress,
  onPick,
}: {
  token: IEarnAssetSelectToken;
  purpose: IEarnAssetSelectPurpose;
  // The network chosen; unset, every network
  networkId?: string;
  isSelected: boolean;
  isWide: boolean;
  matchedAddress?: string;
  onPick: (pick: IEarnAssetPick) => void;
}) {
  const press = useCallback(
    () =>
      onPick({
        kind: 'token',
        symbol: token.symbol,
        networkId,
        ...(matchedAddress ? { contractAddress: matchedAddress } : {}),
      }),
    [networkId, matchedAddress, onPick, token.symbol],
  );
  // On one network the logo carries its badge, as does a token offered on
  // one network alone; one on several has their logos after its name
  const network = networkId
    ? token.networks.find((item) => item.id === networkId)
    : getOnlyNetwork(token);
  return (
    <ListItem
      testID={
        isSelected
          ? SELECTED_ROW_TEST_ID
          : `earn-asset-select-token-${token.symbol}`
      }
      role="option"
      aria-selected={isSelected}
      userSelect="none"
      onPress={press}
      {...(isWide ? ROW_INSET_WIDE : undefined)}
      {...(isSelected ? { bg: '$bgHover' } : undefined)}
      {...buildKeyboardPressProps(press)}
    >
      <Token tokenImageUri={token.logoURI} networkImageUri={network?.logoURI} />
      <ListItem.Text
        flex={1}
        primary={token.symbol}
        primaryTextProps={{ numberOfLines: 1 }}
        secondary={
          <XStack ai="center" gap="$1.5" minWidth={0}>
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              numberOfLines={1}
              flexShrink={1}
            >
              {token.name}
            </SizableText>
            {matchedAddress ? (
              <SizableText size="$bodyMd" color="$textDisabled" flexShrink={0}>
                {accountUtils.shortenAddress({
                  address: matchedAddress,
                  leadingLength: 6,
                  trailingLength: 4,
                })}
              </SizableText>
            ) : null}
            {/* Across every network; with one chosen, or a token on one
                alone, the logo's badge says where */}
            {!matchedAddress && !networkId ? (
              <NetworkLogos token={token} />
            ) : null}
          </XStack>
        }
      />
      <RowFigure
        purpose={purpose}
        rate={token.rate}
        balance={token.balance}
        fiatValue={token.fiatValue}
      />
      <RowCheck isSelected={isSelected} />
      <TokenMenu
        token={token}
        isDesktopWide={Boolean(platformEnv.isDesktop && isWide)}
      />
    </ListItem>
  );
}

// A kind's tab's first row: the whole kind, its logos in one token logo's
// place; a pick compares every token of it
function ClassRow({
  row,
  purpose,
  networkId,
  isSelected,
  isWide,
  isSearching,
  onPick,
}: {
  row: IEarnAssetSelectClassRow;
  purpose: IEarnAssetSelectPurpose;
  networkId?: string;
  isSelected: boolean;
  isWide: boolean;
  isSearching: boolean;
  onPick: (pick: IEarnAssetPick) => void;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const press = useCallback(
    () => onPick({ kind: 'class', assetClass: row.assetClass, networkId }),
    [networkId, onPick, row.assetClass],
  );
  // A phone's line has room for one name and the count; with three, the
  // count was cut off ("U and 2...")
  const { shown, rest } = splitClassMembers(row.tokens, isWide ? 3 : 1);
  return (
    <ListItem
      testID={
        isSelected
          ? SELECTED_ROW_TEST_ID
          : `earn-asset-select-class-${row.assetClass}`
      }
      role="option"
      aria-selected={isSelected}
      userSelect="none"
      onPress={press}
      {...(isWide ? ROW_INSET_WIDE : undefined)}
      {...(isSelected ? { bg: '$bgHover' } : undefined)}
      {...buildKeyboardPressProps(press)}
    >
      <EarnAssetKindLogos logos={row.tokens.map((token) => token.logoURI)} />
      <ListItem.Text
        flex={1}
        primary={earnCopy.assetSelectAllOfKind(
          getEarnAssetClassLabel(intl, row.assetClass),
        )}
        primaryTextProps={{ numberOfLines: 1 }}
        secondary={
          platformEnv.isDesktop &&
          isWide &&
          isSearching &&
          purpose === 'loanSupply'
            ? undefined
            : earnCopy.classMembers(shown, rest)
        }
        secondaryTextProps={{ numberOfLines: 1 }}
      />
      <RowFigure
        purpose={purpose}
        rate={row.rate}
        fiatValue={row.fiatValue}
        isKind
      />
      <RowCheck isSelected={isSelected} />
      <MenuPlace isDesktopWide={Boolean(platformEnv.isDesktop && isWide)} />
    </ListItem>
  );
}

// A whole kind of token, picked in one press where Swap's selector keeps
// its popular tokens: a chip of the kind's first logos and its name. It
// takes the place of the tabs and of the row that headed each tab (11-11)
function ClassChip({
  row,
  isSelected,
  onPress,
}: {
  row: IEarnAssetSelectClassRow;
  isSelected: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  // The logos' rings take the chip's color as it changes
  const [isHovered, setIsHovered] = useState(false);
  let surface: ColorTokens = '$bg';
  if (isSelected) {
    surface = '$bgActive';
  } else if (isHovered) {
    surface = '$bgHover';
  }
  return (
    <XStack
      testID={`earn-asset-select-chip-${row.assetClass}`}
      role="button"
      aria-pressed={isSelected}
      userSelect="none"
      cursor="pointer"
      ai="center"
      gap="$1.5"
      h={36}
      pl="$1.5"
      pr="$3"
      bg={surface}
      borderRadius="$full"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor={isSelected ? '$borderActive' : '$borderSubdued'}
      pressStyle={{ bg: '$bgActive' }}
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
      onPress={onPress}
      {...buildKeyboardPressProps(onPress, 2)}
    >
      <EarnAssetLogos
        logos={row.tokens.map((token) => token.logoURI)}
        size="xxs"
        ringColor={surface}
      />
      <SizableText size="$bodyMdMedium" numberOfLines={1}>
        {getEarnAssetClassLabel(intl, row.assetClass)}
      </SizableText>
    </XStack>
  );
}

function SearchEmpty({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <YStack
      testID="earn-asset-select-empty"
      flex={1}
      ai="center"
      jc="center"
      px="$5"
      py="$16"
      gap="$2"
    >
      <Icon name="SearchOutline" size="$6" color="$iconSubdued" />
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
        {title}
      </SizableText>
      {description ? (
        <SizableText size="$bodySm" color="$textDisabled" textAlign="center">
          {description}
        </SizableText>
      ) : null}
    </YStack>
  );
}

const subscribeNoOwner = () => () => undefined;
const isNoOwnerCurrent = () => true;

function EarnRouterAssetSelectPage() {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const screenNavigation = useNavigation();
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.EarnRouterAssetSelect
  >();
  const {
    purpose,
    title,
    tokens,
    selected,
    networks,
    modalHeight,
    externalOwner,
    resolveContract,
    getContractBalance,
    incompleteCatalogNetworks,
    onSelect,
  } = route.params;
  const isCapturedOwnerCurrent = useSyncExternalStore(
    externalOwner?.subscribe ?? subscribeNoOwner,
    externalOwner?.isCurrent ?? isNoOwnerCurrent,
    externalOwner?.isCurrent ?? isNoOwnerCurrent,
  );
  const ownerSelectionPending = useRef(false);
  const ownerSelectionRevision = useRef(0);
  const ownerPickerMounted = useRef(false);
  useEffect(() => {
    ownerPickerMounted.current = true;
    const unsubscribe = screenNavigation.addListener('blur', () => {
      ownerSelectionRevision.current += 1;
      ownerSelectionPending.current = false;
    });
    return () => {
      ownerPickerMounted.current = false;
      ownerSelectionRevision.current += 1;
      unsubscribe();
    };
  }, [screenNavigation]);
  const { gtMd } = useMedia();
  const isWide = Boolean((platformEnv.isDesktop || platformEnv.isWeb) && gtMd);
  const { getClipboard } = useClipboard();
  const openChainSelector = useConfigurableChainSelector();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();

  // The column's networks: those given, else every network the tokens are
  // on, the ones the wallet holds most on first
  const networkList = useMemo(
    () => (networks?.length ? networks : listAssetSelectNetworks(tokens)),
    [networks, tokens],
  );
  // Opened on the pick's network
  const [opening] = useState(() =>
    getAssetSelectOpening({ selected, networks: networkList }),
  );
  const [networkId, setNetworkId] = useState(opening.networkId);
  const [keyword, setKeyword] = useState('');
  const addressQuery =
    resolveContract && isAddressKeyword(keyword) ? keyword.trim() : undefined;
  const [attempt, setAttempt] = useState(0);
  const resolutionKey = JSON.stringify([addressQuery, networkId, attempt]);
  const [resolution, setResolution] = useState<{
    key: string;
    matches: IEarnAssetContractMatch[];
    incomplete: boolean;
  }>();
  useEffect(() => {
    if (!addressQuery || !resolveContract) return undefined;
    const controller = new AbortController();
    void resolveContract(addressQuery, networkId, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted)
          setResolution({ key: resolutionKey, ...result });
      },
      () => {
        if (!controller.signal.aborted)
          setResolution({ key: resolutionKey, matches: [], incomplete: true });
      },
    );
    return () => controller.abort();
  }, [addressQuery, networkId, resolutionKey, resolveContract]);
  const currentResolution =
    addressQuery && resolution?.key === resolutionKey ? resolution : undefined;
  const searchTokens = useMemo(() => {
    if (!currentResolution?.matches.length) return tokens;
    return tokens.map((token) => {
      const addresses = [...token.addresses];
      currentResolution.matches.forEach((match) => {
        if (match.symbol !== token.symbol.toLowerCase()) return;
        const found = addresses.findIndex((item) =>
          matchesAssetPickContract(
            {
              kind: 'token',
              symbol: match.symbol,
              networkId: match.networkId,
              contractAddress: match.address,
            },
            item.networkId,
            item.address,
          ),
        );
        if (found >= 0) {
          const existing = addresses[found];
          addresses[found] = {
            ...existing,
            rate: Math.max(existing.rate ?? 0, match.rate),
          };
        } else {
          addresses.push({
            networkId: match.networkId,
            address: match.address,
            rate: match.rate,
          });
        }
      });
      return { ...token, addresses };
    });
  }, [currentResolution, tokens]);
  // The phone's row of networks shows one picked from the full list up front
  const [phoneLeadId, setPhoneLeadId] = useState(opening.networkId);

  // One list of tokens on the network chosen; the kinds are chips over it
  const view = useMemo(
    () =>
      buildAssetSelectView({
        tokens: searchTokens,
        purpose,
        networkId,
        category: 'all',
        keyword,
        getClassLabel: (type) => getEarnAssetClassLabel(intl, type),
      }),
    [intl, keyword, networkId, purpose, searchTokens],
  );
  const network = networkList.find((item) => item.id === networkId);
  const isSearching = keyword.trim().length > 0;
  // The kinds that can be compared on the network chosen (two tokens or
  // more); a search finds them as rows among its matches instead
  const classChips = useMemo(
    () =>
      isSearching
        ? []
        : buildAssetSelectGroups({
            tokens: scopeAssetSelectTokens(tokens, networkId),
            purpose,
          }).flatMap((group) => (group.classRow ? [group.classRow] : [])),
    [isSearching, networkId, purpose, tokens],
  );

  const handlePick = useCallback(
    (pick: IEarnAssetPick) => {
      const match =
        pick.kind === 'token' && pick.contractAddress
          ? currentResolution?.matches.find(
              (item) =>
                item.symbol === pick.symbol.toLowerCase() &&
                matchesAssetPickContract(pick, item.networkId, item.address),
            )
          : undefined;
      const selectedPick =
        match && pick.kind === 'token'
          ? { ...pick, protocolOfferKeys: match.protocolOfferKeys }
          : pick;
      if (externalOwner) {
        if (ownerSelectionPending.current || !screenNavigation.isFocused())
          return;
        ownerSelectionPending.current = true;
        ownerSelectionRevision.current += 1;
        const revision = ownerSelectionRevision.current;
        void (async () => {
          try {
            if (
              !externalOwner.isCurrent() ||
              !(await externalOwner.verifyCurrent()) ||
              !externalOwner.isCurrent() ||
              !ownerPickerMounted.current ||
              revision !== ownerSelectionRevision.current ||
              !screenNavigation.isFocused()
            )
              return;
            navigation.popStack();
            onSelect(selectedPick);
          } finally {
            if (revision === ownerSelectionRevision.current)
              ownerSelectionPending.current = false;
          }
        })();
        return;
      }
      navigation.popStack();
      onSelect(selectedPick);
    },
    [currentResolution, externalOwner, navigation, onSelect, screenNavigation],
  );
  const isPicked = (pick: IEarnAssetPick) =>
    Boolean(selected && isSameAssetPick(selected, pick));
  const handlePaste = useCallback(async () => {
    const text = await getClipboard();
    if (text) {
      setKeyword(text.trim());
    }
  }, [getClipboard]);
  // Every network's name, the app's own words in every language: the
  // column's row, the phone's, the list's title and the pill say it alike
  const allNetworksLabel = intl.formatMessage({
    id: ETranslations.global_all_networks,
  });
  // The column's networks, each once: where the wallet holds any of the
  // tokens first, the most first, with what it holds there
  const columnNetworks = useMemo<IEarnAssetSelectColumnNetwork[]>(() => {
    const heldById = new Map(
      listAssetSelectHeldNetworks({ tokens, networks: networkList }).map(
        (item) => [item.network.id, item.fiatValue],
      ),
    );
    return networkList
      .map((item) => ({ ...item, held: heldById.get(item.id) ?? 0 }))
      .toSorted((a, b) => b.held - a.held)
      .map(({ held, ...item }) => ({
        ...item,
        fiatValue: held
          ? convertFiat({
              value: held,
              sourceCurrency: USD_CURRENCY_ID,
              targetCurrency: currencyInfo.id,
              currencyMap,
            })
          : undefined,
      }));
  }, [currencyInfo.id, currencyMap, networkList, tokens]);

  // The phone's row: All Networks, then the networks, More at its end
  const phoneNetworks = useMemo<INetworkToggleGroupItem[]>(
    () => [
      {
        networkId: ALL_NETWORKS_ID,
        name: allNetworksLabel,
        isAllNetworks: true,
      },
      ...orderAssetSelectPhoneNetworks(networkList, phoneLeadId).map(
        (item) => ({
          networkId: item.id,
          name: item.name,
          logoURI: item.logoURI,
        }),
      ),
    ],
    [allNetworksLabel, networkList, phoneLeadId],
  );
  const handleMoreNetworks = useCallback(() => {
    openChainSelector({
      defaultNetworkId: networkId,
      networkIds: networkList.map((item) => item.id),
      grouped: false,
      onSelect: (picked) => {
        if (picked) {
          setPhoneLeadId(picked.id);
          setNetworkId(picked.id);
        }
      },
    });
  }, [networkId, networkList, openChainSelector]);

  const scrollRef = useRef<IScrollViewRef>(null);
  // The list opens on the pick, in the middle of the rows when it is far down.
  // The modal lays the rows out a frame after it mounts and takes its size
  // later still, so the pick is centred again every frame of the opening's
  // first second, until the list is scrolled by hand. Only the list scrolls:
  // scrollIntoView moved the modal too, and the pick ended up below it
  useEffect(() => {
    if (!platformEnv.isRuntimeBrowser) {
      return undefined;
    }
    let frame = 0;
    let setTop: number | undefined;
    const startedAt = Date.now();
    const scrollToPick = () => {
      const scrollable: unknown = scrollRef.current?.getScrollableNode();
      const node = document.querySelector<HTMLElement>(
        `[data-testid="${SELECTED_ROW_TEST_ID}"]`,
      );
      const rect = node?.getBoundingClientRect();
      if (scrollable instanceof HTMLElement && rect?.height) {
        if (
          setTop !== undefined &&
          Math.abs(scrollable.scrollTop - setTop) > 1
        ) {
          return;
        }
        const box = scrollable.getBoundingClientRect();
        scrollable.scrollTop +=
          rect.top - box.top - (scrollable.clientHeight - rect.height) / 2;
        setTop = scrollable.scrollTop;
      }
      if (Date.now() - startedAt < 1000) {
        frame = requestAnimationFrame(scrollToPick);
      }
    };
    frame = requestAnimationFrame(scrollToPick);
    return () => cancelAnimationFrame(frame);
  }, []);
  // Another network or search starts the list at its top
  const viewKey = `${networkId ?? ''}|${keyword}`;
  const shownViewKeyRef = useRef(viewKey);
  useEffect(() => {
    if (shownViewKeyRef.current === viewKey) {
      return;
    }
    shownViewKeyRef.current = viewKey;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [viewKey]);

  const placeholder = intl.formatMessage({
    id: platformEnv.isDesktop
      ? ETranslations.global_search
      : ETranslations.token_selector_search_placeholder,
  });
  // As Swap's list is titled: the network's tokens, or every network's
  const listLabel = network
    ? intl.formatMessage(
        { id: ETranslations.title_tokens_on_network },
        { network: network.name },
      )
    : allNetworksLabel;
  let figureLabel = intl.formatMessage({ id: ETranslations.global_apy });
  if (purpose === 'loanSupply') {
    figureLabel = intl.formatMessage({
      id: ETranslations.global_wallet_balance,
    });
  } else if (purpose === 'loanBorrow') {
    figureLabel = intl.formatMessage({ id: ETranslations.defi_borrow_apy });
  }

  const isDesktopLoanSupplyAddressEmpty =
    platformEnv.isDesktop &&
    isWide &&
    purpose === 'loanSupply' &&
    isAddressKeyword(keyword);
  let emptyDescription: string | undefined;
  if (
    isSearching &&
    !(platformEnv.isDesktop && isWide && purpose === 'loanSupply')
  ) {
    emptyDescription = intl.formatMessage({
      id: ETranslations.description_check_spelling_or_paste_contract_address,
    });
  }
  if (isAddressKeyword(keyword) && !isDesktopLoanSupplyAddressEmpty) {
    if (purpose !== 'earn') {
      emptyDescription = earnCopy.assetSelectNoLoan;
    } else if (network) {
      emptyDescription = earnCopy.assetSelectNoEarn(network.name);
    } else {
      emptyDescription = earnCopy.assetSelectNoEarnAnywhere;
    }
  }

  const recovery = getAssetSearchRecovery({
    incompleteCatalogNetworks,
    networkId,
    searching: isSearching,
    contractLookupFailed: currentResolution?.incomplete,
  });
  const recoverSearch = recovery ? (
    <YStack ai="center" gap="$2" py="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.global_an_error_occurred })}
      </SizableText>
      <Button
        testID={
          recovery === 'catalog'
            ? 'earn-asset-select-return-to-catalog'
            : 'earn-asset-select-retry-contract'
        }
        size="small"
        onPress={
          recovery === 'catalog'
            ? () => navigation.popStack()
            : () => setAttempt((value) => value + 1)
        }
      >
        {intl.formatMessage({
          id:
            recovery === 'catalog'
              ? ETranslations.global_back
              : ETranslations.global_retry,
        })}
      </Button>
    </YStack>
  ) : null;
  let list: ReactNode;
  if (addressQuery && !currentResolution) {
    list = (
      <YStack ai="center" py="$6">
        <Spinner />
      </YStack>
    );
  } else if (view.rows.length) {
    list = (
      <>
        {view.rows.map((item) =>
          item.type === 'class' ? (
            <ClassRow
              key={`class-${item.row.assetClass}`}
              row={item.row}
              purpose={purpose}
              networkId={networkId}
              isSelected={isPicked({
                kind: 'class',
                assetClass: item.row.assetClass,
                networkId,
              })}
              isWide={isWide}
              isSearching={isSearching}
              onPick={handlePick}
            />
          ) : (
            <TokenRow
              key={`token-${item.token.symbol}-${item.matchedNetworkId ?? ''}`}
              token={
                item.matchedAddress && item.matchedNetworkId
                  ? scopeAssetSelectContract(
                      item.token,
                      item.matchedNetworkId,
                      item.matchedAddress,
                      getContractBalance?.(
                        item.matchedNetworkId,
                        item.matchedAddress,
                      ),
                    )
                  : item.token
              }
              purpose={purpose}
              networkId={item.matchedNetworkId ?? networkId}
              isSelected={isPicked({
                kind: 'token',
                symbol: item.token.symbol,
                networkId: item.matchedNetworkId ?? networkId,
                contractAddress: item.matchedAddress,
              })}
              isWide={isWide}
              matchedAddress={item.matchedAddress}
              onPick={handlePick}
            />
          ),
        )}
        {recoverSearch}
      </>
    );
  } else {
    list = recoverSearch ?? (
      <SearchEmpty
        title={
          isDesktopLoanSupplyAddressEmpty
            ? earnCopy.assetSelectNoLoan
            : intl.formatMessage({ id: ETranslations.empty_no_tokens_found })
        }
        description={emptyDescription}
      />
    );
  }

  const chips = classChips.length ? (
    <XStack
      testID="earn-asset-select-categories"
      px="$5"
      pt="$1"
      pb="$1.5"
      gap="$2"
      flexWrap="wrap"
    >
      {classChips.map((row) => {
        const pick: IEarnAssetPick = {
          kind: 'class',
          assetClass: row.assetClass,
          networkId,
        };
        return (
          <ClassChip
            key={row.assetClass}
            row={row}
            isSelected={isPicked(pick)}
            onPress={() => handlePick(pick)}
          />
        );
      })}
    </XStack>
  ) : null;
  // The list's name, and what the figure on each row's right is
  const listHeader = (
    <XStack h={38} ai="center" jc="space-between" gap="$3" pl="$5" pr="$5">
      <SizableText
        size={isWide ? '$bodyMdMedium' : '$bodyMd'}
        color="$textSubdued"
        numberOfLines={1}
        flexShrink={1}
      >
        {listLabel}
      </SizableText>
      <SizableText
        size={isWide ? '$bodyMdMedium' : '$bodyMd'}
        color="$textSubdued"
        flexShrink={0}
        // Over the figures: they end before the check's place and the
        // menu's (20 + 24, with a 12 gap before each)
        pr={FIGURE_END_INSET}
      >
        {figureLabel}
      </SizableText>
    </XStack>
  );
  const rows = (
    <ScrollView
      ref={scrollRef}
      flex={1}
      contentContainerStyle={{ paddingBottom: 12 }}
    >
      {list}
    </ScrollView>
  );

  if (externalOwner && !isCapturedOwnerCurrent) {
    return (
      <Page safeAreaEnabled={false}>
        <Page.Header title={title} />
        <Page.Body>
          <YStack p="$5" gap="$3">
            <SizableText color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_failed })}
            </SizableText>
            <Button
              testID="earn-asset-owner-back"
              onPress={() => navigation.popStack()}
            >
              {intl.formatMessage({ id: ETranslations.global_back })}
            </Button>
          </YStack>
        </Page.Body>
      </Page>
    );
  }
  return (
    <Page safeAreaEnabled={false}>
      <Page.Header
        title={title}
        // Swap's token selector's size, and over a taller modal its height
        modalContentMaxWidth={isWide ? EARN_ASSET_SELECT_SIZE.width : undefined}
        modalContentMaxHeight={
          isWide ? (modalHeight ?? EARN_ASSET_SELECT_SIZE.height) : undefined
        }
        {...(!isWide
          ? {
              headerSearchBarOptions: {
                placeholder,
                onChangeText: ({ nativeEvent }) => {
                  setKeyword(nativeEvent.text);
                },
                searchBarInputValue: keyword,
                ...(keyword.length === 0 && !platformEnv.isExtension
                  ? {
                      addOns: [
                        {
                          iconName: 'ClipboardOutline' as const,
                          onPress: () => void handlePaste(),
                        },
                      ],
                    }
                  : {}),
              },
            }
          : {})}
      />
      <Page.Body>
        {isWide ? (
          <XStack flex={1} minHeight={0} testID="earn-asset-select">
            <EarnAssetSelectNetworkColumn
              networks={columnNetworks}
              selectedId={networkId}
              allNetworksLabel={allNetworksLabel}
              currencySymbol={currencyInfo.symbol}
              onSelect={setNetworkId}
            />
            <YStack flex={1} minWidth={0} minHeight={0}>
              <YStack px="$4" pt="$3" pb="$2">
                <Input
                  testID="earn-asset-select-search"
                  size="medium"
                  height={38}
                  pl={34}
                  containerProps={{
                    height: 38,
                    bg: '$bgStrong',
                    borderWidth: 0,
                    borderRadius: '$3',
                  }}
                  leftIconName="SearchOutline"
                  allowPaste={keyword.length === 0}
                  allowClear
                  autoFocus
                  value={keyword}
                  placeholder={placeholder}
                  onChangeText={setKeyword}
                />
              </YStack>
              {chips}
              {listHeader}
              {rows}
            </YStack>
          </XStack>
        ) : (
          <YStack flex={1} minHeight={0} testID="earn-asset-select">
            <NetworkToggleGroup
              networks={phoneNetworks}
              maxVisibleNetworks={swapNetworksCommonCountMD}
              selectedNetwork={phoneNetworks.find(
                (item) => item.networkId === (networkId ?? ALL_NETWORKS_ID),
              )}
              onSelectNetwork={(item) =>
                setNetworkId(item.isAllNetworks ? undefined : item.networkId)
              }
              onMoreNetwork={handleMoreNetworks}
              testIDPrefix="earn-asset-select-network"
            />
            {chips}
            {listHeader}
            {rows}
          </YStack>
        )}
      </Page.Body>
    </Page>
  );
}

export default EarnRouterAssetSelectPage;
