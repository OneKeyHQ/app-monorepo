import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Icon,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  useEarnAtom,
  useEarnLoadingStatesAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';

import { EarnNavigation } from '../earnUtils';
import { useNavigateToEarnAsset } from '../hooks/useNavigateToEarnAsset';
import { EarnTestIDs } from '../testIDs';
import { mergeSimpleEarnWithStakingAssets } from '../utils/availableAssetsUtils';

import { AprText } from './AprText';
import { buildEarnHomeFlatSections } from './earnCategoryTabs';
import { EARN_LIST_ROW_GAP, EARN_SECTION_GAP } from './earnListRhythm';

const MAX_INLINE_ASSETS = 4;
function AvailableAssetsSectionSkeleton() {
  return (
    // Heading-to-rows and row-to-row use the same two gaps as the loaded
    // section, so the skeleton swap does not shift the list (OK-59904)
    <YStack gap="$3">
      <Skeleton width={120} height={28} borderRadius="$2" />
      <YStack gap={EARN_LIST_ROW_GAP}>
        {Array.from({ length: 3 }).map((_, index) => (
          <XStack key={index} px="$1" py="$2" ai="center" gap="$3">
            <Skeleton width="$8" height="$8" radius="round" />
            <Skeleton width={64} height={24} borderRadius="$2" />
            <YStack flex={1} />
            <Skeleton width={88} height={24} borderRadius="$2" />
          </XStack>
        ))}
      </YStack>
    </YStack>
  );
}

// Exported so the Tokens home (EarnTokens, OK-58505) reuses the same row rendering
export function AvailableAssetItem({
  asset,
  categoryType,
  tvlValue,
  tvlLabel,
  testID,
  onPress,
}: {
  asset: IEarnAvailableAsset;
  categoryType: EAvailableAssetsTypeEnum;
  /** Walkthrough r3: summed provider TVL rendered under APY (Tokens home) */
  tvlValue?: number;
  tvlLabel?: string;
  testID: string;
  onPress: () => void;
}) {
  const showLiquidity =
    categoryType === EAvailableAssetsTypeEnum.FixedRate &&
    Boolean(asset.liquidity);
  const showTvl =
    !showLiquidity && typeof tvlValue === 'number' && tvlValue > 0;

  return (
    <ListItem
      testID={testID}
      userSelect="none"
      onPress={onPress}
      renderAvatar={
        <Token
          size="md"
          tokenImageUri={asset.logoURI}
          symbol={earnUtils.getDisplaySymbol(asset)}
          borderRadius="$full"
        />
      }
    >
      <ListItem.Text
        flex={1}
        primary={
          <XStack gap="$2" ai="center" minWidth={0}>
            <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
              {earnUtils.getDisplaySymbol(asset)}
            </SizableText>
            <XStack gap="$1">
              {asset.badges?.map((badge) => (
                <Badge
                  key={badge.tag}
                  badgeType={badge.badgeType}
                  badgeSize="sm"
                  userSelect="none"
                >
                  <Badge.Text>{badge.tag}</Badge.Text>
                </Badge>
              ))}
            </XStack>
          </XStack>
        }
      />
      {/* Fixed rate: right side uses APY/APR as title and the liquidity amount
          as subtitle (OK-58879). The "Total liquidity" caption was dropped:
          the label wrapped in longer locales and the column reads fine as a
          bare amount. */}
      {/* No flex here (OK-59904): ListItem.Text above already claims flex={1},
          so a second flex={1} splits the row in half and wraps long APR ranges
          such as "14.33% - 17.38% APR". The column sizes to its content. */}
      <YStack ai="flex-end" jc="center" gap="$0.5">
        <AprText asset={asset} />
        {showLiquidity ? (
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {asset.liquidity}
          </SizableText>
        ) : null}
        {showTvl ? (
          <XStack ai="center" gap="$1">
            <NumberSizeableText
              size="$bodySm"
              color="$textSubdued"
              formatter="marketCap"
              formatterOptions={{ currency: '$' }}
            >
              {tvlValue}
            </NumberSizeableText>
            {tvlLabel ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {tvlLabel}
              </SizableText>
            ) : null}
          </XStack>
        ) : null}
      </YStack>
    </ListItem>
  );
}

function AvailableAssetsFlatListComponent({
  namesLiquidity = false,
}: {
  // The DeFi home at a phone's width on web: Fixed Income's title names
  // the rows' second figure. The phone apps keep the title bare
  namesLiquidity?: boolean;
}) {
  const intl = useIntl();
  const [{ availableAssetsByType = {} }] = useEarnAtom();
  const [loadingStates] = useEarnLoadingStatesAtom();
  const navigateToAsset = useNavigateToEarnAsset();
  const navigation = useAppNavigation();
  const sections = useMemo(() => buildEarnHomeFlatSections(intl), [intl]);
  // Staked assets are merged into the Trending tokens section instead of
  // having their own section (OK-58506). De-dup by symbol: for a duplicated
  // symbol the SimpleEarn list wins.
  const sectionAssetsByType = useMemo(() => {
    // Trending used to subtract every symbol present in the fixed-rate dataset
    // (OK-58879), on the assumption that fixed rate uses distinct PT-only
    // symbols. It does not: the server stores a Pendle protocol under its
    // *underlying* asset symbol (the PT symbol lives in vaultName), so that
    // subtraction dropped tokens like USDe from Trending even though their
    // simple-earn / staking offering still exists. Same defect OK-59338 fixed
    // on the Tokens page; keeping it here also made the home section show
    // strictly less than the page it links to (PR 12791 review P2).
    // A dual-product symbol legitimately appears in both sections — they link
    // to different pages and show different yields.
    const merged: typeof availableAssetsByType = {
      ...availableAssetsByType,
      [EAvailableAssetsTypeEnum.SimpleEarn]: mergeSimpleEarnWithStakingAssets(
        availableAssetsByType[EAvailableAssetsTypeEnum.SimpleEarn] ?? [],
        availableAssetsByType[EAvailableAssetsTypeEnum.Staking] ?? [],
      ),
    };
    return merged;
  }, [availableAssetsByType]);
  const handleAssetPress = useCallback(
    (asset: IEarnAvailableAsset, categoryType: EAvailableAssetsTypeEnum) => {
      void navigateToAsset(asset, categoryType);
    },
    [navigateToAsset],
  );

  const handleOpenSection = useCallback(
    (categoryType: EAvailableAssetsTypeEnum) => {
      // Section taps open standalone pages instead of a Dialog (OK-58508);
      // fixed rate has its own list page (OK-58879)
      if (categoryType === EAvailableAssetsTypeEnum.FixedRate) {
        EarnNavigation.pushToEarnFixedRateTokens(navigation);
        return;
      }
      EarnNavigation.pushToEarnTokens(navigation);
    },
    [navigation],
  );

  return (
    // Same gap as the home section container so trending / fixed rate keep the
    // rhythm of their siblings (OK-59904)
    <YStack gap={EARN_SECTION_GAP}>
      {sections.map(({ type, title }) => {
        const assets = sectionAssetsByType[type] ?? [];
        const isLoading =
          loadingStates[`availableAssets-${type}`] && assets.length === 0;

        if (isLoading) {
          return (
            <YStack key={type} px="$pagePadding">
              <AvailableAssetsSectionSkeleton />
            </YStack>
          );
        }

        if (assets.length === 0) {
          return null;
        }

        return (
          <YStack key={type} gap="$3">
            <XStack
              testID={EarnTestIDs.flatAssetCategoryEntry(type)}
              role="button"
              minHeight="$12"
              px="$pagePadding"
              py="$1"
              ai="center"
              // Chevron hugs the title text instead of right-aligning (OK-58507)
              gap="$1"
              cursor="pointer"
              userSelect="none"
              pressStyle={{ opacity: 0.5 }}
              onPress={() => handleOpenSection(type)}
            >
              <SizableText size="$headingLg" pointerEvents="none">
                {title}
              </SizableText>
              <Icon
                name="ChevronRightSmallOutline"
                size="$5"
                color="$iconSubdued"
                pointerEvents="none"
              />
              {/* The rows' second figure named once, where the Loans
                  section under it names its own: the rows keep the bare
                  amount (a caption on each wrapped in longer locales) */}
              {namesLiquidity &&
              type === EAvailableAssetsTypeEnum.FixedRate &&
              assets
                .slice(0, MAX_INLINE_ASSETS)
                .some((asset) => asset.liquidity) ? (
                <Stack flex={1} ai="flex-end" pointerEvents="none">
                  <SizableText
                    testID="earn-fixed-income-liquidity-label"
                    size="$bodySm"
                    color="$textSubdued"
                    numberOfLines={1}
                  >
                    {intl.formatMessage({ id: ETranslations.global_liquidity })}
                  </SizableText>
                </Stack>
              ) : null}
            </XStack>
            <YStack gap={EARN_LIST_ROW_GAP}>
              {assets.slice(0, MAX_INLINE_ASSETS).map((asset) => (
                <AvailableAssetItem
                  key={`${type}-${asset.symbol}`}
                  asset={asset}
                  categoryType={type}
                  testID={EarnTestIDs.flatAssetItem(type, asset.symbol)}
                  onPress={() => handleAssetPress(asset, type)}
                />
              ))}
            </YStack>
          </YStack>
        );
      })}
    </YStack>
  );
}

export const AvailableAssetsFlatList = memo(AvailableAssetsFlatListComponent);
