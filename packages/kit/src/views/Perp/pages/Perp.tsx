import { useCallback, useEffect, useRef, useState } from 'react';

import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import {
  Page,
  SizableText,
  Stack,
  XStack,
  YStack,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { HeaderIconButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { usePerpsActivePositionAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsSavedTradingUiMode,
  usePerpsTradingUiMode,
} from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode';
import {
  useAccountIsAutoCreatingAtom,
  useIndexedAccountAddressCreationStateAtom,
  usePerpsAbstractionModeAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountStatusAtom,
  usePerpsComputedAccountValueAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { DOWNLOAD_MOBILE_APP_URL } from '@onekeyhq/shared/src/config/appConfig';
import { FLOAT_NAV_BAR_Z_INDEX } from '@onekeyhq/shared/src/consts/zIndexConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { consumePerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import type {
  EPerpPageEnterSource,
  IPerpTradingModeAnalytics,
} from '@onekeyhq/shared/src/logger/scopes/perp/type';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { LazyPageContainer } from '../../../components/LazyPageContainer';
import { TabPageHeader } from '../../../components/TabPageHeader';
import { useNativePerpFeatureGuard } from '../../../hooks/usePerpFeatureGuard';
import { PerpContentFooter } from '../components/PerpContentFooter';
import { PerpsActivityCenterAction } from '../components/PerpsActivityCenterAction';
import { PerpSettingsButton } from '../components/PerpSettingsButton';
import { PerpsGlobalEffects } from '../components/PerpsGlobalEffects';
import {
  PerpsMobileMode,
  PerpsMobileModeSelector,
} from '../components/Simple/PerpsMobileMode';
import { PerpsHeaderRight } from '../components/TradingPanel/components/PerpsHeaderRight';
import { resetPerpsRecallImpressions } from '../hooks/usePerpsRecallEntry';
import { PerpDesktopLayout } from '../layouts/PerpDesktopLayout';
import {
  PerpMobileLayout,
  PerpMobilePagerLayout,
} from '../layouts/PerpMobilePagerLayout';
import { PerpsAccountSelectorProviderMirror } from '../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import { useIsPerpPairOverOtherTab } from '../PerpTabLayout/perpTabLayoutState';
import { PerpSimpleLayout } from '../router/simplePerpPages';
import { PerpTestIDs } from '../testIDs';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../utils/mobileLayoutTrace';
import { buildPerpAccountStatusAnalyticsParams } from '../utils/perpAccountStatusAnalytics';
import { preloadPerpsDepositSelectTokenModal } from '../utils/preloadPerpsDepositSelectTokenModal';
import { preloadPerpsDepositWithdrawModal } from '../utils/preloadPerpsDepositWithdrawModal';
import { preloadPerpsMobileMarketPage } from '../utils/preloadPerpsMobileMarketPage';
import { preloadPerpsMobileTokenSelectorPage } from '../utils/preloadPerpsTokenSelector';

import { ExtPerp, shouldOpenExpandExtPerp } from './ExtPerp';

import type { LayoutChangeEvent } from 'react-native';

const PERP_NATIVE_HEADER_TOP_OFFSET = 20;

// Pro mode on iOS/Android uses the pager layout; a dev setting keeps the
// scroll layout available for comparison and as a fallback.
function PerpNativeProLayout() {
  const [devSettings] = useDevSettingsPersistAtom();
  return devSettings.enabled &&
    devSettings.settings?.usePerpsLegacyMobileLayout ? (
    <PerpMobileLayout />
  ) : (
    <PerpMobilePagerLayout />
  );
}

function PerpLayout() {
  const { gtMd } = useMedia();
  if (!platformEnv.isNative) {
    return gtMd ? <PerpDesktopLayout /> : <PerpMobileLayout />;
  }
  return (
    <PerpsMobileMode>
      {(mode) =>
        mode === 'simple' ? <PerpSimpleLayout /> : <PerpNativeProLayout />
      }
    </PerpsMobileMode>
  );
}

function PerpBodyContent() {
  return (
    <Stack position="relative" flex={1}>
      <PerpLayout />
      <PerpContentFooter />
    </Stack>
  );
}

function PerpAnalyticsTracker() {
  const isPairOverOtherTab = useIsPerpPairOverOtherTab();
  const isFocused = useIsFocused() || isPairOverOtherTab;
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const [accountIsAutoCreating] = useAccountIsAutoCreatingAtom();
  const [indexedAccountAddressCreationState] =
    useIndexedAccountAddressCreationStateAtom();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [accountLoadingInfo] = usePerpsAccountLoadingInfoAtom();
  const [computedAccountValue] = usePerpsComputedAccountValueAtom();
  const [positionsState] = usePerpsActivePositionAtom();
  const [abstractionMode] = usePerpsAbstractionModeAtom();
  const tradingUiMode = usePerpsSavedTradingUiMode();
  const [{ mobileTradingModeOrigin, mobileTradingModeSource }] =
    usePerpsCustomSettingsAtom();
  const firedRef = useRef(false);
  const trackedAccountSnapshotsRef = useRef(new Set<string>());
  const [pageSession, setPageSession] = useState<{
    source: EPerpPageEnterSource;
  }>();

  const startPageSession = useCallback(() => {
    if (!firedRef.current) {
      firedRef.current = true;
      trackedAccountSnapshotsRef.current.clear();
      const source = consumePerpPageEnterSource();
      setPageSession({ source });
    }
    return () => {
      firedRef.current = false;
      // The next visit has a source of its own, which its events wait for.
      setPageSession(undefined);
      resetPerpsRecallImpressions();
    };
  }, []);
  useFocusEffect(startPageSession);
  useEffect(
    () => (isPairOverOtherTab ? startPageSession() : undefined),
    [isPairOverOtherTab, startPageSession],
  );

  // A mode change during a visit must not create another page view.
  const reportedSession = useRef<typeof pageSession>(undefined);
  useEffect(() => {
    if (!isFocused || !pageSession || !tradingUiMode) {
      return;
    }
    const origin = platformEnv.isNative
      ? (mobileTradingModeOrigin ?? 'saved')
      : 'platformDefault';
    const modeInfo: IPerpTradingModeAnalytics = {
      tradingUiMode,
      tradingUiModeOrigin: origin,
      tradingUiModeSource: platformEnv.isNative
        ? (mobileTradingModeSource ?? origin)
        : origin,
    };
    if (reportedSession.current !== pageSession) {
      reportedSession.current = pageSession;
      defaultLogger.perp.common.perpPageView({
        source: pageSession.source,
        walletType: activePerpsAccount.walletType ?? 'unknown',
        ...modeInfo,
      });
    }
    if (
      !activePerpsAccount.accountAddress &&
      !activePerpsAccount.indexedAccountId &&
      !activePerpsAccount.accountId
    ) {
      return;
    }
    const params = buildPerpAccountStatusAnalyticsParams({
      source: pageSession.source,
      walletType: activePerpsAccount.walletType ?? 'unknown',
      accountStatus: perpsAccountStatus,
      selectAccountLoading: accountLoadingInfo.selectAccountLoading,
      accountCreationPending: Boolean(
        activePerpsAccount.indexedAccountId &&
        (accountIsAutoCreating?.indexedAccountId ===
          activePerpsAccount.indexedAccountId ||
          indexedAccountAddressCreationState?.indexedAccountId ===
            activePerpsAccount.indexedAccountId),
      ),
      computedAccountValue,
      positionsState,
      abstractionMode,
    });
    if (!params) {
      return;
    }
    const accountKey =
      activePerpsAccount.indexedAccountId ??
      activePerpsAccount.accountId ??
      activePerpsAccount.accountAddress?.toLowerCase() ??
      params.snapshotStatus;
    if (trackedAccountSnapshotsRef.current.has(accountKey)) {
      return;
    }
    trackedAccountSnapshotsRef.current.add(accountKey);
    defaultLogger.perp.common.perpAccountStatus({ ...params, ...modeInfo });
  }, [
    abstractionMode,
    activePerpsAccount.accountAddress,
    activePerpsAccount.accountId,
    activePerpsAccount.indexedAccountId,
    activePerpsAccount.walletType,
    accountIsAutoCreating?.indexedAccountId,
    accountLoadingInfo.selectAccountLoading,
    computedAccountValue,
    isFocused,
    indexedAccountAddressCreationState?.indexedAccountId,
    mobileTradingModeOrigin,
    mobileTradingModeSource,
    tradingUiMode,
    pageSession,
    perpsAccountStatus,
    positionsState,
  ]);

  return null;
}

function PerpContent() {
  const themeVariant = useThemeVariant();
  const { gtMd } = useMedia();
  const isSimpleMode = usePerpsTradingUiMode() === 'simple';
  const pageBackground =
    isSimpleMode && themeVariant === 'light' ? '$bgSubdued' : '$bgApp';
  const headerRowHeight = platformEnv.isNativeIOS && isSimpleMode ? 56 : 44;
  // Both iOS modes center the header content at safe-area top + 28.
  const headerTopPadding = platformEnv.isNativeIOS && !isSimpleMode ? 26 : 20;
  const { top: safeAreaTop } = useSafeAreaInsets();
  const resolvedSafeAreaTop =
    safeAreaTop || initialWindowMetrics?.insets.top || 0;
  const headerLayoutRef = useRef<IPerpsMobileLayoutTraceRect | undefined>(
    undefined,
  );

  useEffect(() => {
    if (platformEnv.isNative) {
      void preloadPerpsMobileMarketPage();
      void preloadPerpsMobileTokenSelectorPage();
      void preloadPerpsDepositWithdrawModal();
      void preloadPerpsDepositSelectTokenModal();
    }
  }, []);

  const fallbackTabPageHeight = platformEnv.isNative
    ? resolvedSafeAreaTop +
      headerRowHeight +
      headerTopPadding -
      PERP_NATIVE_HEADER_TOP_OFFSET
    : 92;
  const [measuredTabPageHeight, setMeasuredTabPageHeight] = useState<
    number | undefined
  >();
  const tabPageHeight = measuredTabPageHeight ?? fallbackTabPageHeight;
  const handleTabPageLayout = useCallback((e: LayoutChangeEvent) => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const height = e.nativeEvent.layout.height - PERP_NATIVE_HEADER_TOP_OFFSET;
    setMeasuredTabPageHeight((prev) =>
      prev === undefined || Math.abs(prev - height) > 0.5 ? height : prev,
    );
    const rect = getPerpsMobileLayoutTraceRect(e);
    if (isPerpsMobileLayoutTraceRectChanged(headerLayoutRef.current, rect)) {
      tracePerpsMobileLayout('nativeHeader.layout', {
        rect,
        reservedHeight: height,
        platform: platformEnv.isNativeIOS ? 'ios' : 'native',
      });
      headerLayoutRef.current = rect;
    }
  }, []);
  const intl = useIntl();
  const handleDownloadApp = useCallback(() => {
    openUrlExternal(DOWNLOAD_MOBILE_APP_URL);
  }, []);
  const headerLeftItems = (
    <XStack alignItems="center" gap="$1">
      <SizableText size="$headingXl">
        {intl.formatMessage({ id: ETranslations.global_perp })}
      </SizableText>
      {platformEnv.isNative ? (
        <PerpsAccountSelectorProviderMirror>
          <PerpsProviderMirror>
            <PerpsMobileModeSelector />
          </PerpsProviderMirror>
        </PerpsAccountSelectorProviderMirror>
      ) : null}
    </XStack>
  );
  const headerRightItems = (
    <PerpsAccountSelectorProviderMirror perfDebugName="perp-header">
      <PerpsProviderMirror>
        <PerpsHeaderRight />
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );

  const header = (
    <TabPageHeader
      sceneName={EAccountSelectorSceneName.home}
      tabRoute={ETabRoutes.Perp}
      headerPx="$4"
      headerHeight={headerRowHeight}
      customHeaderLeftItems={headerLeftItems}
      customHeaderRightItems={headerRightItems}
      customToolbarItems={
        <>
          {!gtMd && !platformEnv.isNative ? (
            <PerpsActivityCenterAction size="small" />
          ) : null}
          <PerpSettingsButton
            testID={PerpTestIDs.HeaderSettingsButton}
            showActivityCenterEntry={
              platformEnv.isNative || (gtMd && !platformEnv.isWebDappMode)
            }
            showGuideEntry
          />
          <HeaderIconButton
            icon="DownloadOutline"
            size="small"
            title={intl.formatMessage({
              id: ETranslations.global_download_app,
            })}
            onPress={handleDownloadApp}
          />
        </>
      }
    />
  );

  return (
    <Page backgroundColor={pageBackground}>
      {platformEnv.isNative ? (
        <>
          <Stack h={tabPageHeight} />
          <YStack
            position="absolute"
            top={-PERP_NATIVE_HEADER_TOP_OFFSET}
            left={0}
            bg={pageBackground}
            pt={headerTopPadding}
            width="100%"
            onLayout={handleTabPageLayout}
            zIndex={FLOAT_NAV_BAR_Z_INDEX}
          >
            {header}
          </YStack>
        </>
      ) : (
        header
      )}
      <Page.Body>
        <LazyPageContainer>
          <PerpBodyContent />
        </LazyPageContainer>
      </Page.Body>
    </Page>
  );
}

function PerpView() {
  return shouldOpenExpandExtPerp ? (
    <ExtPerp />
  ) : (
    <>
      <PerpsGlobalEffects />
      <PerpAnalyticsTracker />
      <PerpContent />
    </>
  );
}

function ExtPerpNull() {
  const isFocused = useIsFocused();
  return isFocused ? <ExtPerp /> : null;
}

export default function Perp() {
  const canRenderPerp = useNativePerpFeatureGuard();

  if (!canRenderPerp) {
    return shouldOpenExpandExtPerp ? <ExtPerpNull /> : null;
  }

  return (
    <PerpsAccountSelectorProviderMirror perfDebugName="perp-route">
      <PerpsProviderMirror>
        <PerpView />
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );
}
