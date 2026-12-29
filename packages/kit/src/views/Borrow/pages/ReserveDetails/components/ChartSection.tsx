import { useState } from 'react';

import { useIntl } from 'react-intl';

import { YStack, useMedia } from '@onekeyhq/components';
import { useApyChartColors } from '@onekeyhq/kit/src/components/LightweightChart/hooks/useApyChartColors';
import { useIsEarnDesktopDesign } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IBorrowReserveDetail } from '@onekeyhq/shared/types/staking';

import {
  useApyLabels,
  useBorrowApyHistory,
  useBorrowBadges,
  useTimePeriodOptions,
} from '../hooks/useBorrowChartData';

import { ApyChartSection } from './ApyChartSection';
import { DetailsSectionContainer } from './DetailsSectionContainer';
import { InterestRateModelSection } from './InterestRateModelSection';

import type { ITimePeriod } from '../hooks/useBorrowChartData';

interface IChartSectionProps {
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  details?: IBorrowReserveDetail;
}

export function ChartSection({
  networkId,
  provider,
  marketAddress,
  reserveAddress,
  details,
}: IChartSectionProps) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const titleTextProps = isEarnDesktopDesign
    ? ({ size: '$headingXl', color: '$text' } as const)
    : undefined;
  const [supplyTimePeriod, setSupplyTimePeriod] = useState<ITimePeriod>('week');
  const [borrowTimePeriod, setBorrowTimePeriod] = useState<ITimePeriod>('week');

  const apyChartColors = useApyChartColors();
  const timePeriodOptions = useTimePeriodOptions();
  const { supplyApyLabel, borrowApyLabel } = useApyLabels();
  const { supplyBadge, borrowBadge } = useBorrowBadges(details);

  const supplyData = useBorrowApyHistory({
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    action: 'supply',
    timePeriod: supplyTimePeriod,
  });

  const borrowData = useBorrowApyHistory({
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    action: 'borrow',
    timePeriod: borrowTimePeriod,
  });

  return (
    <YStack gap="$8">
      <DetailsSectionContainer
        title={intl.formatMessage({ id: ETranslations.defi_supply_info })}
        titleAfter={supplyBadge}
        titleTextProps={titleTextProps}
        showDivider={gtMd}
      >
        <ApyChartSection
          apyValue={details?.supply.apyDetail.apy ?? '0'}
          apyLabel={supplyApyLabel}
          history={supplyData.history}
          isLoading={supplyData.isLoading ?? false}
          timePeriod={supplyTimePeriod}
          timePeriodOptions={timePeriodOptions}
          onTimePeriodChange={setSupplyTimePeriod}
          lineColor={apyChartColors.supply.line}
          topColor={apyChartColors.supply.top}
          bottomColor={apyChartColors.supply.bottom}
          lineWidth={apyChartColors.lineWidth}
          showDivider={false}
          capUsage={details?.supply.usage}
          capUsageLabel={intl.formatMessage({
            id: ETranslations.defi_supply_cap_usage,
          })}
          metrics={
            details
              ? {
                  maxLtv: details.supply.maxLtv,
                  liquidationLtv: details.supply.liquidationLtv,
                  softLiquidation: details.supply.softLiquidation,
                }
              : undefined
          }
          tooltipLabel={supplyApyLabel}
        />
      </DetailsSectionContainer>

      <DetailsSectionContainer
        title={intl.formatMessage({ id: ETranslations.defi_borrow_info })}
        titleAfter={borrowBadge}
        titleTextProps={titleTextProps}
        showDivider={gtMd}
      >
        <ApyChartSection
          apyValue={details?.borrow.apyDetail.apy ?? '0'}
          apyLabel={borrowApyLabel}
          history={borrowData.history}
          isLoading={borrowData.isLoading ?? false}
          timePeriod={borrowTimePeriod}
          timePeriodOptions={timePeriodOptions}
          onTimePeriodChange={setBorrowTimePeriod}
          lineColor={apyChartColors.borrow.line}
          topColor={apyChartColors.borrow.top}
          bottomColor={apyChartColors.borrow.bottom}
          lineWidth={apyChartColors.lineWidth}
          showDivider={false}
          capUsage={details?.borrow.usage}
          capUsageLabel={intl.formatMessage({
            id: ETranslations.defi_borrow_cap_usage,
          })}
          tooltipLabel={borrowApyLabel}
        />
      </DetailsSectionContainer>

      <InterestRateModelSection
        networkId={networkId}
        provider={provider}
        marketAddress={marketAddress}
        reserveAddress={details?.borrow.reserveAddress || reserveAddress}
        utilizationRatio={details?.utilizationRatio}
      />
    </YStack>
  );
}
