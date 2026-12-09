import { Fragment, useMemo } from 'react';

import {
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IBorrowReserveDetail } from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { EarnPageContainer } from '../../../Earn/components/EarnPageContainer';
import { EarnEarningsPeriodProvider } from '../../../Earn/components/EarnTotalEarned/EarnEarningsPeriodContext';
import { EarnProviderMirror } from '../../../Earn/EarnProviderMirror';
import { useIsEarnDesktopDesign } from '../../../Earn/hooks/useEarnLayout';
import { StickyFormColumn } from '../../../Earn/pages/EarnProtocolDetails/components/StickyFormColumn';

import { DetailsPart } from './components/DetailsPart';
import { ReservePositionSection } from './components/ReservePositionSection';
import { ReserveSideRail } from './components/ReserveSideRail';
import { useBorrowReserveDetailBreadcrumb } from './hooks/useBorrowReserveDetailBreadcrumb';
import { useReservePage } from './hooks/useReservePage';
import { ReserveDetailsPhone } from './phone/ReserveDetailsPhone';

function ManagersSection({
  managers,
}: {
  managers: IBorrowReserveDetail['managers'] | undefined;
}) {
  return managers?.items?.length ? (
    <XStack gap="$1" alignItems="center">
      {managers.items.map((item, index) => (
        <Fragment key={index}>
          <XStack gap="$1" alignItems="center">
            <Image size="$4" borderRadius="$1" src={item.logoURI} />
            <EarnText text={item.title} size="$bodySm" />
            <EarnText text={item.description} size="$bodySm" />
          </XStack>
          {index !== managers.items.length - 1 ? (
            <XStack w="$4" h="$4" ai="center" jc="center">
              <XStack w="$1" h="$1" borderRadius="$full" bg="$iconSubdued" />
            </XStack>
          ) : null}
        </Fragment>
      ))}
    </XStack>
  ) : null;
}

const ReserveDetailsPage = () => {
  const page = useReservePage();
  const {
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    symbol,
    logoURI,
    marketLabel,
    details,
    isLoading,
    refreshData,
    isModalPage,
    isShareMetadataReady,
    handleShare,
    position,
    hasPosition,
    health,
    totalEarned,
    railSides,
    showsRail,
    handleAction,
    handleOpenPortfolio,
  } = page;
  const isWide = useIsEarnDesktopDesign();

  const { breadcrumbProps } = useBorrowReserveDetailBreadcrumb({
    symbol,
    provider,
    marketLabel,
  });

  const pageTitle = useMemo(
    () => (
      <XStack gap="$3" ai="center">
        <Token size="md" tokenImageUri={logoURI} symbol={symbol} />
        <SizableText size="$headingXl" numberOfLines={1} flexShrink={1}>
          {symbol}
        </SizableText>
      </XStack>
    ),
    [symbol, logoURI],
  );

  // The wide page's Your position; the phone design draws its own
  const positionBlock = useMemo(
    () =>
      hasPosition ? (
        <ReservePositionSection
          isWide
          networkId={networkId}
          supplied={position.supplied}
          borrowed={position.borrowed}
          health={health}
          totalEarned={totalEarned}
          onOpenPortfolio={handleOpenPortfolio}
        />
      ) : null,
    [
      handleOpenPortfolio,
      hasPosition,
      health,
      networkId,
      position.borrowed,
      position.supplied,
      totalEarned,
    ],
  );

  const rates = useMemo(
    () => ({
      supply: details?.supply.apyDetail.apy,
      borrow: details?.borrow.apyDetail.apy,
    }),
    [details],
  );

  if (!isWide) {
    return <ReserveDetailsPhone page={page} />;
  }

  return (
    <EarnPageContainer
      pageTitle={pageTitle}
      breadcrumbProps={breadcrumbProps}
      sceneName={EAccountSelectorSceneName.home}
      tabRoute={ETabRoutes.Earn}
      showBackButton
      header={
        <XStack ml="auto" pr="$2">
          <ManagersSection managers={details?.managers} />
        </XStack>
      }
    >
      <XStack flexDirection="row">
        <Stack w="100%" {...(isModalPage ? null : { flex: 1, minWidth: 0 })}>
          <DetailsPart
            details={details}
            isLoading={isLoading}
            onRefresh={refreshData}
            networkId={networkId}
            provider={provider}
            marketAddress={marketAddress}
            reserveAddress={reserveAddress}
            symbol={symbol}
            logoURI={logoURI}
            onShare={isShareMetadataReady ? handleShare : undefined}
            position={positionBlock}
          />
        </Stack>
        {isModalPage ? null : (
          <StickyFormColumn>
            {showsRail ? (
              <YStack px="$5">
                <ReserveSideRail
                  sides={railSides}
                  rates={rates}
                  onAction={handleAction}
                />
              </YStack>
            ) : null}
          </StickyFormColumn>
        )}
      </XStack>
    </EarnPageContainer>
  );
};

function ReserveDetailsPageWithProvider() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <DiscoveryBrowserProviderMirror>
          <EarnEarningsPeriodProvider>
            <ReserveDetailsPage />
          </EarnEarningsPeriodProvider>
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default ReserveDetailsPageWithProvider;
