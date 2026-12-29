import { useCallback, useMemo } from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useIntl } from 'react-intl';

import {
  IconButton,
  Page,
  SizableText,
  XStack,
  YStack,
  useIsModalPage,
  useMedia,
  useScrollContentTabBarOffset,
  useShare,
} from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import {
  EJotaiContextStoreNames,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalStakingRoutes,
  ETabEarnRoutes,
  IModalStakingParamList,
  ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { EarnEarningsPeriodProvider } from '../../../Earn/components/EarnTotalEarned/EarnEarningsPeriodContext';
import { useEarnPhonePhase } from '../../../Earn/earnPhoneRollout';
import { EarnProviderMirror } from '../../../Earn/EarnProviderMirror';
import { getBorrowMarketLabel } from '../../borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../borrowMarketKey';
import { BorrowNavigation } from '../../borrowUtils';
import { isUnsupportedAaveNativeReserve } from '../../components/borrowNativeReserve.utils';
import { useBorrowMarkets } from '../../hooks/useBorrowMarkets';

import { DetailsPart } from './components/DetailsPart';
import {
  useBorrowReserveDetailData,
  useReserveAccountScope,
} from './hooks/useBorrowReserveDetailData';
import { useReservePage } from './hooks/useReservePage';
import { ReserveDetailsPhone } from './phone/ReserveDetailsPhone';

const LegacyReserveDetailsPage = () => {
  // Support both tab route and modal route
  const route = useAppRoute<
    ITabEarnParamList & IModalStakingParamList,
    | ETabEarnRoutes.BorrowReserveDetails
    | ETabEarnRoutes.BorrowReserveDetailsShare
    | ETabEarnRoutes.EarnLendingDetails
    | EModalStakingRoutes.BorrowReserveDetails
  >();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { gtMd } = useMedia();
  const tabBarHeight = useScrollContentTabBarOffset();
  const { shareText } = useShare();
  const isModalPage = useIsModalPage();
  const headerHeight = useHeaderHeight();
  const bodyPaddingTop =
    platformEnv.isNativeIOS26Plus && !isModalPage ? headerHeight : 0;
  const [devSettings] = useDevSettingsPersistAtom();

  const {
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    symbol: routeSymbol,
    logoURI: routeLogoURI,
    accountId: routeAccountId,
    indexedAccountId,
  } = route.params;

  const { scopedAccountId, scopedIndexedAccountId } = useReserveAccountScope({
    isModalPage,
    routeAccountId,
    routeIndexedAccountId: indexedAccountId,
  });

  const { earnAccount, details, reserveToken, isLoading, refreshData } =
    useBorrowReserveDetailData({
      accountId: scopedAccountId,
      networkId,
      indexedAccountId: scopedIndexedAccountId,
      provider,
      marketAddress,
      reserveAddress,
      resolveTokenMetadata: !routeLogoURI,
    });

  const accountId = earnAccount?.account?.id || scopedAccountId || '';
  const formIndexedAccountId =
    earnAccount?.account?.indexedAccountId ?? scopedIndexedAccountId;
  const symbol = reserveToken?.symbol || routeSymbol;
  const logoURI = reserveToken?.logoURI || routeLogoURI;
  const isShareMetadataReady = Boolean(routeLogoURI || reserveToken?.logoURI);

  const { markets } = useBorrowMarkets();
  const market = useMemo(() => {
    const key = buildBorrowMarketKey({ provider, networkId, marketAddress });
    return markets?.find((item) => buildBorrowMarketKey(item) === key);
  }, [marketAddress, markets, networkId, provider]);
  const marketLabel = market ? getBorrowMarketLabel(market) : undefined;

  const shareUrl = useMemo(() => {
    if (
      !symbol ||
      !provider ||
      !networkId ||
      !marketAddress ||
      reserveAddress === undefined
    ) {
      return undefined;
    }
    return BorrowNavigation.generateBorrowShareLink({
      networkId,
      symbol,
      provider,
      marketAddress,
      reserveAddress,
      logoURI,
      isDevMode: devSettings.enabled,
    });
  }, [
    symbol,
    provider,
    networkId,
    marketAddress,
    reserveAddress,
    logoURI,
    devSettings.enabled,
  ]);

  const handleShare = useCallback(() => {
    if (!shareUrl || !isShareMetadataReady) return;
    void shareText(shareUrl);
  }, [isShareMetadataReady, shareUrl, shareText]);

  // Native modal header: Token icon + Symbol
  const headerTitle = useCallback(
    () => (
      <XStack gap="$2" alignItems="center">
        <Token size="sm" tokenImageUri={logoURI} symbol={symbol} />
        <SizableText size="$headingLg" numberOfLines={1}>
          {symbol}
        </SizableText>
      </XStack>
    ),
    [symbol, logoURI],
  );

  const headerRight = useCallback(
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

  const openManageWindow = useCallback(
    (type: EManagePositionType.Supply | EManagePositionType.Borrow) => {
      BorrowNavigation.pushToBorrowManagePosition(navigation, {
        accountId,
        indexedAccountId: formIndexedAccountId,
        networkId,
        provider,
        marketAddress,
        reserveAddress,
        symbol,
        logoURI,
        providerDisplayName: marketLabel,
        providerLogoURI: market?.logoURI,
        type,
      });
    },
    [
      accountId,
      formIndexedAccountId,
      logoURI,
      market?.logoURI,
      marketAddress,
      marketLabel,
      navigation,
      networkId,
      provider,
      reserveAddress,
      symbol,
    ],
  );

  const pageFooter = useMemo(() => {
    if (isModalPage || !details) {
      return null;
    }
    const isNativeActionUnsupported = isUnsupportedAaveNativeReserve({
      networkId,
      providerName: provider,
      reserveAddress,
    });
    const canBorrow = Boolean(details.borrow?.canBeBorrowed);
    return (
      <Page.Footer
        onConfirmText={intl.formatMessage({ id: ETranslations.defi_supply })}
        confirmButtonProps={{
          testID: 'borrow-reserve-footer-supply',
          variant: 'primary',
          disabled: isNativeActionUnsupported,
          onPress: () => openManageWindow(EManagePositionType.Supply),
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
                onPress: () => openManageWindow(EManagePositionType.Borrow),
                mb: tabBarHeight,
              },
            }
          : {})}
      />
    );
  }, [
    details,
    intl,
    isModalPage,
    networkId,
    openManageWindow,
    provider,
    reserveAddress,
    tabBarHeight,
  ]);

  // Wide iPad renders the single-column DetailsPart YStack without ReserveDetailsTabs's
  // internal tab scroll view, so Page owns scrolling when gtMd is true.
  return (
    <Page scrollEnabled={gtMd}>
      <Page.Header headerTitle={headerTitle} headerRight={headerRight} />
      <Page.Body pt={bodyPaddingTop}>
        <YStack flex={1}>
          <DetailsPart
            details={details}
            isLoading={isLoading ?? false}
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
      {pageFooter}
    </Page>
  );
};

const PhoneReserveDetailsPage = () => {
  const page = useReservePage();
  const headerHeight = useHeaderHeight();
  const bodyPaddingTop =
    platformEnv.isNativeIOS26Plus && !page.isModalPage ? headerHeight : 0;

  return <ReserveDetailsPhone page={page} bodyPaddingTop={bodyPaddingTop} />;
};

function ReserveDetailsPageWithProvider() {
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');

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
            {isSheetsPhaseOn ? (
              <PhoneReserveDetailsPage />
            ) : (
              <LegacyReserveDetailsPage />
            )}
          </EarnEarningsPeriodProvider>
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default ReserveDetailsPageWithProvider;
