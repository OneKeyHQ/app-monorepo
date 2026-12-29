import { useIntl } from 'react-intl';

import { NumberSizeableText, SizableText, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { TUSDaiFundingRoute } from './types';

export function USDaiNetworkFees({
  swapFee,
  currency,
  route,
  needsSwapApproval,
  resumeFrom,
  mintLabel,
}: {
  swapFee?: number;
  currency: string;
  route: TUSDaiFundingRoute;
  needsSwapApproval: boolean;
  resumeFrom?: 'PYUSD' | 'USDai';
  mintLabel: string;
}) {
  const intl = useIntl();
  const additionalSteps: string[] = [];
  if (route === 'route_c_pyusd_mint' || needsSwapApproval)
    additionalSteps.push(
      intl.formatMessage({ id: ETranslations.global_approve }),
    );
  if (route === 'route_c_pyusd_mint') {
    if (resumeFrom !== 'USDai') additionalSteps.push(mintLabel);
    additionalSteps.push(
      intl.formatMessage({ id: ETranslations.earn_deposit }),
    );
  }

  return (
    <>
      {!resumeFrom ? (
        <XStack ai="center" jc="space-between" gap="$2" flexWrap="wrap">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.global_swap })} ·{' '}
            {intl.formatMessage({ id: ETranslations.global_est_network_fee })}
          </SizableText>
          {swapFee !== undefined ? (
            <NumberSizeableText
              size="$bodyMdMedium"
              color="$text"
              formatter="value"
              formatterOptions={{ currency }}
            >
              {swapFee.toString()}
            </NumberSizeableText>
          ) : (
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              –
            </SizableText>
          )}
        </XStack>
      ) : null}
      {additionalSteps.length ? (
        <SizableText
          testID="usdai-additional-fees"
          size="$bodySm"
          color="$textSubdued"
        >
          {additionalSteps.join(' · ')} ·{' '}
          {intl.formatMessage({
            id: ETranslations.tx_confirm_fee_unavailable__title,
          })}
        </SizableText>
      ) : null}
    </>
  );
}
