import { Fragment, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  IconButton,
  Image,
  Page,
  SizableText,
  Stack,
  XStack,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IBorrowReserveDetail } from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { EarnPageContainer } from '../../../Earn/components/EarnPageContainer';
import { EarnEarningsPeriodProvider } from '../../../Earn/components/EarnTotalEarned/EarnEarningsPeriodContext';
import { useEarnPhonePhase } from '../../../Earn/earnPhoneRollout';
import { EarnProviderMirror } from '../../../Earn/EarnProviderMirror';
import { useIsEarnDesktopDesign } from '../../../Earn/hooks/useEarnLayout';
import { StickyFormColumn } from '../../../Earn/pages/EarnProtocolDetails/components/StickyFormColumn';
import { isUnsupportedAaveNativeReserve } from '../../components/borrowNativeReserve.utils';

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
    canSupply,
    showsRail,
    handleAction,
    handleOpenPortfolio,
  } = page;
  const intl = useIntl();
  const tabBarHeight = useScrollContentTabBarOffset();
  const isWide = useIsEarnDesktopDesign();
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');
  const shareUrl = page.shareUrl;

  const narrowHeaderTitle = useCallback(
    () => (
      <XStack gap="$2" alignItems="center">
        <Token size="sm" tokenImageUri={logoURI} symbol={symbol} />
        <SizableText size="$headingLg" numberOfLines={1}>
          {symbol}
        </SizableText>
      </XStack>
    ),
    [logoURI, symbol],
  );

  const narrowHeaderRight = useCallback(
    () => (
      <IconButton
        testID="borrow-header-right-icon-btn"
        icon="ShareOutline"
        size="small"
        variant="tertiary"
        iconColor="$iconSubdued"
        disabled={!shareUrl || !isShareMetadataReady}
        onPress={handleShare}
      />
    ),
    [handleShare, isShareMetadataReady, shareUrl],
  );

  const narrowPageFooter = useMemo(() => {
    if (isWide || isModalPage || !details) {
      return null;
    }
    const isNativeActionUnsupported = isUnsupportedAaveNativeReserve({
      networkId,
      providerName: provider,
      reserveAddress,
    });
    const canBorrow = Boolean(details.borrow?.canBeBorrowed);
    if (!canSupply) {
      if (!canBorrow) {
        return null;
      }
      return (
        <Page.Footer
          onConfirmText={intl.formatMessage({
            id: ETranslations.global_borrow,
          })}
          confirmButtonProps={{
            testID: 'borrow-reserve-footer-borrow',
            variant: 'primary',
            disabled: isNativeActionUnsupported,
            onPress: () => handleAction('borrow'),
            mb: tabBarHeight,
          }}
        />
      );
    }
    return (
      <Page.Footer
        onConfirmText={intl.formatMessage({ id: ETranslations.defi_supply })}
        confirmButtonProps={{
          testID: 'borrow-reserve-footer-supply',
          variant: 'primary',
          disabled: isNativeActionUnsupported,
          onPress: () => handleAction('supply'),
          mb: tabBarHeight,
        }}
        {...(canBorrow
          ? {
              onCancelText: intl.formatMessage({
                id: ETranslations.global_borrow,
              }),
              cancelButtonProps: {
                testID: 'borrow-reserve-footer-borrow',
                variant: 'secondary',
                disabled: isNativeActionUnsupported,
                onPress: () => handleAction('borrow'),
                mb: tabBarHeight,
              },
            }
          : {})}
      />
    );
  }, [
    canSupply,
    details,
    handleAction,
    intl,
    isModalPage,
    isWide,
    networkId,
    provider,
    reserveAddress,
    tabBarHeight,
  ]);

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

  // Each holding's way out, on its own row of Your position (12-11)
  const exits = useMemo(() => {
    const exitOf = (side: 'supply' | 'borrow') =>
      railSides.find((item) => item.side === side)?.exit;
    return { withdraw: exitOf('supply'), repay: exitOf('borrow') };
  }, [railSides]);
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
          exits={exits}
          onAction={handleAction}
        />
      ) : null,
    [
      exits,
      handleAction,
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
    if (isSheetsPhaseOn) {
      return <ReserveDetailsPhone page={page} />;
    }
    return (
      <Page>
        <Page.Header
          headerTitle={narrowHeaderTitle}
          headerRight={narrowHeaderRight}
        />
        <Page.Body>
          <YStack flex={1}>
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
            />
          </YStack>
        </Page.Body>
        {narrowPageFooter}
      </Page>
    );
  }

  return (
    <EarnPageContainer
      pageTitle={pageTitle}
      breadcrumbProps={breadcrumbProps}
      sceneName={EAccountSelectorSceneName.home}
      tabRoute={ETabRoutes.Earn}
      showBackButton
      header={
        <XStack ml="auto">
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
            onRetryPosition={position.isError ? position.refresh : undefined}
          />
        </Stack>
        {isModalPage ? null : (
          <StickyFormColumn>
            {showsRail ? (
              <YStack px="$5">
                <ReserveSideRail
                  sides={
                    canSupply
                      ? railSides
                      : railSides.filter(({ side }) => side !== 'supply')
                  }
                  rates={rates}
                  userInfo={details?.userInfo}
                  symbol={symbol}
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
