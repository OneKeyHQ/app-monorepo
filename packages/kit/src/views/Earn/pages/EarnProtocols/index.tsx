import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Empty,
  Icon,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import type { ITableColumn } from '@onekeyhq/kit/src/components/ListView/TableList';
import { TableList } from '@onekeyhq/kit/src/components/ListView/TableList';
import { NetworkAvatarGroup } from '@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import type {
  ETabEarnRoutes,
  ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  getEarnProviderDisplayName,
  normalizeToEarnProvider,
} from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { AprText } from '../../components/AprText';
import { EarnMobileSortControl } from '../../components/EarnMobileSortControl';
import { EarnPageContainer } from '../../components/EarnPageContainer';
import { NetworkFilterControl } from '../../components/NetworkFilterControl';
import { EarnNavigation, parseFormattedLiquidityValue } from '../../earnUtils';
import {
  getEarnAnalyticsLayout,
  useIsEarnDesktopDesign,
} from '../../hooks/useEarnLayout';
import { getEarnProtocol } from '../../protocols';
import { EarnTestIDs } from '../../testIDs';
import { formatEarnMaturity } from '../../utils/earnMaturity';
import {
  filterAndSortProtocols,
  getProtocolNetworkData,
  isDisplayableMetricText,
} from '../../utils/protocolListUtils';
import {
  USD_AI_OTHER_STRATEGY_LABEL,
  USD_AI_OTHER_STRATEGY_SUBTITLE,
  USD_AI_USDC_PAY_KEY,
  fetchUSDaiOtherStrategyProtocols,
} from '../../utils/usdAiOtherStrategy';

import type { IEarnSortOption } from '../../components/EarnMobileSortControl';
import type { RouteProp } from '@react-navigation/core';
import type { LayoutChangeEvent } from 'react-native';

type IEarnSortDirection = 'asc' | 'desc';

type IRouteProps = RouteProp<ITabEarnParamList, ETabEarnRoutes.EarnProtocols>;

enum EProtocolCategory {
  SimpleEarn = 'simpleEarn',
  FixedRate = 'fixedRate',
}

const MOBILE_FIXED_RATE_YIELD_COLUMN_MIN_WIDTH = 112;

const parseDaysRemaining = (rawDaysRemaining?: string | null) => {
  if (!rawDaysRemaining) {
    return undefined;
  }
  const parsed = Number(rawDaysRemaining);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const getProviderDaysRemaining = (item: IStakeProtocolListItem) => {
  return parseDaysRemaining(item.provider.daysRemaining);
};

const getProtocolCategory = (item: IStakeProtocolListItem) => {
  const backendCategory = item.provider.category?.trim();
  if (
    backendCategory === EProtocolCategory.SimpleEarn ||
    backendCategory === EProtocolCategory.FixedRate
  ) {
    return backendCategory;
  }

  return getEarnProtocol(item.provider.name).getDefaultEarnCategory() ===
    'fixedRate'
    ? EProtocolCategory.FixedRate
    : EProtocolCategory.SimpleEarn;
};

function BasicEarnProtocols({ route }: { route: IRouteProps }) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const {
    symbol,
    filterNetworkId,
    logoURI: encodedLogoURI,
    defaultCategory: defaultCategoryParam,
  } = route.params || {};

  const logoURI = useMemo(() => {
    try {
      return encodedLogoURI ? decodeURIComponent(encodedLogoURI) : undefined;
    } catch {
      return undefined;
    }
  }, [encodedLogoURI]);

  const isDesktopLayout = useIsEarnDesktopDesign();
  const [listWidth, setListWidth] = useState(0);
  const onListLayout = useCallback((event: LayoutChangeEvent) => {
    setListWidth(event.nativeEvent.layout.width);
  }, []);
  const isTableLayout =
    isDesktopLayout || (platformEnv.isNative && listWidth >= 768);
  const isNativeTableLayout = platformEnv.isNative && isTableLayout;

  const customHeaderLeft = useMemo(
    () => (
      <>
        <Token tokenImageUri={logoURI} symbol={symbol} size="md" />
        <SizableText size="$headingXl" numberOfLines={1} flexShrink={1}>
          {symbol ||
            intl.formatMessage({
              id: ETranslations.earn_symbol_staking_provider,
            })}
        </SizableText>
      </>
    ),
    [intl, symbol, logoURI],
  );

  const [protocolData, setProtocolData] = useState<IStakeProtocolListItem[]>(
    [],
  );
  const [otherStrategyProtocols, setOtherStrategyProtocols] = useState<
    IStakeProtocolListItem[]
  >([]);
  const isUsdcRoute = symbol?.toUpperCase() === 'USDC';
  const initialCategory =
    (defaultCategoryParam as EProtocolCategory) || EProtocolCategory.SimpleEarn;
  const [selectedCategory, setSelectedCategory] =
    useState<EProtocolCategory>(initialCategory);
  const isInitialFixedRateCategory =
    initialCategory === EProtocolCategory.FixedRate;
  const [sortKey, setSortKey] = useState(
    isInitialFixedRateCategory ? 'protocol' : 'yield',
  );
  const [sortDirection, setSortDirection] = useState<IEarnSortDirection>(
    isInitialFixedRateCategory ? 'asc' : 'desc',
  );
  const [selectedNetworkIds, setSelectedNetworkIds] = useState<string[]>(() =>
    filterNetworkId &&
    !networkUtils.isAllNetwork({ networkId: filterNetworkId })
      ? [filterNetworkId]
      : [],
  );
  const [isLoading, setIsLoading] = useState(true);
  const accountId = activeAccount.account?.id;
  const accountNetworkId = filterNetworkId ?? activeAccount.network?.id;
  const isFixedRateCategory = selectedCategory === EProtocolCategory.FixedRate;

  const handleSortChange = useCallback(
    (key: string, direction: IEarnSortDirection) => {
      setSortKey(key);
      setSortDirection(direction);
    },
    [],
  );

  useEffect(() => {
    if (selectedCategory === EProtocolCategory.FixedRate) {
      setSortKey('protocol');
      setSortDirection('asc');
      return;
    }

    setSortKey('yield');
    setSortDirection('desc');
  }, [selectedCategory]);

  useEffect(() => {
    setSelectedNetworkIds(
      filterNetworkId &&
        !networkUtils.isAllNetwork({ networkId: filterNetworkId })
        ? [filterNetworkId]
        : [],
    );
  }, [filterNetworkId]);

  const fetchProtocolData = useCallback(async () => {
    if (!activeAccount.ready) {
      return;
    }
    if (accountId && !accountNetworkId) {
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);

      const [data, otherStrategyData] = await Promise.all([
        backgroundApiProxy.serviceStaking.getProtocolList({
          symbol,
          accountId,
          networkId: accountNetworkId,
          includeWithdrawOnly: true,
        }),
        isUsdcRoute
          ? fetchUSDaiOtherStrategyProtocols({
              accountId,
              networkId: accountNetworkId,
            })
          : Promise.resolve([] as IStakeProtocolListItem[]),
      ]);

      setProtocolData(data);
      setOtherStrategyProtocols(otherStrategyData);
    } catch (_error) {
      setProtocolData([]);
      setOtherStrategyProtocols([]);
    } finally {
      setIsLoading(false);
    }
  }, [symbol, accountId, accountNetworkId, activeAccount.ready, isUsdcRoute]);

  useEffect(() => {
    void fetchProtocolData();
  }, [fetchProtocolData]);

  const protocolCategoryCounts = useMemo(() => {
    let simpleEarnCount = otherStrategyProtocols.length;
    let fixedRateCount = 0;
    protocolData.forEach((item) => {
      if (getProtocolCategory(item) === EProtocolCategory.FixedRate) {
        fixedRateCount += 1;
      } else {
        simpleEarnCount += 1;
      }
    });
    return { simpleEarnCount, fixedRateCount };
  }, [protocolData, otherStrategyProtocols.length]);

  useEffect(() => {
    // Auto-switch only when the current category has no protocols
    if (
      protocolCategoryCounts.fixedRateCount === 0 &&
      protocolCategoryCounts.simpleEarnCount > 0
    ) {
      setSelectedCategory(EProtocolCategory.SimpleEarn);
      return;
    }
    if (
      protocolCategoryCounts.simpleEarnCount === 0 &&
      protocolCategoryCounts.fixedRateCount > 0
    ) {
      setSelectedCategory(EProtocolCategory.FixedRate);
    }
  }, [
    protocolCategoryCounts.fixedRateCount,
    protocolCategoryCounts.simpleEarnCount,
  ]);

  const handleProtocolPress = useCallback(
    async (protocol: IStakeProtocolListItem) => {
      try {
        defaultLogger.staking.page.selectProvider({
          network: protocol.network.networkId,
          stakeProvider: protocol.provider.name,
          layout: getEarnAnalyticsLayout(isDesktopLayout),
        });

        if (
          protocol.aprInfo?.button?.type === 'redeem' &&
          !protocol.aprInfo?.button?.disabled
        ) {
          navigation.pushModal(EModalRoutes.StakingModal, {
            screen: EModalStakingRoutes.ManagePosition,
            params: {
              networkId: protocol.network.networkId,
              symbol,
              provider: protocol.provider.name,
              vault: earnUtils.shouldSendEarnProtocolVault({
                providerName: protocol.provider.name,
              })
                ? protocol.provider.vault
                : undefined,
              tab: 'withdraw',
            },
          });
          return;
        }

        await EarnNavigation.pushToEarnProtocolDetails(navigation, {
          networkId: protocol.network.networkId,
          symbol,
          provider: protocol.provider.name,
          vault: earnUtils.shouldSendEarnProtocolVault({
            providerName: protocol.provider.name,
          })
            ? protocol.provider.vault
            : undefined,
          vaultName: protocol.provider.vaultName,
          logoURI,
          ...(protocol.aprInfo?.button?.type === 'redeem'
            ? { fromPortfolio: true }
            : {}),
        });
      } catch (_error) {
        // ignore error
      }
    },
    [isDesktopLayout, symbol, navigation, logoURI],
  );

  const handleOtherStrategyPress = useCallback(
    async (protocol: IStakeProtocolListItem) => {
      try {
        defaultLogger.staking.page.selectProvider({
          network: protocol.network.networkId,
          stakeProvider: protocol.provider.name,
          layout: getEarnAnalyticsLayout(isDesktopLayout),
        });

        await EarnNavigation.pushToEarnProtocolDetails(navigation, {
          networkId: protocol.network.networkId,
          symbol: 'USDai',
          provider: protocol.provider.name,
          vault: earnUtils.shouldSendEarnProtocolVault({
            providerName: protocol.provider.name,
          })
            ? protocol.provider.vault
            : undefined,
          vaultName: protocol.provider.vaultName,
          payKey: USD_AI_USDC_PAY_KEY,
        });
      } catch (_error) {
        // ignore error
      }
    },
    [isDesktopLayout, navigation],
  );

  const visibleOtherStrategyProtocols = useMemo(() => {
    if (isFixedRateCategory || otherStrategyProtocols.length === 0) {
      return [];
    }
    if (selectedNetworkIds.length === 0) {
      return otherStrategyProtocols;
    }
    const selectedSet = new Set(selectedNetworkIds);
    return otherStrategyProtocols.filter((item) =>
      selectedSet.has(item.network.networkId),
    );
  }, [isFixedRateCategory, otherStrategyProtocols, selectedNetworkIds]);

  const protocolDisplayData = useMemo(() => {
    return protocolData.filter((item) => {
      const category = getProtocolCategory(item);
      return isFixedRateCategory
        ? category === EProtocolCategory.FixedRate
        : category === EProtocolCategory.SimpleEarn;
    });
  }, [isFixedRateCategory, protocolData]);

  const { availableNetworkIds, networkAssetCounts } = useMemo(
    () =>
      getProtocolNetworkData(
        isFixedRateCategory
          ? protocolDisplayData
          : [...protocolDisplayData, ...otherStrategyProtocols],
      ),
    [isFixedRateCategory, otherStrategyProtocols, protocolDisplayData],
  );

  const networkFilteredProtocolData = useMemo(() => {
    if (selectedNetworkIds.length === 0) {
      return protocolDisplayData;
    }
    const selectedNetworkIdSet = new Set(selectedNetworkIds);
    return protocolDisplayData.filter((item) =>
      selectedNetworkIdSet.has(item.network.networkId),
    );
  }, [protocolDisplayData, selectedNetworkIds]);

  const mobileProtocolData = useMemo(() => {
    if (isFixedRateCategory || isDesktopLayout) {
      return networkFilteredProtocolData;
    }
    return filterAndSortProtocols({
      items: protocolDisplayData,
      selectedNetworkIds,
      sortKey: sortKey === 'tvl' ? 'tvl' : 'yield',
      sortDirection,
    });
  }, [
    isDesktopLayout,
    isFixedRateCategory,
    networkFilteredProtocolData,
    protocolDisplayData,
    selectedNetworkIds,
    sortDirection,
    sortKey,
  ]);

  const mobileSortOptions = useMemo<IEarnSortOption[]>(() => {
    const tvlLabel = intl.formatMessage({ id: ETranslations.earn_tvl });
    const yieldLabel = intl.formatMessage({
      id: ETranslations.defi_apr_apy,
    });
    // Direction labels use the shared high-to-low / low-to-high i18n, matching
    // the Tokens and Fixed-rate sort sheets (OK-58880). Bare ↓/↑ glyphs read
    // as untranslated UI and give a screen reader nothing to announce.
    const highToLow = intl.formatMessage({
      id: ETranslations.high_to_low__action,
    });
    const lowToHigh = intl.formatMessage({
      id: ETranslations.low_to_high__action,
    });
    return [
      {
        label: `${tvlLabel} ${highToLow}`,
        triggerLabel: tvlLabel,
        value: 'tvl',
        direction: 'desc',
      },
      {
        label: `${tvlLabel} ${lowToHigh}`,
        triggerLabel: tvlLabel,
        value: 'tvl',
        direction: 'asc',
      },
      {
        label: `${yieldLabel} ${highToLow}`,
        triggerLabel: yieldLabel,
        value: 'yield',
        direction: 'desc',
      },
      {
        label: `${yieldLabel} ${lowToHigh}`,
        triggerLabel: yieldLabel,
        value: 'yield',
        direction: 'asc',
      },
    ];
  }, [intl]);

  const columns: ITableColumn<IStakeProtocolListItem>[] = useMemo(() => {
    const getMaturityDisplay = (item: IStakeProtocolListItem) => {
      const providerName = normalizeToEarnProvider(item.provider.name);
      const maturityTitle =
        (item.provider.maturity
          ? formatEarnMaturity(item.provider.maturity)
          : undefined) ||
        item.provider.vaultName ||
        providerName;
      const detailText = item.provider.description || providerName;

      return {
        detailText,
        maturityTitle,
      };
    };

    return [
      {
        key: 'protocol',
        label: intl.formatMessage({
          id: isFixedRateCategory
            ? ETranslations.defi_protocol_maturity
            : ETranslations.global_protocol,
        }),
        flex: 5,
        sortable: isFixedRateCategory,
        comparator: isFixedRateCategory
          ? (a: IStakeProtocolListItem, b: IStakeProtocolListItem) => {
              const daysA =
                getProviderDaysRemaining(a) ?? Number.POSITIVE_INFINITY;
              const daysB =
                getProviderDaysRemaining(b) ?? Number.POSITIVE_INFINITY;
              return daysA - daysB;
            }
          : undefined,
        render: (item) => {
          const providerName = normalizeToEarnProvider(item.provider.name);
          const { detailText, maturityTitle } = getMaturityDisplay(item);

          return (
            <XStack jc="center" ai="center">
              <Stack mr="$3">
                <Token
                  size="md"
                  borderRadius="$2"
                  tokenImageUri={item.provider.logoURI}
                  showNetworkIcon={!isTableLayout}
                  networkId={item.network.networkId}
                />
              </Stack>
              <YStack mr="$2" flex={1} minWidth={0}>
                <XStack ai="center" gap="$2" minWidth={0}>
                  <SizableText
                    size="$bodyLgMedium"
                    numberOfLines={1}
                    flexShrink={1}
                    minWidth={0}
                  >
                    {isFixedRateCategory ? maturityTitle : providerName}
                  </SizableText>
                  {!isFixedRateCategory
                    ? item.provider.badges?.map((badge) => (
                        <Badge
                          my="auto"
                          key={badge.tag}
                          badgeType={badge.badgeType}
                          badgeSize="sm"
                          flexShrink={1}
                          minWidth={0}
                        >
                          <Badge.Text>{badge.tag}</Badge.Text>
                        </Badge>
                      ))
                    : null}
                </XStack>
                {isFixedRateCategory ? (
                  <SizableText
                    size="$bodySmMedium"
                    color="$textSubdued"
                    numberOfLines={1}
                  >
                    {detailText}
                  </SizableText>
                ) : (
                  <>
                    {/* Walkthrough r3: mobile subtitle keeps only the vault
                        name; TVL moved to the right column under APY (the
                        server-side description bundles "TVL · vault") */}
                    {item?.provider?.vaultName ? (
                      <SizableText size="$bodySmMedium" color="$textSubdued">
                        {item.provider.vaultName}
                      </SizableText>
                    ) : null}
                  </>
                )}
              </YStack>
            </XStack>
          );
        },
      },
      {
        key: 'network',
        label: intl.formatMessage({ id: ETranslations.global_network }),
        flex: 1,
        hideInMobile: true,
        align: 'flex-end',
        render: (item) => (
          <NetworkAvatarGroup
            networkIds={[item.network.networkId]}
            size="$5"
            variant="spread"
            maxVisible={3}
          />
        ),
      },
      {
        key: 'tvl',
        label: intl.formatMessage({ id: ETranslations.earn_tvl }),
        flex: 2,
        hideInMobile: true,
        align: 'flex-end',
        sortable: true,
        comparator:
          isNativeTableLayout && !isFixedRateCategory
            ? undefined
            : (a, b) => {
                const tvlA = parseFloat(a.provider.totalFiatValue || '0');
                const tvlB = parseFloat(b.provider.totalFiatValue || '0');
                return tvlA - tvlB;
              },
        render: (item) => (
          <SizableText size="$bodyLgMedium">
            <EarnText size="$bodyLg" text={item?.tvl} />
          </SizableText>
        ),
      },
      ...(isFixedRateCategory
        ? [
            {
              key: 'liquidity',
              label: intl.formatMessage({
                id: ETranslations.global_liquidity,
              }),
              flex: 2,
              hideInMobile: true,
              align: 'flex-end' as const,
              sortable: true,
              comparator: (
                a: IStakeProtocolListItem,
                b: IStakeProtocolListItem,
              ) =>
                parseFormattedLiquidityValue(a.provider.liquidity) -
                parseFormattedLiquidityValue(b.provider.liquidity),
              render: (item: IStakeProtocolListItem) => (
                <SizableText size="$bodyLgMedium">
                  {item.provider.liquidity || '-'}
                </SizableText>
              ),
            },
          ]
        : []),
      {
        key: 'yield',
        label: intl.formatMessage({ id: ETranslations.defi_apr_apy }),
        flex: 2,
        minWidth:
          isFixedRateCategory && !isTableLayout
            ? MOBILE_FIXED_RATE_YIELD_COLUMN_MIN_WIDTH
            : undefined,
        align: 'flex-end',
        sortable: true,
        comparator:
          isNativeTableLayout && !isFixedRateCategory
            ? undefined
            : (a, b) => {
                const aprA = parseFloat(a.provider.aprWithoutFee || '0');
                const aprB = parseFloat(b.provider.aprWithoutFee || '0');
                return aprA - aprB;
              },
        render: (item) => {
          const showMobileLiquidity =
            isFixedRateCategory &&
            !isTableLayout &&
            Boolean(item.provider.liquidity);
          const mobileLiquidityLabel = intl.formatMessage({
            id: ETranslations.global_liquidity,
          });
          // Walkthrough r3: on mobile, TVL renders under APY in the right
          // column (fixed-rate keeps its liquidity line instead)
          // Same guard as the protocol Tokens page: the server has shipped
          // "NaN" TVL copy, and this string is rendered verbatim
          const showMobileTvl =
            !isFixedRateCategory &&
            !isTableLayout &&
            isDisplayableMetricText(item.tvl?.text);
          const mobileTvl = showMobileTvl ? (
            <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
              {`${item.tvl?.text ?? ''} ${intl.formatMessage({
                id: ETranslations.earn_tvl,
              })}`}
            </SizableText>
          ) : null;
          const mobileLiquidity = showMobileLiquidity ? (
            <XStack ai="center" jc="flex-end" gap="$0.5" w="100%" minWidth={0}>
              <SizableText
                size="$bodySmMedium"
                color="$textSubdued"
                numberOfLines={1}
                ellipsizeMode="tail"
                flexShrink={1}
                minWidth={0}
              >
                {mobileLiquidityLabel}
              </SizableText>
              <SizableText
                size="$bodySmMedium"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={0}
              >
                {item.provider.liquidity}
              </SizableText>
            </XStack>
          ) : null;

          if (item.aprInfo?.button?.type === 'redeem') {
            return (
              <YStack ai="flex-end" gap="$0.5" minWidth={0}>
                <SizableText size="$bodyLgMedium" color="$textInfo">
                  {item.aprInfo.button.text?.text ||
                    intl.formatMessage({ id: ETranslations.defi_redeemable })}
                </SizableText>
                {mobileLiquidity}
                {mobileTvl}
              </YStack>
            );
          }
          return (
            <YStack ai="flex-end" gap="$0.5" minWidth={0}>
              <AprText
                hideSuffix={isTableLayout}
                asset={{
                  aprWithoutFee: item?.provider?.aprWithoutFee ?? '',
                  aprInfo: item?.aprInfo,
                  rewardUnit: item?.provider?.rewardUnit,
                }}
              />
              {mobileLiquidity}
              {mobileTvl}
            </YStack>
          );
        },
      },
    ];
  }, [intl, isTableLayout, isNativeTableLayout, isFixedRateCategory]);

  const shouldShowCategoryTabs =
    protocolCategoryCounts.simpleEarnCount > 0 &&
    protocolCategoryCounts.fixedRateCount > 0;

  const categoryTabs = useMemo(() => {
    if (!shouldShowCategoryTabs) {
      return null;
    }
    const tabItems = [
      {
        key: EProtocolCategory.SimpleEarn,
        label: intl.formatMessage({ id: ETranslations.defi_simple_earn }),
        count: protocolCategoryCounts.simpleEarnCount,
      },
      {
        key: EProtocolCategory.FixedRate,
        label: intl.formatMessage({ id: ETranslations.defi_fixed_rate }),
        count: protocolCategoryCounts.fixedRateCount,
      },
    ];
    return (
      <XStack px="$pagePadding" pb="$3" gap="$2">
        {tabItems.map((item) => {
          const isActive = selectedCategory === item.key;
          return (
            <XStack
              key={item.key}
              role="button"
              cursor="pointer"
              onPress={() => {
                setSelectedCategory(item.key);
              }}
              borderRadius="$full"
              px="$2.5"
              py="$1.5"
              bg={isActive ? '$bgStrong' : '$bgSubdued'}
              ai="center"
              gap="$1.5"
            >
              <SizableText size="$bodyMd" color="$text">
                {item.label}
              </SizableText>
              <Stack
                minWidth="$4"
                h="$4"
                px="$1"
                borderRadius="$full"
                bg={isActive ? '$bg' : '$bgApp'}
                ai="center"
                jc="center"
              >
                <SizableText size="$bodySmMedium" color="$textSubdued">
                  {item.count}
                </SizableText>
              </Stack>
            </XStack>
          );
        })}
      </XStack>
    );
  }, [
    intl,
    shouldShowCategoryTabs,
    protocolCategoryCounts.fixedRateCount,
    protocolCategoryCounts.simpleEarnCount,
    selectedCategory,
  ]);

  const content = useMemo(() => {
    let skeletonProtocolFlex = 1;
    if (isTableLayout) {
      skeletonProtocolFlex = isNativeTableLayout ? 5 : 2.5;
    }
    if (isLoading) {
      return (
        <YStack onLayout={platformEnv.isNative ? onListLayout : undefined}>
          {/* Table Header - Desktop only */}
          {isTableLayout ? (
            <ListItem mx="$0" px="$pagePadding">
              <XStack flex={isNativeTableLayout ? 5 : 2.5}>
                <Skeleton h="$3" w={80} />
              </XStack>
              <XStack flex={1} jc="flex-end">
                <Skeleton h="$3" w={60} />
              </XStack>
              <XStack flex={2} jc="flex-end">
                <Skeleton h="$3" w={40} />
              </XStack>
              {isNativeTableLayout && isFixedRateCategory ? (
                <XStack flex={2} jc="flex-end">
                  <Skeleton h="$3" w={40} />
                </XStack>
              ) : null}
              <XStack flex={2} jc="flex-end">
                <Skeleton h="$3" w={40} />
              </XStack>
            </ListItem>
          ) : null}

          {/* Table Rows */}
          {Array.from({ length: 3 }).map((_, index) => (
            <ListItem
              key={index}
              mx="$0"
              px="$pagePadding"
              ai={isTableLayout ? 'center' : 'flex-start'}
            >
              {/* Protocol column */}
              <XStack flex={skeletonProtocolFlex} ai="center" gap="$3">
                <Skeleton w="$10" h="$10" borderRadius="$2" />
                <YStack gap="$1" flex={1}>
                  <Skeleton h="$4" w="70%" />
                  <Skeleton h="$3" w="50%" />
                </YStack>
              </XStack>

              {isTableLayout ? (
                <>
                  {/* Network column */}
                  <XStack flex={1} jc="flex-end">
                    <Skeleton w="$6" h="$6" borderRadius="$full" />
                  </XStack>
                  {/* TVL column */}
                  <XStack flex={2} jc="flex-end">
                    <Skeleton h="$4" w={100} />
                  </XStack>
                  {isNativeTableLayout && isFixedRateCategory ? (
                    <XStack flex={2} jc="flex-end">
                      <Skeleton h="$4" w={80} />
                    </XStack>
                  ) : null}
                  {/* APR column */}
                  <XStack flex={2} jc="flex-end">
                    <Skeleton h="$4" w={80} />
                  </XStack>
                </>
              ) : (
                <YStack ai="flex-end">
                  <Skeleton h="$4" w={80} />
                </YStack>
              )}
            </ListItem>
          ))}
        </YStack>
      );
    }

    if (protocolData.length === 0 && otherStrategyProtocols.length === 0) {
      return (
        <YStack
          alignItems="center"
          flex={1}
          onLayout={platformEnv.isNative ? onListLayout : undefined}
        >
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

    return (
      <YStack onLayout={platformEnv.isNative ? onListLayout : undefined}>
        {!isDesktopLayout ? (
          <XStack
            px="$pagePadding"
            h="$8"
            py="$2"
            ai="center"
            jc="space-between"
            gap="$3"
          >
            <XStack flex={1} minWidth={0}>
              <NetworkFilterControl
                testID={EarnTestIDs.protocolNetworkFilter}
                variant="compact"
                availableNetworkIds={availableNetworkIds}
                selectedNetworkIds={selectedNetworkIds}
                networkAssetCounts={networkAssetCounts}
                onSelectionChange={setSelectedNetworkIds}
              />
            </XStack>
            {!isFixedRateCategory ? (
              <EarnMobileSortControl
                compact
                testID={EarnTestIDs.protocolSort}
                sortKey={sortKey}
                sortDirection={sortDirection}
                options={mobileSortOptions}
                getOptionTestID={(option) =>
                  EarnTestIDs.protocolSortOption(
                    option.value,
                    option.direction ?? 'desc',
                  )
                }
                onSortChange={handleSortChange}
              />
            ) : null}
          </XStack>
        ) : null}
        {categoryTabs}
        <TableList<IStakeProtocolListItem>
          key={selectedCategory}
          data={mobileProtocolData}
          columns={columns}
          withHeader={isTableLayout}
          tableLayout={platformEnv.isNative ? isTableLayout : undefined}
          sortKey={isTableLayout || isFixedRateCategory ? sortKey : undefined}
          sortDirection={
            isTableLayout || isFixedRateCategory ? sortDirection : undefined
          }
          onSortChange={
            isTableLayout || isFixedRateCategory ? handleSortChange : undefined
          }
          onPressRow={handleProtocolPress}
          enableDrillIn={isDesktopLayout}
          isLoading={isLoading}
          ListEmptyComponent={
            selectedNetworkIds.length > 0 &&
            visibleOtherStrategyProtocols.length === 0 ? (
              <Empty
                px="$pagePadding"
                icon="SearchOutline"
                title={intl.formatMessage({
                  id: ETranslations.global_search_no_results_title,
                })}
              />
            ) : undefined
          }
        />
        {visibleOtherStrategyProtocols.length > 0 ? (
          <YStack px="$pagePadding" pt="$2" pb="$4" gap="$2">
            <SizableText size="$bodyMd" color="$text" py="$2">
              {USD_AI_OTHER_STRATEGY_LABEL}
            </SizableText>
            {visibleOtherStrategyProtocols.map((item) => {
              const providerDisplayName =
                getEarnProviderDisplayName(item.provider.name) ||
                normalizeToEarnProvider(item.provider.name) ||
                item.provider.name;
              const showMobileTvl =
                !isTableLayout && isDisplayableMetricText(item.tvl?.text);
              return (
                <Stack
                  key={`${item.network.networkId}-${item.provider.name}-${item.provider.vault ?? ''}`}
                  testID={`earn-other-strategy-${item.provider.name.toLowerCase()}`}
                  role="button"
                  cursor="pointer"
                  bg="$bgSubdued"
                  hoverStyle={{ bg: '$bgHover' }}
                  pressStyle={{ bg: '$bgActive' }}
                  borderRadius="$3"
                  px="$3"
                  py="$1"
                  onPress={() => {
                    void handleOtherStrategyPress(item);
                  }}
                >
                  {isTableLayout ? (
                    <XStack minHeight={56} py="$1.5" gap="$3" ai="center">
                      <XStack flex={5} minWidth={0} ai="center" gap="$3">
                        <Token
                          size="sm"
                          borderRadius="$2"
                          tokenImageUri={item.provider.logoURI}
                        />
                        <YStack flex={1} minWidth={0} gap="$0.5">
                          <XStack ai="center" gap="$2" minWidth={0}>
                            <SizableText
                              size="$bodyLgMedium"
                              numberOfLines={1}
                              flexShrink={1}
                              minWidth={0}
                            >
                              {providerDisplayName}
                            </SizableText>
                            {item.provider.badges?.map((badge) => (
                              <Badge
                                my="auto"
                                key={badge.tag}
                                badgeType={badge.badgeType}
                                badgeSize="sm"
                                flexShrink={1}
                                minWidth={0}
                              >
                                <Badge.Text>{badge.tag}</Badge.Text>
                              </Badge>
                            ))}
                          </XStack>
                          <SizableText
                            size="$bodySm"
                            color="$textSubdued"
                            numberOfLines={1}
                          >
                            {USD_AI_OTHER_STRATEGY_SUBTITLE}
                          </SizableText>
                        </YStack>
                      </XStack>
                      <XStack flex={1} jc="flex-end" ai="center">
                        <NetworkAvatarGroup
                          networkIds={[item.network.networkId]}
                          size="$5"
                          variant="spread"
                          maxVisible={3}
                        />
                      </XStack>
                      <XStack flex={2} jc="flex-end" ai="center">
                        <SizableText size="$bodyLgMedium">
                          <EarnText size="$bodyLg" text={item.tvl} />
                        </SizableText>
                      </XStack>
                      <XStack flex={2} jc="flex-end" ai="center">
                        <AprText
                          hideSuffix
                          asset={{
                            aprWithoutFee: item.provider.aprWithoutFee ?? '',
                            aprInfo: item.aprInfo,
                            rewardUnit: item.provider.rewardUnit,
                          }}
                        />
                      </XStack>
                      {isDesktopLayout ? (
                        <XStack jc="flex-end" ai="center" pl="$2">
                          <Icon
                            name="ChevronRightSmallOutline"
                            size="$5"
                            color="$iconSubdued"
                          />
                        </XStack>
                      ) : null}
                    </XStack>
                  ) : (
                    <XStack py="$3" gap="$3" ai="center" jc="space-between">
                      <XStack flex={1} minWidth={0} ai="center" gap="$3">
                        <Token
                          size="md"
                          borderRadius="$2"
                          tokenImageUri={item.provider.logoURI}
                          showNetworkIcon
                          networkId={item.network.networkId}
                        />
                        <YStack flex={1} minWidth={0} gap="$0.5">
                          <XStack ai="center" gap="$2" minWidth={0}>
                            <SizableText
                              size="$bodyLgMedium"
                              numberOfLines={1}
                              flexShrink={1}
                              minWidth={0}
                            >
                              {providerDisplayName}
                            </SizableText>
                            {item.provider.badges?.map((badge) => (
                              <Badge
                                my="auto"
                                key={badge.tag}
                                badgeType={badge.badgeType}
                                badgeSize="sm"
                                flexShrink={1}
                                minWidth={0}
                              >
                                <Badge.Text>{badge.tag}</Badge.Text>
                              </Badge>
                            ))}
                          </XStack>
                          <SizableText
                            size="$bodySmMedium"
                            color="$textSubdued"
                            numberOfLines={1}
                          >
                            {USD_AI_OTHER_STRATEGY_SUBTITLE}
                          </SizableText>
                        </YStack>
                      </XStack>
                      <YStack ai="flex-end" gap="$0.5" flexShrink={0}>
                        <AprText
                          asset={{
                            aprWithoutFee: item.provider.aprWithoutFee ?? '',
                            aprInfo: item.aprInfo,
                            rewardUnit: item.provider.rewardUnit,
                          }}
                        />
                        {showMobileTvl ? (
                          <SizableText
                            size="$bodySm"
                            color="$textSubdued"
                            numberOfLines={1}
                          >
                            {`${item.tvl?.text ?? ''} ${intl.formatMessage({
                              id: ETranslations.earn_tvl,
                            })}`}
                          </SizableText>
                        ) : null}
                      </YStack>
                    </XStack>
                  )}
                </Stack>
              );
            })}
          </YStack>
        ) : null}
      </YStack>
    );
  }, [
    isLoading,
    protocolData,
    otherStrategyProtocols.length,
    mobileProtocolData,
    visibleOtherStrategyProtocols,
    categoryTabs,
    sortKey,
    sortDirection,
    handleSortChange,
    columns,
    selectedCategory,
    handleProtocolPress,
    handleOtherStrategyPress,
    isDesktopLayout,
    isTableLayout,
    isNativeTableLayout,
    onListLayout,
    isFixedRateCategory,
    intl,
    fetchProtocolData,
    availableNetworkIds,
    selectedNetworkIds,
    networkAssetCounts,
    mobileSortOptions,
  ]);

  const tabBarHeight = useScrollContentTabBarOffset();

  return (
    <EarnPageContainer
      sceneName={EAccountSelectorSceneName.home}
      tabRoute={ETabRoutes.Earn}
      pageTitle={customHeaderLeft}
      customHeaderRightItems={platformEnv.isNative ? <></> : undefined}
      contentContainerStyle={{
        pb: tabBarHeight,
      }}
      breadcrumbProps={{
        items: [
          {
            label: intl.formatMessage({ id: ETranslations.global_earn }),
            onClick: () => {
              void EarnNavigation.popToEarnHome(navigation);
            },
          },
          {
            label:
              symbol ||
              intl.formatMessage({
                id: ETranslations.earn_symbol_staking_provider,
              }),
          },
        ],
      }}
      showBackButton
      showBodyTitle
    >
      {content}
    </EarnPageContainer>
  );
}

export default function EarnProtocols(props: { route: IRouteProps }) {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <DiscoveryBrowserProviderMirror>
        <BasicEarnProtocols {...props} />
      </DiscoveryBrowserProviderMirror>
    </AccountSelectorProviderMirror>
  );
}
