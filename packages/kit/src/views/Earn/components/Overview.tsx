import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  IconButton,
  NumberSizeableText,
  Popover,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { useEarnAtom } from '../../../states/jotai/contexts/earn';
import { useEarnPhonePhase } from '../earnPhoneRollout';
import { useEarnAccountKey } from '../hooks/useEarnAccountKey';
import { EarnTestIDs } from '../testIDs';
import { formatEarnEarnings } from '../utils/earnEarningsFormat';
import { getNumberColor } from '../utils/getNumberColor';
import {
  earnPortfolioDataScope,
  getScopedPortfolioEarnAccount,
} from '../utils/portfolioAccountScope';

import { EarnAccountTotalEarnedLine } from './EarnTotalEarned/EarnAccountTotalEarned';
import { EarnEarningsPeriodProvider } from './EarnTotalEarned/EarnEarningsPeriodContext';
import { useEarnAccountTotalEarned } from './EarnTotalEarned/useEarnAccountTotalEarned';

const OverviewComponent = ({
  isLoading,
  onRefresh,
  displayTotalFiatValue,
  displayEarnings24h,
  onPressTotalValue,
}: {
  isLoading: boolean;
  onRefresh: () => void;
  displayTotalFiatValue?: string;
  displayEarnings24h?: string;
  onPressTotalValue?: () => void;
}) => {
  const totalFiatMapKey = useEarnAccountKey();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountScope = earnPortfolioDataScope({
    earnAccountKey: totalFiatMapKey,
    account: activeAccount.account,
    indexedAccountId: activeAccount.indexedAccount?.id,
  });
  const [{ earnAccount }] = useEarnAtom();
  const overview = earnAccount?.[totalFiatMapKey];
  const scopedOverview = getScopedPortfolioEarnAccount(overview, accountScope);
  const [settings] = useSettingsPersistAtom();
  const rawTotalFiatValue = useMemo(
    () => scopedOverview?.totalFiatValue || '0',
    [scopedOverview],
  );
  const totalFiatValue = displayTotalFiatValue ?? rawTotalFiatValue;
  const rawEarnings24h = useMemo(
    () => scopedOverview?.earnings24h || '0',
    [scopedOverview],
  );
  const earnings24h = displayEarnings24h ?? rawEarnings24h;
  const earnings = formatEarnEarnings(earnings24h, {
    currency: settings.currencyInfo.symbol,
  });
  const intl = useIntl();
  // Total earned in the 24h estimate's place once the server counts every
  // position (PORT-01) and the phone home redesign is active; its figure
  // stops counting while the page is left
  const isPhoneHome = useEarnPhonePhase('home');
  const { totalEarned, refreshTotalEarned } = useEarnAccountTotalEarned(
    activeAccount,
    { enabled: isPhoneHome },
  );
  const isFocused = useRouteIsFocused();

  const handleRefresh = useCallback(() => {
    onRefresh();
    void refreshTotalEarned();
  }, [onRefresh, refreshTotalEarned]);

  return (
    // One Total earned period for the page, back to All once it is left
    <EarnEarningsPeriodProvider>
      <YStack
        testID={EarnTestIDs.portfolioOverview}
        gap={8}
        px="$0"
        flex={1}
        $gtLg={{
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '$8',
        }}
      >
        {/* total value */}
        <YStack gap="$1.5" flexShrink={1}>
          <SizableText
            size="$bodyLgMedium"
            $gtLg={{
              pl: '$0.5',
            }}
            pointerEvents="box-none"
          >
            {intl.formatMessage({ id: ETranslations.earn_total_staked_value })}
          </SizableText>
          <XStack
            testID={onPressTotalValue ? EarnTestIDs.portfolioEntry : undefined}
            role={onPressTotalValue ? 'button' : undefined}
            gap="$3"
            ai="center"
            alignSelf="flex-start"
            cursor={
              !platformEnv.isNative && onPressTotalValue ? 'pointer' : undefined
            }
            onPress={onPressTotalValue}
          >
            <NumberSizeableText
              size="$heading5xl"
              fontWeight={400}
              formatter="value"
              color={getNumberColor(totalFiatValue, '$text')}
              formatterOptions={{ currency: settings.currencyInfo.symbol }}
              numberOfLines={1}
              pointerEvents="box-none"
            >
              {totalFiatValue}
            </NumberSizeableText>
            {onPressTotalValue ? (
              <Icon
                name="ChevronRightSmallOutline"
                size="$8"
                color="$iconSubdued"
                pointerEvents="none"
              />
            ) : (
              <IconButton
                testID="earn-icon-btn"
                icon="RefreshCcwOutline"
                variant="tertiary"
                loading={isLoading}
                onPress={handleRefresh}
              />
            )}
          </XStack>
        </YStack>
        {totalEarned ? (
          <EarnAccountTotalEarnedLine
            totalEarned={totalEarned}
            currency={settings.currencyInfo.symbol}
            paused={!isFocused}
            labelSize="$bodyMdMedium"
          />
        ) : (
          <XStack
            gap="$1.5"
            flexShrink={1}
            $gtLg={{
              flexDirection: 'column-reverse',
            }}
          >
            <SizableText
              testID="earn-overview-24h-earnings"
              size="$bodyMdMedium"
              color={earnings?.color ?? '$textSubdued'}
              numberOfLines={1}
              $gtLg={{
                size: '$heading5xl',
                fontWeight: 400,
              }}
              pointerEvents="box-none"
            >
              {earnings?.text ?? '—'}
            </SizableText>
            <XStack gap="$1.5" alignItems="center">
              <SizableText
                size="$bodyMdMedium"
                color="$textSubdued"
                $gtLg={{
                  pl: '$0.5',
                  color: '$text',
                  size: '$bodyLgMedium',
                }}
                pointerEvents="box-none"
              >
                {intl.formatMessage({ id: ETranslations.earn_24h_earnings })}
              </SizableText>
              <Popover
                placement="bottom-start"
                renderTrigger={
                  <IconButton
                    testID="earn-icon-btn"
                    variant="tertiary"
                    size="small"
                    icon="InfoCircleOutline"
                  />
                }
                title={intl.formatMessage({
                  id: ETranslations.earn_24h_earnings,
                })}
                renderContent={
                  <SizableText px="$pagePadding" py="$4">
                    {intl.formatMessage({
                      id: ETranslations.earn_24h_earnings_tooltip,
                    })}
                  </SizableText>
                }
              />
            </XStack>
          </XStack>
        )}
      </YStack>
    </EarnEarningsPeriodProvider>
  );
};

export const Overview = memo(OverviewComponent);
