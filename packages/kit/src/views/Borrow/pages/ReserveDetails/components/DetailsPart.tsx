import { memo, useMemo } from 'react';
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';

import { Divider, YStack, useMedia } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { EarnAccountMarketsError } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/EarnAccountMarketsError';
import { useEarnPhonePhase } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { useIsEarnDesktopDesign } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import {
  PageFrame,
  isErrorState,
  isLoadingState,
} from '@onekeyhq/kit/src/views/Staking/components/PageFrame';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import type { IBorrowReserveSide } from '@onekeyhq/shared/src/routes';
import {
  LOCALE_SEPARATORS,
  formatLocalizedNumberString,
} from '@onekeyhq/shared/src/utils/numberUtils';
import type { IBorrowReserveDetail } from '@onekeyhq/shared/types/staking';

import { BorrowFAQSection } from './BorrowFAQSection';
import { BorrowReserveDetailsSkeleton } from './BorrowReserveDetailsSkeleton';
import { ChartSection } from './ChartSection';
import { DailyCapsSection } from './DailyCapsSection';
import { ReserveDetailsTabs } from './ReserveDetailsTabs';
import { ReserveProtocolHeader } from './ReserveProtocolHeader';
import { RiskSection } from './RiskSection';

import type { IReserveInfoTab } from './reserveFormSides';

interface IDetailsPartProps {
  details: IBorrowReserveDetail | undefined;
  isLoading: boolean;
  onRefresh: () => void;
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  symbol: string;
  logoURI?: string;
  onShare?: () => void;
  // Your position (12-04): after the figures on the wide page, over the tabs
  // on the narrow one
  position?: ReactNode;
  onRetryPosition?: () => Promise<void>;
  initialTab?: IBorrowReserveSide;
  onTabChange?: (tab: IReserveInfoTab) => void;
}

function formatOraclePrice({
  oraclePrice,
  currencySymbol,
}: {
  oraclePrice: string | undefined;
  currencySymbol: string;
}) {
  if (!oraclePrice) {
    return undefined;
  }

  const localeSeparators =
    LOCALE_SEPARATORS[appLocale.intl.locale] ?? LOCALE_SEPARATORS.en;
  const normalizedPrice = oraclePrice
    .split(localeSeparators.grouping)
    .join('')
    .replace(localeSeparators.decimal, '.')
    .replace(/\s/gu, '');
  const price = new BigNumber(normalizedPrice);
  if (!price.isFinite()) {
    return oraclePrice;
  }

  return `${currencySymbol}${formatLocalizedNumberString(price.toFixed(2))}`;
}

function formatCompactFiatValue({
  value,
  currencySymbol,
}: {
  value: string | undefined;
  currencySymbol: string;
}) {
  return value ? `${currencySymbol}${value}` : undefined;
}

const DetailsPartComponent = ({
  details,
  isLoading,
  onRefresh,
  networkId,
  provider,
  marketAddress,
  reserveAddress,
  symbol,
  logoURI,
  onShare,
  position: positionContent,
  onRetryPosition,
  initialTab,
  onTabChange,
}: IDetailsPartProps) => {
  // The phone design on native at any width once its phase ships (P290-P296)
  const { gtMd } = useMedia();
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isWide = isSheetsPhaseOn ? isEarnDesktopDesign : gtMd;
  const currencyInfo = useCurrency();
  const position = useMemo(
    () =>
      onRetryPosition ? (
        <>
          {positionContent}
          <EarnAccountMarketsError
            onRetry={onRetryPosition}
            testID="reserve-position-retry"
          />
        </>
      ) : (
        positionContent
      ),
    [onRetryPosition, positionContent],
  );
  const formattedOraclePrice = formatOraclePrice({
    oraclePrice: details?.oraclePrice,
    currencySymbol: currencyInfo.symbol,
  });
  const formattedReserveSize = formatCompactFiatValue({
    value: details?.reserveSize,
    currencySymbol: currencyInfo.symbol,
  });
  const formattedAvailableLiquidity = formatCompactFiatValue({
    value: details?.liquidity,
    currencySymbol: currencyInfo.symbol,
  });

  const mobileHeader = useMemo(
    () => (
      <YStack px="$5" pt="$6" bg="$bgApp" pointerEvents="box-none">
        <ReserveProtocolHeader
          symbol={symbol}
          logoURI={logoURI}
          oraclePrice={formattedOraclePrice}
          reserveSize={formattedReserveSize}
          availableLiquidity={formattedAvailableLiquidity}
          utilizationRatio={details?.utilizationRatio}
          platformBonus={details?.platformBonus}
          managers={details?.managers}
        />
        {position ? <YStack pb="$6">{position}</YStack> : null}
      </YStack>
    ),
    [
      symbol,
      logoURI,
      details,
      formattedOraclePrice,
      formattedReserveSize,
      formattedAvailableLiquidity,
      position,
    ],
  );

  if (!isWide) {
    return (
      <PageFrame
        LoadingSkeleton={BorrowReserveDetailsSkeleton}
        loading={isLoadingState({ result: details, isLoading })}
        error={isErrorState({ result: details, isLoading })}
        onRefresh={onRefresh}
      >
        {details ? (
          <ReserveDetailsTabs
            key={JSON.stringify([
              networkId,
              provider,
              marketAddress,
              reserveAddress,
              initialTab,
            ])}
            networkId={networkId}
            provider={provider}
            marketAddress={marketAddress}
            reserveAddress={reserveAddress}
            details={details}
            header={mobileHeader}
            initialTab={initialTab}
            onTabChange={onTabChange}
          />
        ) : null}
      </PageFrame>
    );
  }

  return (
    <YStack flex={6} gap="$5" px="$5">
      <PageFrame
        LoadingSkeleton={BorrowReserveDetailsSkeleton}
        loading={isLoadingState({ result: details, isLoading })}
        error={isErrorState({ result: details, isLoading })}
        onRefresh={onRefresh}
      >
        {details ? (
          <YStack gap="$8">
            <YStack>
              <ReserveProtocolHeader
                symbol={symbol}
                logoURI={logoURI}
                onShare={onShare}
                oraclePrice={formattedOraclePrice}
                reserveSize={formattedReserveSize}
                availableLiquidity={formattedAvailableLiquidity}
                utilizationRatio={details.utilizationRatio}
                platformBonus={details.platformBonus}
                managers={details.managers}
              />
              <Divider mb="$8" />
              {position ? (
                <>
                  {position}
                  <Divider my="$8" />
                </>
              ) : null}
              <ChartSection
                networkId={networkId}
                provider={provider}
                marketAddress={marketAddress}
                reserveAddress={reserveAddress}
                details={details}
              />
            </YStack>
            <DailyCapsSection details={details} />
            <RiskSection risk={details.risk} />
            <BorrowFAQSection
              networkId={networkId}
              provider={provider}
              marketAddress={marketAddress}
              reserveAddress={reserveAddress}
            />
          </YStack>
        ) : null}
      </PageFrame>
    </YStack>
  );
};

export const DetailsPart = memo(DetailsPartComponent);
