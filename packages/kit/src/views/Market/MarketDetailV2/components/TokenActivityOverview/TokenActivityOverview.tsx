import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Stack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useTokenDetail } from '../../hooks/useTokenDetail';

import { ActivitySummaryRow } from './components/ActivitySummaryRow';
import { TimeRangeSelector } from './components/TimeRangeSelector';
import { TransactionRow } from './components/TransactionRow';
import { VolumeRow } from './components/VolumeRow';
import { createTimeRangeOptions } from './utils/createTimeRangeOption';
import { formatTokenActivityData } from './utils/formatTokenActivityData';

export function TokenActivityOverview({
  pl,
  pr,
  px = '$5',
  pt = '$3',
  desktopRedesign = false,
  summaryLayout = 'inline',
}: {
  pl?: string;
  pr?: string;
  px?: string;
  pt?: string;
  desktopRedesign?: boolean;
  summaryLayout?: 'inline' | 'stacked';
}) {
  const intl = useIntl();
  const [selectedTimeRange, setSelectedTimeRange] = useState('1h');
  const { tokenDetail, isLoading } = useTokenDetail();
  // Only show loading on first load (no tokenDetail yet), not on subsequent refreshes
  const needShowLoading = isLoading && !tokenDetail;

  const timeRangeOptions = useMemo(
    () => createTimeRangeOptions(tokenDetail),
    [tokenDetail],
  );

  useEffect(() => {
    const isCurrentSelectionValid = timeRangeOptions.some(
      (option) => option.value === selectedTimeRange,
    );

    if (!isCurrentSelectionValid && timeRangeOptions.length > 0) {
      setSelectedTimeRange(timeRangeOptions[0].value);
    }
  }, [timeRangeOptions, selectedTimeRange]);

  const { buys, sells, buyVolume, sellVolume, totalVolume } =
    formatTokenActivityData(tokenDetail, selectedTimeRange);

  const totalTransactions =
    buys !== undefined && sells !== undefined ? buys + sells : undefined;

  let activityContent: ReactNode = null;
  if (tokenDetail) {
    activityContent = desktopRedesign ? (
      <ActivitySummaryRow
        timeRange={selectedTimeRange}
        buyCount={buys}
        sellCount={sells}
        buyVolume={buyVolume}
        sellVolume={sellVolume}
        totalVolume={totalVolume}
        isLoading={needShowLoading}
        stacked={summaryLayout === 'stacked'}
      />
    ) : (
      <>
        <TransactionRow
          label={intl.formatMessage({
            id: ETranslations.dexmarket_details_transactions,
          })}
          buyCount={buys}
          sellCount={sells}
          totalCount={totalTransactions}
          isLoading={needShowLoading}
        />
        <VolumeRow
          label={intl
            .formatMessage({
              id: ETranslations.market_volume_percentage,
            })
            .replace('%', '')
            .trim()}
          buyVolume={buyVolume}
          sellVolume={sellVolume}
          totalVolume={totalVolume}
          isLoading={needShowLoading}
        />
      </>
    );
  }

  return (
    <Stack
      gap={desktopRedesign ? '$6' : '$3'}
      pl={pl ?? px}
      pr={pr ?? px}
      pt={pt}
      pb={desktopRedesign ? '$6' : '$4'}
    >
      <TimeRangeSelector
        options={timeRangeOptions}
        value={selectedTimeRange}
        onChange={(value) => setSelectedTimeRange(value)}
        isLoading={needShowLoading}
        desktopRedesign={desktopRedesign}
      />
      {activityContent}
    </Stack>
  );
}
