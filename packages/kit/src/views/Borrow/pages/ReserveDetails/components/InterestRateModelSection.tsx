import { useIntl } from 'react-intl';

import { useMedia } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { DetailsSectionContainer } from './DetailsSectionContainer';
import { InterestRateModelChart } from './InterestRateModelChart';

interface IInterestRateModelSectionProps {
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  utilizationRatio?: string;
}

function InterestRateModelSectionContent({
  networkId,
  provider,
  marketAddress,
  reserveAddress,
  utilizationRatio,
}: IInterestRateModelSectionProps) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const { result: curveData, isLoading } = usePromiseResult(
    async () => {
      const data =
        await backgroundApiProxy.serviceStaking.getBorrowInterestRateCurve({
          networkId,
          provider,
          marketAddress,
          reserveAddress,
        });

      return data;
    },
    [networkId, provider, marketAddress, reserveAddress],
    {
      watchLoading: true,
      revalidateOnFocus: true,
    },
  );

  const isInitialLoading = curveData === undefined && isLoading !== false;

  if (
    !isInitialLoading &&
    (!curveData?.borrowCurve?.length || !curveData?.supplyCurve?.length)
  ) {
    return null;
  }

  return (
    <DetailsSectionContainer
      title={intl.formatMessage({ id: ETranslations.defi_interest_rate_model })}
      titleTextProps={
        platformEnv.isDesktop && gtMd
          ? { size: '$headingXl', color: '$text' }
          : undefined
      }
    >
      <InterestRateModelChart
        borrowCurve={curveData?.borrowCurve ?? []}
        supplyCurve={curveData?.supplyCurve ?? []}
        utilizationRatio={utilizationRatio}
        isLoading={isInitialLoading}
      />
    </DetailsSectionContainer>
  );
}

export function InterestRateModelSection(
  props: IInterestRateModelSectionProps,
) {
  const { networkId, provider, marketAddress, reserveAddress } = props;
  return (
    <InterestRateModelSectionContent
      key={JSON.stringify([networkId, provider, marketAddress, reserveAddress])}
      {...props}
    />
  );
}
