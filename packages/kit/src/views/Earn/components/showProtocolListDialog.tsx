import { useCallback, useEffect, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Badge,
  Dialog,
  Empty,
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IEarnAnalyticsLayout } from '@onekeyhq/shared/src/logger/scopes/staking/scenes/page';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { getEarnProviderDisplayName } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  ProtocolImage,
  formatTvl,
} from '../../Staking/components/ProtocolDisplayShared';
import {
  getEarnAnalyticsLayout,
  useIsEarnDesktopDesign,
} from '../hooks/useEarnLayout';

import { AprText } from './AprText';
import { EarnAprSuffixText } from './EarnAprSuffixText';
import { getProtocolAprColor } from './showProtocolListDialog.utils';

import type { IntlShape } from 'react-intl';

type ISelectedProtocol = {
  networkId: string;
  provider: string;
  vault?: string;
};

function getProtocolKey({ networkId, provider, vault }: ISelectedProtocol) {
  return `${provider.toLowerCase()}-${networkId}-${vault ?? ''}`;
}

function getProtocolVault(item: IStakeProtocolListItem) {
  return earnUtils.shouldSendEarnProtocolVault({
    providerName: item.provider.name,
  })
    ? item.provider.vault
    : undefined;
}

function getProtocolItemKey(item: IStakeProtocolListItem) {
  return getProtocolKey({
    networkId: item.network.networkId,
    provider: item.provider.name,
    vault: getProtocolVault(item),
  });
}

// Adapter function to convert IStakeProtocolListItem to IEarnAvailableAsset format
const createAssetFromProtocol = (
  item: IStakeProtocolListItem,
): IEarnAvailableAsset => ({
  name: item.provider.name,
  symbol: '', // Not used in this context
  logoURI: item.provider.logoURI,
  apr: `${BigNumber(item.provider.aprWithoutFee || 0).toFixed(2)}%`,
  aprWithoutFee: `${BigNumber(item.provider.aprWithoutFee || 0).toFixed(2)}%`,
  tags: [],
  rewardUnit: item.provider.rewardUnit,
  protocols: [],
  aprInfo: item.aprInfo,
});

// Section data structure for SectionList
interface IProtocolSection {
  title: string;
  data: IStakeProtocolListItem[];
  group: EStakeProtocolGroupEnum;
}

type IProtocolListVariant = 'dialog' | 'switcher';

// Get section title based on group
const getSectionTitle = (group: string, intl: IntlShape): string => {
  switch (group) {
    case EStakeProtocolGroupEnum.Available:
      return intl.formatMessage({
        id: ETranslations.earn_available_to_deposit,
      });
    case EStakeProtocolGroupEnum.WithdrawOnly:
      return intl.formatMessage({
        id: ETranslations.earn_withdrawal_only,
      });
    case EStakeProtocolGroupEnum.Deposited:
      return intl.formatMessage({ id: ETranslations.earn_deposited });
    case EStakeProtocolGroupEnum.Unavailable:
      return intl.formatMessage({
        id: ETranslations.provider_unavailable,
      });
    default:
      return group;
  }
};

// Group protocols by their group field
const groupProtocolsByGroup = (
  protocols: IStakeProtocolListItem[],
  intl: IntlShape,
): IProtocolSection[] => {
  const grouped = protocols.reduce(
    (acc, protocol) => {
      const group =
        protocol.provider.group || EStakeProtocolGroupEnum.Available;
      if (!acc[group]) {
        acc[group] = [];
      }
      acc[group].push(protocol);
      return acc;
    },
    {} as Record<string, IStakeProtocolListItem[]>,
  );

  // Convert to sections array and sort by group priority
  const groupOrder = [
    EStakeProtocolGroupEnum.Deposited,
    EStakeProtocolGroupEnum.Available,
    EStakeProtocolGroupEnum.WithdrawOnly,
  ];
  const sections: IProtocolSection[] = [];

  // Add groups in predefined order first
  groupOrder.forEach((group) => {
    if (grouped[group] && grouped[group].length > 0) {
      sections.push({
        title: getSectionTitle(group, intl),
        data: grouped[group],
        group,
      });
    }
  });

  // Add any remaining groups not in the predefined order
  Object.keys(grouped).forEach((group: string) => {
    if (
      !groupOrder.includes(group as EStakeProtocolGroupEnum) &&
      grouped[group].length > 0
    ) {
      sections.push({
        title: getSectionTitle(group, intl),
        data: grouped[group],
        group: group as EStakeProtocolGroupEnum,
      });
    }
  });

  return sections;
};

// Keep the APY/APR suffix; EarnAprSuffixText splits it into "value + smaller
// unit" rendering (OK-58854)
export const getProtocolAprText = (item: IStakeProtocolListItem) => {
  return (
    item.aprInfo?.highlight?.text ||
    item.aprInfo?.normal?.text ||
    item.aprInfo?.deprecated?.text ||
    `${BigNumber(item.provider.aprWithoutFee || 0).toFixed(2)}% ${
      item.provider.rewardUnit || 'APR'
    }`
  );
};

// Quick-switcher provider grouping (OK-58854): native is hidden; bitway is
// folded into the More group
const SWITCHER_HIDDEN_PROVIDERS = new Set(['native']);
const SWITCHER_MORE_PROVIDERS = new Set(['bitway']);

export function ProtocolListContent({
  symbol,
  accountId,
  indexedAccountId,
  filterNetworkId,
  selectedProtocol,
  onProtocolSelect,
  protocols,
  isLoading: isLoadingProp,
  variant = 'dialog',
}: {
  symbol: string;
  accountId: string;
  indexedAccountId?: string;
  filterNetworkId?: string;
  selectedProtocol?: ISelectedProtocol;
  onProtocolSelect: (
    protocol: IStakeProtocolListItem,
    layout: IEarnAnalyticsLayout,
  ) => Promise<void>;
  protocols?: IStakeProtocolListItem[];
  isLoading?: boolean;
  // Kept on the type for existing callers; unused inside the component since
  // the balance column was removed (OK-58854)
  isOpen?: boolean;
  variant?: IProtocolListVariant;
}) {
  const intl = useIntl();
  const [fetchedProtocols, setFetchedProtocols] = useState<
    IStakeProtocolListItem[]
  >([]);
  const [isFetching, setIsFetching] = useState(protocols === undefined);
  const media = useMedia();
  const selectedProtocolKey = useMemo(
    () => (selectedProtocol ? getProtocolKey(selectedProtocol) : undefined),
    [selectedProtocol],
  );
  const shouldFetchProtocols = protocols === undefined;
  const switcherContentContainerProps = useMemo(
    () =>
      media.gtMd
        ? { p: '$1' as const, pb: '$2' as const }
        : { px: '$3' as const, pb: '$8' as const },
    [media.gtMd],
  );

  const fetchProtocolData = useCallback(async () => {
    if (!shouldFetchProtocols) {
      return;
    }

    try {
      setIsFetching(true);

      const data = await backgroundApiProxy.serviceStaking.getProtocolList({
        symbol,
        accountId,
        indexedAccountId,
        filterNetworkId,
      });

      setFetchedProtocols(data);
    } catch (_error) {
      setFetchedProtocols([]);
    } finally {
      setIsFetching(false);
    }
  }, [
    accountId,
    filterNetworkId,
    indexedAccountId,
    shouldFetchProtocols,
    symbol,
  ]);

  useEffect(() => {
    if (shouldFetchProtocols) {
      void fetchProtocolData();
    }
  }, [fetchProtocolData, shouldFetchProtocols]);

  const resolvedProtocols = useMemo(
    () => protocols ?? fetchedProtocols,
    [fetchedProtocols, protocols],
  );
  const isLoading = shouldFetchProtocols ? isFetching : !!isLoadingProp;
  const protocolData = useMemo(
    () => groupProtocolsByGroup(resolvedProtocols, intl),
    [resolvedProtocols, intl],
  );
  const flatProtocolData = useMemo(
    () => protocolData.flatMap((section) => section.data),
    [protocolData],
  );
  // The wallet balance column was removed per design (OK-58854); no more
  // per-protocol managePage balance fetching

  // Quick-switcher grouping (OK-58854): native hidden; bitway etc. folded
  // into More. If the currently selected provider is in the More group, expand
  // it by default so the selection stays visible.
  // The currently selected item is exempt from the hidden/More rules and is
  // always kept in the main group — otherwise a user sitting on a hidden
  // provider (e.g. native staking entered from the protocol list) would lose
  // their selection and could never switch back. If filtering empties both
  // groups, fall back to the full list.
  const { switcherMainProtocols, switcherMoreProtocols } = useMemo(() => {
    const main: IStakeProtocolListItem[] = [];
    const more: IStakeProtocolListItem[] = [];
    for (const item of flatProtocolData) {
      const providerKey = item.provider.name.toLowerCase();
      const isSelected = getProtocolItemKey(item) === selectedProtocolKey;
      if (!SWITCHER_HIDDEN_PROVIDERS.has(providerKey) || isSelected) {
        if (SWITCHER_MORE_PROVIDERS.has(providerKey) && !isSelected) {
          more.push(item);
        } else {
          main.push(item);
        }
      }
    }
    if (main.length === 0 && more.length === 0) {
      main.push(...flatProtocolData);
    }
    return { switcherMainProtocols: main, switcherMoreProtocols: more };
  }, [flatProtocolData, selectedProtocolKey]);
  const [isMoreExpandedManually, setIsMoreExpanded] = useState(false);
  const isMoreExpanded =
    isMoreExpandedManually ||
    (selectedProtocolKey !== undefined &&
      switcherMoreProtocols.some(
        (item) => getProtocolItemKey(item) === selectedProtocolKey,
      ));

  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const handleProtocolPress = useCallback(
    async (protocol: IStakeProtocolListItem) => {
      await onProtocolSelect(
        protocol,
        getEarnAnalyticsLayout(isEarnDesktopDesign),
      );
    },
    [isEarnDesktopDesign, onProtocolSelect],
  );

  const renderDialogSectionHeader = useCallback(
    ({ section }: { section: IProtocolSection }) => (
      <YStack px="$pagePadding" pb="$2" h={28}>
        <SizableText
          size="$bodyMdMedium"
          color={
            section.group === EStakeProtocolGroupEnum.Deposited
              ? '$textSuccess'
              : '$textSubdued'
          }
        >
          {section.title}
        </SizableText>
      </YStack>
    ),
    [],
  );

  const renderDialogItem = useCallback(
    ({ item }: { item: IStakeProtocolListItem }) => {
      const isSelected =
        selectedProtocolKey !== undefined &&
        getProtocolItemKey(item) === selectedProtocolKey;

      return (
        <ListItem
          userSelect="none"
          onPress={() => handleProtocolPress(item)}
          borderRadius="$2"
          borderCurve="continuous"
          borderWidth={StyleSheet.hairlineWidth}
          borderColor={isSelected ? '$borderActive' : '$transparent'}
          bg={isSelected ? '$bgSubdued' : undefined}
          hoverStyle={{
            backgroundColor: isSelected ? '$bgSubdued' : '$bgHover',
          }}
          pressStyle={{
            backgroundColor: isSelected ? '$bgSubdued' : '$bgHover',
          }}
          // The row's text starts 20 px in, under the dialog's title, and
          // its hover fill 8 px in: both on the 4 px grid
          px="$3"
          mx="$2"
          h={62}
        >
          <Token
            size="lg"
            borderRadius="$2"
            tokenImageUri={item.provider.logoURI}
            networkImageUri={item.network.logoURI}
          />
          <ListItem.Text
            flex={1}
            primary={
              <XStack ai="center" gap="$1.5">
                <SizableText>
                  {getEarnProviderDisplayName(item.provider.name)}
                </SizableText>
                {item.provider.badges?.map((badge) => (
                  <Badge
                    key={badge.tag}
                    badgeType={badge.badgeType}
                    badgeSize="sm"
                  >
                    <Badge.Text>{badge.tag}</Badge.Text>
                  </Badge>
                ))}
              </XStack>
            }
            secondary={item.provider.description || ''}
          />
          <XStack alignItems="center" alignSelf="flex-start" gap="$2">
            <ListItem.Text
              alignSelf="flex-start"
              primary={<AprText asset={createAssetFromProtocol(item)} />}
            />
            {isSelected ? (
              <Icon
                name="Checkmark1SmallSolid"
                size="$4.5"
                color="$iconSuccess"
              />
            ) : null}
          </XStack>
        </ListItem>
      );
    },
    [handleProtocolPress, selectedProtocolKey],
  );

  const renderSwitcherItem = useCallback(
    ({ item }: { item: IStakeProtocolListItem }) => {
      const protocolKey = getProtocolItemKey(item);
      const isSelected =
        selectedProtocolKey !== undefined &&
        protocolKey === selectedProtocolKey;
      const tvlText = formatTvl(item.provider.tvl);
      const aprColor = getProtocolAprColor(item.aprInfo);
      // TVL moved to the bottom-right; bottom-left keeps only vaultName (OK-58854)
      const secondaryText = item.provider.vaultName || '';

      return (
        <XStack
          key={protocolKey}
          testID={`earn-protocol-switch-${protocolKey}`}
          role="button"
          userSelect="none"
          alignItems="center"
          gap="$3"
          px="$2"
          py="$2"
          mx="$1"
          borderRadius="$2"
          bg={isSelected ? '$bgActive' : '$transparent'}
          hoverStyle={{
            bg: isSelected ? '$bgActive' : '$bgHover',
          }}
          pressStyle={{
            bg: isSelected ? '$bgActive' : '$bgHover',
          }}
          onPress={() => handleProtocolPress(item)}
        >
          <ProtocolImage
            logoURI={item.provider.logoURI}
            networkLogoURI={item.network.logoURI}
          />
          <YStack flex={1} minWidth={0} gap="$0.5">
            <XStack alignItems="center" gap="$1.5" minWidth={0}>
              <SizableText
                size="$bodyLgMedium"
                numberOfLines={1}
                flexShrink={1}
              >
                {getEarnProviderDisplayName(item.provider.name)}
              </SizableText>
              {item.provider.badges?.map((badge) => (
                <Badge
                  key={badge.tag}
                  badgeType={badge.badgeType}
                  badgeSize="sm"
                >
                  <Badge.Text>{badge.tag}</Badge.Text>
                </Badge>
              ))}
            </XStack>
            {secondaryText ? (
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
              >
                {secondaryText}
              </SizableText>
            ) : null}
          </YStack>
          <YStack alignItems="flex-end" gap="$0.5" flexShrink={0}>
            <EarnAprSuffixText
              text={getProtocolAprText(item)}
              color={aprColor}
            />
            {tvlText ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {`TVL ${tvlText}`}
              </SizableText>
            ) : null}
          </YStack>
        </XStack>
      );
    },
    [handleProtocolPress, selectedProtocolKey],
  );

  if (isLoading) {
    if (variant === 'switcher') {
      return (
        <YStack gap="$1" {...switcherContentContainerProps}>
          <XStack px="$2" py="$1.5" alignItems="center">
            <Skeleton h="$4" w={72} borderRadius="$2" />
            <XStack flex={1} />
            <Skeleton h="$4" w={64} borderRadius="$2" />
          </XStack>
          {Array.from({ length: 3 }).map((_, index) => (
            <XStack key={index} alignItems="center" gap="$3" px="$2" py="$2">
              <Skeleton w="$10" h="$10" borderRadius="$2" />
              <YStack flex={1} gap="$1">
                <Skeleton h="$4" w={96} borderRadius="$2" />
                <Skeleton h="$3" w={132} borderRadius="$2" />
              </YStack>
              <Skeleton h="$4" w={52} borderRadius="$2" />
            </XStack>
          ))}
        </YStack>
      );
    }

    return (
      <YStack gap="$2">
        {/* Section Header Skeleton */}
        <YStack px="$pagePadding" pb="$2">
          <Skeleton h="$5" w={120} borderRadius="$2" />
        </YStack>

        {/* ListItem Skeletons */}
        {Array.from({ length: 2 }).map((_, index) => (
          <ListItem key={index} mx="$0" px="$pagePadding">
            <Skeleton w="$10" h="$10" borderRadius="$2" />
            <YStack flex={1} gap="$2">
              <Skeleton h="$4" w={120} borderRadius="$2" />
              <Skeleton h="$3" w={180} borderRadius="$2" />
            </YStack>
            <YStack alignSelf="flex-start">
              <Skeleton h="$4" w={80} borderRadius="$2" />
            </YStack>
          </ListItem>
        ))}
      </YStack>
    );
  }

  if (protocolData.length === 0) {
    return (
      <YStack alignItems="center" flex={1}>
        <Empty
          px="$pagePadding"
          py="$0"
          width="100%"
          icon="ErrorOutline"
          title={intl.formatMessage({
            id: ETranslations.earn_no_protocols_available,
          })}
          buttonProps={{
            flex: 1,
            width: '100%',
            children: intl.formatMessage({
              id: ETranslations.global_refresh,
            }),
            onPress: () => {
              void fetchProtocolData();
            },
          }}
        />
      </YStack>
    );
  }

  if (variant === 'switcher') {
    // Column header removed per design; native hidden, More group collapsed (OK-58854)
    return (
      <YStack gap="$1" minHeight={90} {...switcherContentContainerProps}>
        <YStack gap="$0.5">
          {switcherMainProtocols.map((item) => renderSwitcherItem({ item }))}
          {switcherMoreProtocols.length > 0 && !isMoreExpanded ? (
            <XStack
              role="button"
              userSelect="none"
              alignItems="center"
              gap="$3"
              px="$2"
              py="$2"
              mx="$1"
              borderRadius="$2"
              cursor="pointer"
              hoverStyle={{ bg: '$bgHover' }}
              pressStyle={{ bg: '$bgHover' }}
              onPress={() => setIsMoreExpanded(true)}
            >
              <SizableText size="$bodyLgMedium" color="$textSubdued" flex={1}>
                {intl.formatMessage({ id: ETranslations.global_more })}
              </SizableText>
              <Icon
                name="ChevronDownSmallOutline"
                size="$5"
                color="$iconSubdued"
              />
            </XStack>
          ) : null}
          {isMoreExpanded
            ? switcherMoreProtocols.map((item) => renderSwitcherItem({ item }))
            : null}
        </YStack>
      </YStack>
    );
  }

  return (
    <YStack gap="$4" minHeight={90} p="$0" m="$0">
      {protocolData.map((section) => (
        <YStack key={section.group}>
          {renderDialogSectionHeader({ section })}
          {section.data.map((item) => renderDialogItem({ item }))}
        </YStack>
      ))}
    </YStack>
  );
}

export function showProtocolListDialog({
  symbol,
  accountId,
  indexedAccountId,
  filterNetworkId,
  selectedProtocol,
  onProtocolSelect,
  intl,
}: {
  symbol: string;
  accountId: string;
  indexedAccountId?: string;
  filterNetworkId?: string;
  selectedProtocol?: ISelectedProtocol;
  onProtocolSelect: (params: {
    networkId: string;
    accountId: string;
    indexedAccountId?: string;
    symbol: string;
    provider: string;
    vault?: string;
  }) => Promise<void>;
  intl: IntlShape;
}) {
  const dialog = Dialog.show({
    title: intl.formatMessage(
      {
        id: ETranslations.earn_symbol_staking_provider,
      },
      { symbol },
    ),
    showFooter: false,
    contentContainerProps: {
      px: '$0',
      pb: '$5',
    },
    renderContent: (
      <ProtocolListContent
        symbol={symbol}
        accountId={accountId}
        indexedAccountId={indexedAccountId}
        filterNetworkId={filterNetworkId}
        selectedProtocol={selectedProtocol}
        onProtocolSelect={async (
          protocol: IStakeProtocolListItem,
          layout: IEarnAnalyticsLayout,
        ) => {
          try {
            defaultLogger.staking.page.selectProvider({
              network: protocol.network.networkId,
              stakeProvider: protocol.provider.name,
              layout,
            });

            const earnAccount =
              await backgroundApiProxy.serviceStaking.getEarnAccount({
                accountId,
                indexedAccountId,
                networkId: protocol.network.networkId,
                btcOnlyTaproot: true,
              });

            await onProtocolSelect({
              networkId: protocol.network.networkId,
              accountId: earnAccount?.accountId || accountId,
              indexedAccountId:
                earnAccount?.account.indexedAccountId || indexedAccountId,
              symbol,
              provider: protocol.provider.name,
              vault: earnUtils.shouldSendEarnProtocolVault({
                providerName: protocol.provider.name,
              })
                ? protocol.provider.vault
                : undefined,
            });
          } catch (_error) {
            // Handle error silently
          } finally {
            void dialog.close();
          }
        }}
      />
    ),
  });

  return dialog;
}
