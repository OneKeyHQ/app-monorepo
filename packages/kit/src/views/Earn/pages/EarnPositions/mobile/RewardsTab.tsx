import { memo, useMemo } from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';
import type {
  IEarnRewardsPortfolioResponse,
  IEarnRewardsPortfolioStage,
} from '@onekeyhq/shared/types/staking';

import { EarnAccountMarketsError } from '../../../components/desktopHome/EarnAccountMarketsError';
import { ANIMATE_ONLY_BG_COLOR } from '../../../components/desktopHome/earnDesktopColorEase';
import { buildKeyboardPressProps } from '../../../components/desktopHome/earnDesktopPressable';

import { useGroupExpansion } from './GroupRow';
import { mergeRewardGroups } from './myPortfolio.utils';
import { PortfolioListEmpty } from './PortfolioEmptyRows';
import { RewardsClaimableList } from './RewardsClaimableList';
import { RewardsLedgerList } from './RewardsLedgerList';
import { RewardsPendingList } from './RewardsPendingList';

import type { IEarnPositionRewardGroup } from './earnPositionModel';

// One empty list, so what is worked out from the stage's groups holds still
const NO_LEDGER_GROUPS: IEarnRewardsPortfolioResponse['groups'] = [];

export const REWARDS_STAGES: IEarnRewardsPortfolioStage[] = [
  'claimable',
  'pending',
  'distributed',
];

const EMPTY_TITLE_BY_STAGE: Record<IEarnRewardsPortfolioStage, ETranslations> =
  {
    claimable: ETranslations.earn_portfolio_claimable_rewards_empty__title,
    pending: ETranslations.earn_portfolio_pending_rewards_empty__title,
    distributed: ETranslations.earn_portfolio_distributed_rewards_empty__title,
  };

/**
 * The stage chips (figma 29180-109152), styled as the DeFi home's filter
 * pills: each on a surface that lightens on hover, the chosen one a step
 * lighter still.
 */
function StagePills({
  value,
  labels,
  onChange,
}: {
  value: IEarnRewardsPortfolioStage;
  labels: Record<IEarnRewardsPortfolioStage, string>;
  onChange: (stage: IEarnRewardsPortfolioStage) => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <XStack px="$5" pt="$3" gap="$2" testID="earn-my-portfolio-stages">
      {REWARDS_STAGES.map((stage) => {
        const selected = stage === value;
        const select = () => onChange(stage);
        return (
          <Stack
            key={stage}
            role="button"
            aria-pressed={selected}
            px="$3"
            h="$8"
            jc="center"
            borderRadius="$full"
            bg={selected ? '$bgActive' : '$bgSubdued'}
            hoverStyle={selected ? undefined : { bg: '$bgHover' }}
            pressStyle={{ bg: '$bgActive' }}
            transition={reduceMotion ? undefined : 'quick'}
            animateOnly={ANIMATE_ONLY_BG_COLOR}
            cursor="pointer"
            userSelect="none"
            onPress={select}
            testID={`earn-my-portfolio-stage-${stage}`}
            {...buildKeyboardPressProps(select, 2)}
          >
            <SizableText
              size="$bodyMdMedium"
              color={selected ? '$text' : '$textSubdued'}
              numberOfLines={1}
            >
              {labels[stage]}
            </SizableText>
          </Stack>
        );
      })}
    </XStack>
  );
}

function BasicRewardsTab({
  stage,
  onStageChange,
  rewards,
  isLoading,
  isLoadingMore = false,
  isLedgerUnavailable = false,
  isPositionsUnavailable = false,
  isPositionsLoading = false,
  onRetryLedger,
  onRetryPositions,
  claimableGroups,
  pendingGroups,
  positions,
  networkFilter,
}: {
  stage: IEarnRewardsPortfolioStage;
  onStageChange: (stage: IEarnRewardsPortfolioStage) => void;
  rewards: IEarnRewardsPortfolioResponse | undefined;
  isLoading: boolean;
  /** a further ledger page is on its way; shown as a footer spinner */
  isLoadingMore?: boolean;
  isLedgerUnavailable?: boolean;
  isPositionsUnavailable?: boolean;
  isPositionsLoading?: boolean;
  onRetryLedger: () => Promise<void>;
  /**
   * Reads the positions again, where the page has no failure line of its own
   * (some protocols loaded, so its refresh sits beside Net Worth). Claimable
   * and Pending then say so themselves when they have nothing to list: a
   * source that failed is no empty list, and a blank tab says nothing at all
   * (QA 045)
   */
  onRetryPositions?: () => Promise<void>;
  /** the positions' claimable rewards, one group per protocol per network */
  claimableGroups: IEarnPositionRewardGroup[];
  /** the positions' rewards the server marked pending, grouped the same way */
  pendingGroups: IEarnPositionRewardGroup[];
  /** every position the page holds; names networks and vaults for the ledger rows */
  positions: IEarnPortfolioPosition[];
  /** the page's network chip; sits under the stage pills on this tab, unless the wide layout's tab row holds it */
  networkFilter: React.ReactNode;
}) {
  const intl = useIntl();
  const expansion = useGroupExpansion();
  const labels: Record<IEarnRewardsPortfolioStage, string> = {
    claimable: intl.formatMessage({ id: ETranslations.earn_claimable }),
    pending: intl.formatMessage({ id: ETranslations.global_pending }),
    // "Distributed": referral shares the exact status word; a dedicated earn
    // key is on the OK-61377 i18n list.
    distributed: intl.formatMessage({ id: ETranslations.referral_distributed }),
  };
  // The response in hand may still be the previous stage's while the new one
  // loads; showing it as empty flashed the empty state on every switch. The
  // hook's loading flag lands a render after the stage changes, so a response
  // of another stage is itself the signal that the new one is on its way.
  const isStageLoaded = Boolean(rewards && rewards.stage === stage);
  const groups =
    rewards && rewards.stage === stage ? rewards.groups : NO_LEDGER_GROUPS;
  const usesPositions = stage !== 'distributed';
  const isStageLoading =
    (!isStageLoaded && (isLoading || Boolean(rewards))) ||
    (usesPositions && isPositionsLoading);
  const isUnavailable =
    isLedgerUnavailable || (usesPositions && isPositionsUnavailable);
  const emptyTitle = intl.formatMessage({ id: EMPTY_TITLE_BY_STAGE[stage] });
  const positionGroups =
    stage === 'claimable' ? claimableGroups : pendingGroups;
  const hasNothingToList = useMemo(
    () =>
      mergeRewardGroups({ positionGroups, ledgerGroups: groups }).length === 0,
    [groups, positionGroups],
  );
  const saysPositionsFailed = Boolean(
    onRetryPositions &&
    usesPositions &&
    isPositionsUnavailable &&
    !isLedgerUnavailable &&
    !isStageLoading &&
    hasNothingToList,
  );

  let content: React.ReactNode;
  if (stage === 'claimable') {
    content = (
      <RewardsClaimableList
        positionGroups={claimableGroups}
        positions={positions}
        ledgerGroups={groups}
        isLoading={isStageLoading}
        isUnavailable={isUnavailable}
        emptyTitle={emptyTitle}
      />
    );
  } else if (stage === 'pending') {
    content = (
      <RewardsPendingList
        positionGroups={pendingGroups}
        ledgerGroups={groups}
        isLoading={isStageLoading}
        isUnavailable={isUnavailable}
        emptyTitle={emptyTitle}
        expansion={expansion}
      />
    );
  } else if (isStageLoading) {
    content = (
      <Stack ai="center" py="$8">
        <Spinner size="large" />
      </Stack>
    );
  } else if (groups.length === 0 && isUnavailable) {
    content = null;
  } else if (groups.length === 0) {
    // Paid with nothing in it (P156)
    content = <PortfolioListEmpty title={emptyTitle} />;
  } else {
    content = <RewardsLedgerList groups={groups} expansion={expansion} />;
  }

  return (
    <YStack gap="$4" pb="$2">
      <YStack gap="$3">
        <StagePills value={stage} labels={labels} onChange={onStageChange} />
        {networkFilter ? (
          <Stack px="$5" ai="flex-start">
            {networkFilter}
          </Stack>
        ) : null}
      </YStack>
      {/* In line with the stage pills above them */}
      {isLedgerUnavailable ? (
        <Stack px="$5">
          <EarnAccountMarketsError
            onRetry={onRetryLedger}
            testID="earn-rewards-retry"
          />
        </Stack>
      ) : null}
      {saysPositionsFailed && onRetryPositions ? (
        <Stack px="$5">
          <EarnAccountMarketsError
            onRetry={onRetryPositions}
            testID="earn-rewards-positions-retry"
          />
        </Stack>
      ) : null}
      {content}
      {isLoadingMore ? (
        <Stack ai="center" py="$4">
          <Spinner size="small" />
        </Stack>
      ) : null}
    </YStack>
  );
}

// Kept mounted while hidden on web; re-renders only when its own data changes
export const RewardsTab = memo(BasicRewardsTab);
