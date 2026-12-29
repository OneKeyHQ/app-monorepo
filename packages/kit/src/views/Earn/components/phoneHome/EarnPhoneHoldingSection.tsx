import { useIntl } from 'react-intl';

import { SizableText, Skeleton, XStack, YStack } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';

import {
  EarnDesktopHoldCard,
  EarnDesktopHoldCardSkeleton,
  OfferRate,
} from '../desktopHome/EarnDesktopHoldCard';
import { findGuideEntryRowKey } from '../desktopHome/earnGuide.utils';
import { renderEarnBonusMark } from '../desktopHome/renderEarnBonusMark';
import { EarnPhoneSectionTitle } from '../EarnPhoneSectionTitle';
import { EarnGuidePulse } from '../phoneGuide/EarnGuidePulse';
import { EarnGuideEntryCard } from '../phoneGuide/EarnPhoneGuideCard';

import type {
  IEarnDesktopHoldRow,
  IEarnDesktopOfferRow,
} from '../desktopHome/earnDesktopHome.utils';
import type { IEarnGuideHome } from '../desktopHome/useEarnGuideHome';

/** What the section under the banner shows */
export type IEarnPhoneHoldingSectionMode = 'holdings' | 'trending' | 'none';

const TRENDING_SKELETON_ROWS = [0, 1, 2];
const GUIDE_ROW_RING = { x: -8, y: -4 };

// A trending token on one network, in the holdings' row shape: its chain on
// the logo, the best rate there with its unit
function TrendingRow({
  row,
  onPress,
}: {
  row: IEarnDesktopOfferRow;
  onPress: (row: IEarnDesktopOfferRow) => void;
}) {
  const [best] = row.offers;
  const badges =
    best?.kind === 'protocol' ? best.item.provider.badges : undefined;
  return (
    <XStack
      testID={`earn-phone-trending-${row.networkId}-${row.asset.symbol}`}
      role="button"
      ai="center"
      gap="$3"
      minHeight="$14"
      userSelect="none"
      pressStyle={{ opacity: 0.5 }}
      onPress={() => onPress(row)}
    >
      <Token
        size="lg"
        tokenImageUri={row.asset.logoURI}
        symbol={row.asset.symbol}
        networkId={row.networkId}
        showNetworkIcon
        showNetworkIconBorder
      />
      <XStack flex={1} ai="center" gap="$2" minWidth={0}>
        <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
          {earnUtils.getDisplaySymbol(row.asset)}
        </SizableText>
        {renderEarnBonusMark(badges)}
      </XStack>
      {best ? <OfferRate offer={best} showsUnit /> : null}
    </XStack>
  );
}

/**
 * Under the banner: Earns on your holding, the wallet's tokens Earn takes;
 * for an account with no position, Trending tokens in the same row shape,
 * whatever the wallet holds, each opening the Earn panel. The first deposit
 * brings the holdings back. The guide's entry card stands over the USDC row
 * (P456, P463); the Earn tab's list has no guide (P467)
 */
export function EarnPhoneHoldingSection({
  mode,
  isHoldLoading,
  holdRows,
  onOpenHoldRow,
  trendingRows,
  isTrendingLoading,
  onOpenTrendingRow,
  guide,
}: {
  mode: IEarnPhoneHoldingSectionMode;
  isHoldLoading: boolean;
  holdRows: IEarnDesktopHoldRow[];
  onOpenHoldRow: (row: IEarnDesktopHoldRow) => void;
  trendingRows: IEarnDesktopOfferRow[];
  isTrendingLoading: boolean;
  onOpenTrendingRow: (row: IEarnDesktopOfferRow) => void;
  guide?: IEarnGuideHome;
}) {
  const intl = useIntl();
  const renderGuideEntry = (isPointed: boolean) =>
    guide?.entry ? (
      <EarnGuideEntryCard
        hasWallet={guide.entry === 'wallet'}
        arrow={isPointed ? 'down' : undefined}
        fill
        onEarn={guide.onEarn}
        onConnectWallet={guide.onConnectWallet}
        onClose={guide.onFold}
      />
    ) : null;
  // No Trending row to stand over: the entry card on its own
  const looseGuideEntry = guide?.entry ? (
    <YStack px="$pagePadding">{renderGuideEntry(false)}</YStack>
  ) : null;
  if (mode === 'holdings') {
    if (looseGuideEntry && !isHoldLoading) {
      return (
        <YStack gap="$3">
          {looseGuideEntry}
          <EarnDesktopHoldCard
            variant="phone"
            rows={holdRows}
            onOpenRow={onOpenHoldRow}
          />
        </YStack>
      );
    }
    return isHoldLoading ? (
      <EarnDesktopHoldCardSkeleton variant="phone" />
    ) : (
      // The phone design draws no page of all holdings (PHONE-BUILD-PLAN
      // Phase 4), so the title opens nothing; the held tokens are in the
      // Earn tab too
      <EarnDesktopHoldCard
        variant="phone"
        rows={holdRows}
        onOpenRow={onOpenHoldRow}
      />
    );
  }
  if (mode === 'none' || (!isTrendingLoading && !trendingRows.length)) {
    return looseGuideEntry;
  }
  const guideRowKey = guide?.entry
    ? findGuideEntryRowKey(trendingRows)
    : undefined;
  const onPressGuideRow = guide?.entry === 'wallet' ? guide.onEarn : undefined;
  return (
    <YStack testID="earn-phone-trending" gap="$3">
      <EarnPhoneSectionTitle
        title={intl.formatMessage({ id: ETranslations.trending_tokens__title })}
        testID="earn-phone-trending-title"
      />
      <YStack gap="$2" px="$pagePadding">
        {trendingRows.length && guide?.entry && !guideRowKey
          ? renderGuideEntry(false)
          : null}
        {trendingRows.length
          ? trendingRows.map((row) =>
              row.key === guideRowKey ? (
                <YStack key={row.key} gap="$2">
                  {renderGuideEntry(true)}
                  <EarnGuidePulse
                    isActive
                    ringInset={GUIDE_ROW_RING}
                    testID="earn-guide-entry-ring"
                  >
                    <TrendingRow
                      row={row}
                      onPress={onPressGuideRow ?? onOpenTrendingRow}
                    />
                  </EarnGuidePulse>
                </YStack>
              ) : (
                <TrendingRow
                  key={row.key}
                  row={row}
                  onPress={onOpenTrendingRow}
                />
              ),
            )
          : TRENDING_SKELETON_ROWS.map((index) => (
              <XStack key={index} ai="center" gap="$3" minHeight="$14">
                <Skeleton w="$10" h="$10" radius="round" />
                <YStack flex={1}>
                  <Skeleton w={96} h={16} borderRadius="$2" />
                </YStack>
                <Skeleton w={72} h={16} borderRadius="$2" />
              </XStack>
            ))}
      </YStack>
    </YStack>
  );
}
