import { memo, useMemo } from 'react';

import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  DashText,
  DebugRenderTracker,
  IconButton,
  SizableText,
  Skeleton,
  Tooltip,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { openHyperLiquidExplorerUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import {
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountMmrAtom,
  usePerpsActiveAccountSummaryAtom,
  usePerpsComputedAccountValueAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { useIsPerpsAccountSelectionResolved } from '../../../hooks/usePerpsAccountScopedCacheAddress';
import { usePerpsAccountSummaryLabels } from '../../../hooks/usePerpsAccountSummaryLabels';
import { useShowDepositWithdrawModal } from '../../../hooks/useShowDepositWithdrawModal';
import { useShowPortfolio } from '../../../hooks/useShowPortfolio';
import { PerpTestIDs } from '../../../testIDs';
import { getPortfolioTitle } from '../../Portfolio/PerpPortfolioModal';
import { PerpsAccountNumberValue } from '../components/PerpsAccountNumberValue';
import { PerpsMarginRatioGauge } from '../components/PerpsMarginRatioGauge';
import { showMarginRatioRiskDialog } from '../modals/MarginRatioRiskDialog';

export const PerpAccountPanelTitle = memo(function PerpAccountPanelTitle() {
  const intl = useIntl();
  const { title } = usePerpsAccountSummaryLabels();
  return (
    <SizableText size="$bodyMdMedium">
      {intl.formatMessage({ id: title })}
    </SizableText>
  );
});

export function PerpAccountDebugInfo() {
  const [accountSummary] = usePerpsActiveAccountSummaryAtom();
  const [perpsSelectedAccount] = usePerpsActiveAccountAtom();

  if (!platformEnv.isDev) {
    return null;
  }

  return (
    <>
      <SizableText>S:{perpsSelectedAccount.accountAddress}</SizableText>
      <SizableText>W:{accountSummary?.accountAddress}</SizableText>
    </>
  );
}

function PerpAccountMMRView() {
  const [{ mmr, mmrPercent, status }] = usePerpsActiveAccountMmrAtom();
  const intl = useIntl();
  const { ratio } = usePerpsAccountSummaryLabels();
  const mmrColor = (() => {
    const pct = parseFloat(mmrPercent ?? '0');
    if (pct <= 40) return '$green11';
    if (pct <= 70) return '$yellow11';
    return '$red11';
  })();
  const mmrTooltipContent = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.perp_account_cross_margin_ration_tip,
      }),
    [intl],
  );
  const mmrTooltipTrigger = useMemo(
    () => (
      <DashText
        size="$bodySm"
        color="$textSubdued"
        cursor="help"
        dashThickness={1}
      >
        {intl.formatMessage({
          id: ratio,
        })}
      </DashText>
    ),
    [intl, ratio],
  );

  const isLoading = status === 'loading';
  if (mmrPercent || isLoading) {
    return (
      <XStack justifyContent="space-between" alignItems="center">
        <Tooltip
          placement="top"
          renderContent={mmrTooltipContent}
          renderTrigger={mmrTooltipTrigger}
        />
        {isLoading ? (
          // Reserve space for the gauge and "00.00%" while loading.
          <Skeleton width={66} height={16} />
        ) : (
          <Button
            testID={PerpTestIDs.MarginRatioRiskButton}
            variant="link"
            childrenAsText={false}
            p="$0"
            m="$0"
            borderWidth={0}
            alignItems="baseline"
            gap="$1.5"
            accessibilityLabel={intl.formatMessage({
              id: ETranslations.perp_margin_ratio_risk_levels__title,
            })}
            onPress={() => showMarginRatioRiskDialog(intl)}
          >
            <PerpsMarginRatioGauge ratio={Number(mmr)} />
            <DashText
              size="$bodySmMedium"
              color={mmrColor}
              cursor="pointer"
              dashThickness={1}
              dashOverlay
            >
              {mmrPercent}%
            </DashText>
          </Button>
        )}
      </XStack>
    );
  }
  return null;
}

function PerpAccountPanel() {
  const selectionResolved = useIsPerpsAccountSelectionResolved();
  const [accountSummary] = usePerpsActiveAccountSummaryAtom();
  const [computedValue] = usePerpsComputedAccountValueAtom();
  const [selectedAccount] = usePerpsActiveAccountAtom();
  const userAddress = selectedAccount.accountAddress;
  const intl = useIntl();
  const { copyText } = useClipboard();
  const { showPortfolio } = useShowPortfolio();
  const { showDepositWithdrawModal, isDepositDisabled } =
    useShowDepositWithdrawModal('accountPanel');

  const unrealizedPnlInfo = useMemo(() => {
    const pnlBn = new BigNumber(accountSummary?.totalUnrealizedPnl || '0');
    const pnlAbs = pnlBn.abs().toFixed();
    const pnlFormatted = numberFormat(pnlAbs, {
      formatter: 'value',
      formatterOptions: {
        currency: '$',
      },
    });
    let pnlColor = '$text';
    if (!pnlBn.isZero()) {
      pnlColor = pnlBn.lt(0) ? '$red11' : '$green11';
    }
    let pnlPlusOrMinus = '';
    if (!pnlBn.isZero()) {
      pnlPlusOrMinus = pnlBn.lt(0) ? '-' : '+';
    }
    return { pnlFormatted, pnlColor, pnlPlusOrMinus };
  }, [accountSummary?.totalUnrealizedPnl]);
  const portfolioValueTooltipContent = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.perp_portfolio_value_tooltip,
      }),
    [intl],
  );
  const portfolioValueTooltipTrigger = useMemo(
    () => (
      <DashText
        size="$bodySm"
        color="$textSubdued"
        cursor="help"
        dashThickness={1}
      >
        {intl.formatMessage({
          id: ETranslations.perp_portfolio_value,
        })}
      </DashText>
    ),
    [intl],
  );
  const maintenanceMarginTooltipContent = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.perp_account_panel_account_maintenance_margin_tooltip,
      }),
    [intl],
  );
  const maintenanceMarginTooltipTrigger = useMemo(
    () => (
      <DashText
        size="$bodySm"
        color="$textSubdued"
        cursor="help"
        dashThickness={1}
      >
        {intl.formatMessage({
          id: ETranslations.perp_account_panel_account_maintenance_margin,
        })}
      </DashText>
    ),
    [intl],
  );

  // On return from Home the previous account may still be bound.
  if (userAddress && !selectionResolved) return null;

  const content = (
    <YStack flex={1} gap="$4" px="$4" pb="$4">
      <YStack flex={1} gap="$2.5">
        <PerpAccountMMRView />
        {/* Available Balance */}
        <XStack justifyContent="space-between">
          <Tooltip
            placement="top"
            renderContent={portfolioValueTooltipContent}
            renderTrigger={portfolioValueTooltipTrigger}
          />
          <PerpsAccountNumberValue
            value={computedValue?.accountValue ?? ''}
            skeletonWidth={70}
          />
        </XStack>
        <XStack justifyContent="space-between">
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_account_unrealized_pnl,
            })}
          </SizableText>
          <SizableText size="$bodySmMedium" color={unrealizedPnlInfo.pnlColor}>
            {`${unrealizedPnlInfo.pnlPlusOrMinus}${unrealizedPnlInfo.pnlFormatted}`}
          </SizableText>
        </XStack>
        <XStack justifyContent="space-between">
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_account_panel_withrawable_value,
            })}
          </SizableText>
          <PerpsAccountNumberValue
            value={computedValue?.withdrawable ?? ''}
            skeletonWidth={60}
          />
        </XStack>
        <XStack justifyContent="space-between">
          <Tooltip
            placement="top"
            renderContent={maintenanceMarginTooltipContent}
            renderTrigger={maintenanceMarginTooltipTrigger}
          />
          <PerpsAccountNumberValue
            value={accountSummary?.crossMaintenanceMarginUsed ?? ''}
            skeletonWidth={70}
          />
        </XStack>
        {userAddress ? (
          <XStack justifyContent="space-between">
            <SizableText size="$bodySm" color="$textSubdued" cursor="default">
              {intl.formatMessage({
                id: ETranslations.copy_address_modal_title,
              })}
            </SizableText>

            <XStack gap="$1" alignItems="center">
              <SizableText
                size="$bodySmMedium"
                onPress={() => {
                  copyText(userAddress ?? '');
                }}
              >
                {userAddress
                  ? accountUtils.shortenAddress({
                      address: userAddress,
                      leadingLength: 6,
                      trailingLength: 4,
                    })
                  : ''}
              </SizableText>
              <IconButton
                testID="perp-icon-btn"
                icon="OpenOutline"
                color="$iconSubdued"
                variant="tertiary"
                iconSize="$3.5"
                onPress={() => {
                  if (userAddress) {
                    void openHyperLiquidExplorerUrl({
                      address: userAddress,
                      openInExternal: true,
                    });
                  }
                }}
              />
            </XStack>
          </XStack>
        ) : null}
      </YStack>
      {/* Action Buttons */}
      {userAddress ? (
        <XStack gap="$2.5" alignItems="center">
          <Button
            testID="perp-btn"
            borderRadius="$full"
            flex={1}
            flexBasis={0}
            minWidth={0}
            size="medium"
            h={36}
            variant="secondary"
            disabled={isDepositDisabled}
            onPress={() => void showDepositWithdrawModal('deposit')}
            alignItems="center"
            justifyContent="center"
            childrenAsText={false}
          >
            <SizableText size="$bodySmMedium">
              {intl.formatMessage({ id: ETranslations.perp_trade_deposit })}
            </SizableText>
          </Button>
          <Button
            testID="perp-icon-btn"
            borderRadius="$full"
            flex={1}
            flexBasis={0}
            minWidth={0}
            size="medium"
            h={36}
            variant="secondary"
            disabled={accountUtils.isWatchingAccount({
              accountId: selectedAccount.accountId ?? '',
            })}
            onPress={() => void showDepositWithdrawModal('withdraw')}
            childrenAsText={false}
          >
            <SizableText size="$bodySmMedium">
              {intl.formatMessage({ id: ETranslations.perp_trade_withdraw })}
            </SizableText>
          </Button>
          <IconButton
            testID="perp-icon-btn"
            borderRadius="$full"
            size="medium"
            h={36}
            w={36}
            variant="secondary"
            icon="ChartLine2Outline"
            iconSize="$4.5"
            title={getPortfolioTitle(intl)}
            onPress={showPortfolio}
          />
        </XStack>
      ) : null}
    </YStack>
  );
  return (
    <DebugRenderTracker name="PerpAccountPanel" position="top-right">
      {content}
    </DebugRenderTracker>
  );
}

const PerpAccountPanelMemo = memo(PerpAccountPanel);
export { PerpAccountPanelMemo as PerpAccountPanel };
