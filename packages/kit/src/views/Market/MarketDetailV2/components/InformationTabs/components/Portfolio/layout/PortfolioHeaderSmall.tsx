import { memo } from 'react';

import { useIntl } from 'react-intl';

import { DashText, SizableText, Stack, XStack } from '@onekeyhq/components';
import SwapProPositionListHeader from '@onekeyhq/kit/src/views/Swap/components/SwapProPositionListHeader';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  PORTFOLIO_BALANCE_COLUMN_WIDTH,
  PORTFOLIO_TOTAL_PNL_COLUMN_WIDTH,
} from './portfolioColumnConstants';

const commonTextProps = { size: '$bodySm', color: '$textSubdued' } as const;

function PortfolioHeaderSmallBase({ isStock = false }: { isStock?: boolean }) {
  const intl = useIntl();

  if (isStock) {
    return (
      <Stack px="$5" py="$2">
        <SwapProPositionListHeader stockLayout />
      </Stack>
    );
  }

  return (
    <XStack px="$5" py="$2" alignItems="center">
      <SizableText
        {...commonTextProps}
        w={PORTFOLIO_BALANCE_COLUMN_WIDTH}
        minWidth={0}
      >
        {intl.formatMessage({ id: ETranslations.global_balance })}
      </SizableText>
      <XStack flex={1} flexBasis={0} minWidth={0} justifyContent="flex-end">
        <DashText
          size="$bodySm"
          color="$textSubdued"
          dashThickness={0.5}
          dashOverlay
          tooltip={intl.formatMessage({ id: ETranslations.marketdex_un_pnl })}
          tooltipTitle={intl.formatMessage({
            id: ETranslations.marketdex_pnl_cal,
          })}
        >
          {intl.formatMessage({
            id: ETranslations.marketdex_unrealized_pnl,
          })}
        </DashText>
      </XStack>
      <XStack w={PORTFOLIO_TOTAL_PNL_COLUMN_WIDTH} justifyContent="flex-end">
        <DashText
          size="$bodySm"
          color="$textSubdued"
          dashThickness={0.5}
          dashOverlay
          tooltip={intl.formatMessage({
            id: ETranslations.marketdex_total_pnl_desc,
          })}
          tooltipTitle={intl.formatMessage({
            id: ETranslations.marketdex_pnl_cal,
          })}
        >
          {intl.formatMessage({
            id: ETranslations.marketdex_total_pnl,
          })}
        </DashText>
      </XStack>
    </XStack>
  );
}

const PortfolioHeaderSmall = memo(PortfolioHeaderSmallBase);

export { PortfolioHeaderSmall };
