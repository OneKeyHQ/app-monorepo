import { useState } from 'react';

import { useIntl } from 'react-intl';

import { YStack, useMedia } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useBorrowApyHistory } from '../../../Borrow/pages/ReserveDetails/hooks/useBorrowChartData';
import { ApyChart } from '../EarnProtocolDetails/components/ApyChart';

import type { IDesktopApyRange } from '../EarnProtocolDetails/components/ApyChart.utils';

export function LendingChart({
  networkId,
  provider,
  marketAddress,
  reserveAddress,
}: {
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const [desktopRange, setDesktopRange] = useState<IDesktopApyRange>('1y');
  const { history, isLoading } = useBorrowApyHistory({
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    action: 'supply',
    timePeriod: 'year',
  });

  if (!isLoading && !history.length) {
    return null;
  }

  return (
    <YStack gap="$3" pt={gtMd ? '$6' : undefined}>
      <ApyChart
        apyHistory={isLoading ? undefined : history}
        primaryApyLabel={intl.formatMessage({
          id: ETranslations.defi_supply_apy,
        })}
        desktopRange={platformEnv.isDesktop ? desktopRange : undefined}
        onDesktopRangeChange={
          platformEnv.isDesktop ? setDesktopRange : undefined
        }
      />
    </YStack>
  );
}
