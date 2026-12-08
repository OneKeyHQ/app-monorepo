import { useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Empty,
  SizableText,
  Spinner,
  Stack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { ProtocolValueCell } from '@onekeyhq/kit/src/components/DeFi/ProtocolValueCell';
import { isProtocolAssetValueUnavailable } from '@onekeyhq/kit/src/components/DeFi/protocolValueUtils';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';
import type { IEarnRewardsPortfolioGroup } from '@onekeyhq/shared/types/staking';

import { WrappedActionButton } from '../../../components/PortfolioTabContent';
import { EarnTestIDs } from '../../../testIDs';
import {
  buildPortfolioClaimSymbolMap,
  getPortfolioProtocolIdentityKey,
  resolveUniquePortfolioClaimSourceIdentity,
} from '../../../utils/portfolioClaimUtils';

import {
  ClaimableRewardRow,
  RewardTableHeader,
  rewardTableColumns,
} from './ClaimableRewardRow';
import { isCheckRow } from './earnPositionModel';
import { GroupRow, useGroupExpansion } from './GroupRow';
import {
  buildClaimSourceCandidates,
  buildNetworkInfoMap,
  hasPositionDetailPage,
  mergeRewardGroups,
  toLedgerClaimAsset,
  toPositionRewardClaim,
} from './myPortfolio.utils';
import { usePortfolioTableLayout } from './portfolioTableLayout';

import type { IEarnPositionCardHandlers } from './EarnPositionCard';
import type {
  IEarnPositionRewardGroup,
  IEarnPositionRewardRow,
} from './earnPositionModel';
import type { IRewardsStageGroup } from './myPortfolio.utils';

/** The phone's box around a group's reward rows; the wide layout's card is that frame already. */
export const REWARD_ROWS_BOX_PROPS = {
  px: '$3',
  py: '$1',
  borderRadius: '$3',
  borderWidth: '$px',
  borderColor: '$borderSubdued',
  bg: '$bg',
} as const;

/**
 * The group's figure: fiat the way the protocol rows read, the token amount
 * only when nothing priced it, and "–" while every row's amount is unknown
 * (Lista's, until Check) rather than a total of nothing.
 */
export function RewardsGroupTotal({ group }: { group: IRewardsStageGroup }) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  // The wide layout's card header reads its figure at the name's size
  const size = usePortfolioTableLayout() ? '$headingLg' : '$bodyLgMedium';
  const isUnknown =
    group.ledgerItems.length === 0 &&
    group.positionRows.length > 0 &&
    group.positionRows.every((row) => isCheckRow(row.asset));
  if (isUnknown) {
    return (
      <SizableText size={size} color="$textSubdued">
        –
      </SizableText>
    );
  }
  if (group.amountOnly) {
    return (
      <NumberSizeableTextWrapper
        hideValue={Boolean(platformEnv.isDesktop)}
        size={size}
        formatter="balance"
        formatterOptions={{ tokenSymbol: group.amountOnly.symbol }}
        numberOfLines={1}
      >
        {group.amountOnly.amount}
      </NumberSizeableTextWrapper>
    );
  }
  return (
    <ProtocolValueCell
      value={group.value.value}
      currencySymbol={currencyInfo.symbol}
      priceUnavailableLabel={intl.formatMessage({
        id: ETranslations.wallet_price_unavailable,
      })}
      isUnavailable={!group.value.hasAvailableValue}
      size={size}
      textAlign="right"
      numberOfLines={1}
    />
  );
}

/** Whether a reward row has its action: its claim, or the way to its detail page */
function hasPositionRewardAction(
  row: IEarnPositionRewardRow,
  canManage: boolean,
): boolean {
  if (row.position.isReadOnly) return false;
  const { source, action } = row.position;
  if (row.asset.claim) {
    return true;
  }
  const opensDetail = action?.kind === 'manage' || action?.kind === 'unstake';
  return opensDetail && canManage && hasPositionDetailPage(source);
}

/**
 * The row's action: the claim the server attached to the reward, or Lista's
 * Check, run by the button the wide layout runs on that row (enabled or
 * not, as sent; the button carries its own label). A reward without a claim
 * of its own is collected on the detail page, so the way there stays on the
 * row.
 */
function PositionRewardAction({
  row,
  onManage,
}: { row: IEarnPositionRewardRow } & IEarnPositionCardHandlers) {
  const intl = useIntl();
  const { position, asset } = row;
  const { source, action } = position;
  if (asset.claim) {
    const claim = toPositionRewardClaim(source, {
      ...asset,
      claim: asset.claim,
    });
    return (
      <WrappedActionButton
        asset={claim.asset}
        reward={claim.reward}
        rewardSymbol={claim.rewardSymbol}
        // A button in the wide layout too: every row action reads the same
        isAlwaysButton
      />
    );
  }
  const opensDetail = action?.kind === 'manage' || action?.kind === 'unstake';
  if (!opensDetail || !onManage || !hasPositionDetailPage(source)) {
    return null;
  }
  return (
    <Button
      testID={EarnTestIDs.portfolioRewardManageButton}
      size="small"
      variant="secondary"
      onPress={() => onManage(action.target)}
    >
      {intl.formatMessage({ id: ETranslations.global_manage })}
    </Button>
  );
}

/**
 * Claimable (figma 30490-21537; product: split by what the user has to do,
 * not by where the reward comes from): every reward the user claims by hand
 * that the header also counts, one row each with its own Claim, under one
 * group per protocol per network —
 *   - the positions' rewards, claimed through the claim the server attached
 *     to the row;
 *   - Campaign / airdrop rows from the ledger, claimed through the ledger's
 *     own button, because some of those rows cannot resolve to a detail
 *     page at all.
 * Claimable principal is a position of its own on DeFi Assets, never here.
 */
export function RewardsClaimableList({
  positionGroups,
  positions,
  ledgerGroups,
  isLoading = false,
  isUnavailable = false,
  emptyTitle,
  onManage,
}: {
  positionGroups: IEarnPositionRewardGroup[];
  positions: IEarnPortfolioPosition[];
  ledgerGroups: IEarnRewardsPortfolioGroup[];
  /** the ledger part is still on its way: no empty state yet */
  isLoading?: boolean;
  isUnavailable?: boolean;
  emptyTitle: string;
} & IEarnPositionCardHandlers) {
  const expansion = useGroupExpansion();
  const isTableLayout = usePortfolioTableLayout();
  // A ledger amount comes formatted from the server: hidden as a whole.
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const candidates = useMemo(
    () => buildClaimSourceCandidates(positions),
    [positions],
  );
  const networkInfoById = useMemo(
    () => buildNetworkInfoMap(positions),
    [positions],
  );
  const groups = useMemo(
    () => mergeRewardGroups({ positionGroups, ledgerGroups }),
    [positionGroups, ledgerGroups],
  );
  // The Earn products, to name a ledger reward's claim the way the home's
  // reward pills do: a reward its product names claims here too, even where
  // the account holds nothing in that vault (demo 10-29)
  const hasLedgerRows = ledgerGroups.length > 0;
  const { result: productClaimSymbols } = usePromiseResult(
    async () => {
      if (!hasLedgerRows) {
        return undefined;
      }
      return buildPortfolioClaimSymbolMap(
        await backgroundApiProxy.serviceStaking.getAvailableAssetsV2(),
      );
    },
    [hasLedgerRows],
    { initResult: undefined, undefinedResultIfError: true },
  );

  if (groups.length === 0) {
    if (isLoading) {
      return (
        <Stack ai="center" py="$8">
          <Spinner size="large" />
        </Stack>
      );
    }
    if (isUnavailable) return null;
    return <Empty illustration="BlockCoins" title={emptyTitle} />;
  }

  return (
    <YStack gap="$4">
      {groups.map((group) => {
        // Each ledger reward's claim, read before the table is laid out:
        // whether any row has an action sets its columns
        const ledgerRows = group.ledgerItems.map(
          ({ group: ledgerGroup, item }) => {
            const network = networkInfoById.get(ledgerGroup.networkId);
            const productMatch = productClaimSymbols?.get(
              getPortfolioProtocolIdentityKey({
                networkId: ledgerGroup.networkId,
                provider: ledgerGroup.provider,
                vault: item.vault,
              }),
            );
            const asset = toLedgerClaimAsset({
              group: ledgerGroup,
              item,
              networkName: network?.name ?? '',
              networkLogoURI: network?.logoURI ?? '',
              claimSymbol:
                productMatch?.status === 'matched'
                  ? productMatch.symbol
                  : undefined,
            });
            return {
              ledgerGroup,
              item,
              asset,
              reward: asset?.airdropAssets[0],
            };
          },
        );
        const columns = isTableLayout
          ? rewardTableColumns(
              group.positionRows.some((row) =>
                hasPositionRewardAction(row, Boolean(onManage)),
              ) || ledgerRows.some(({ asset, reward }) => asset && reward),
            )
          : undefined;
        return (
          <GroupRow
            key={group.key}
            name={group.name}
            logoURI={group.logoURI}
            networkId={group.networkId}
            expanded={expansion.isExpanded(group.key)}
            onToggle={() => expansion.toggle(group.key)}
            total={<RewardsGroupTotal group={group} />}
          >
            <YStack {...(isTableLayout ? {} : REWARD_ROWS_BOX_PROPS)}>
              {columns ? <RewardTableHeader columns={columns} /> : null}
              {group.positionRows.map((row) => {
                // Lista's reward is unknown until Check reveals it: the name
                // alone, as DeFi Assets reads it, and no value
                const isCheck = isCheckRow(row.asset);
                return (
                  <ClaimableRewardRow
                    key={row.key}
                    networkId={row.position.source.networkId}
                    logoURI={row.asset.meta?.logoUrl}
                    symbol={row.asset.symbol}
                    title={
                      isCheck ? (
                        row.asset.symbol
                      ) : (
                        <NumberSizeableTextWrapper
                          hideValue
                          size="$bodyMdMedium"
                          formatter="balance"
                          formatterOptions={{ tokenSymbol: row.asset.symbol }}
                          numberOfLines={1}
                        >
                          {row.asset.amount}
                        </NumberSizeableTextWrapper>
                      )
                    }
                    subtitle={row.position.name}
                    fiatValue={
                      isProtocolAssetValueUnavailable(row.asset) ||
                      !new BigNumber(row.asset.amount).gt(0)
                        ? undefined
                        : row.asset.value
                    }
                    isValueUnknown={isCheck}
                    action={
                      hasPositionRewardAction(row, Boolean(onManage)) ? (
                        <PositionRewardAction row={row} onManage={onManage} />
                      ) : null
                    }
                    columns={columns}
                  />
                );
              })}
              {ledgerRows.map(({ ledgerGroup, item, asset, reward }, index) => {
                return (
                  <ClaimableRewardRow
                    key={`${item.token.info.symbol}-${item.vault ?? ''}-${index}`}
                    columns={columns}
                    networkId={ledgerGroup.networkId}
                    logoURI={item.token.info.logoURI}
                    symbol={item.token.info.symbol}
                    title={
                      <EarnText
                        text={hideValue ? { text: '****' } : item.title}
                        size="$bodyMdMedium"
                        numberOfLines={1}
                      />
                    }
                    subtitle={
                      item.description ? (
                        <EarnText
                          text={item.description}
                          size={isTableLayout ? '$bodyMd' : '$bodySm'}
                          color="$textSubdued"
                          numberOfLines={1}
                        />
                      ) : undefined
                    }
                    fiatValue={item.fiatValue || undefined}
                    action={
                      asset && reward ? (
                        <WrappedActionButton
                          asset={asset}
                          reward={reward}
                          claimSourceIdentity={resolveUniquePortfolioClaimSourceIdentity(
                            {
                              networkId: ledgerGroup.networkId,
                              providerName: ledgerGroup.provider,
                              vault: item.vault,
                              candidates,
                            },
                          )}
                          rewardSymbol={item.token.info.symbol}
                          isAlwaysButton
                        />
                      ) : null
                    }
                  />
                );
              })}
            </YStack>
          </GroupRow>
        );
      })}
    </YStack>
  );
}
