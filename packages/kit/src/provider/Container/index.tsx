import { Suspense, lazy } from 'react';

import { RootSiblingParent } from 'react-native-root-siblings';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import useAppNavigation from '../../hooks/useAppNavigation';
import { useColdStart } from '../../routes/config/coldStartOnboardingState';
import { JotaiContextRootProvidersAutoMount } from '../../states/jotai/utils/JotaiContextStoreMirrorTracker';
import { Bootstrap } from '../Bootstrap';

import { AirGapQrcodeDialogContainer } from './AirGapQrcodeDialogContainer';
import { AppLockBoundary } from './AppLockBoundary';
import { CloudBackupContainer } from './CloudBackupContainer';
import { ColdStartByNotification } from './ColdStartByNotification';
import { CreateAddressContainer } from './CreateAddressContainer';
import { DeviceStageContainerLazy } from './DeviceStageContainer/Lazy';
import { DialogLoadingContainer } from './DialogLoadingContainer';
import { DiskFullWarningDialogContainer } from './DiskFullWarningDialogContainer';
import { ErrorToastContainer } from './ErrorToastContainer';
import { ForceFirmwareUpdateContainer } from './ForceFirmwareUpdateContainer';
import { FullWindowOverlayContainer } from './FullWindowOverlayContainer';
import { GlobalErrorHandlerContainer } from './GlobalErrorHandlerContainer';
import { GlobalWalletConnectModalContainer } from './GlobalWalletConnectModalContainer';
import { HardwareUiStateContainerLazy } from './HardwareUiStateContainer/Lazy';
import InAppNotification from './InAppNotification';
import { IntercomNotificationContainer } from './IntercomNotificationContainer';
import { KeylessWebAutoConnectHashCleanupContainer } from './KeylessWebAutoConnectHashCleanupContainer';
import { LinuxUdevGuideDialogContainer } from './LinuxUdevGuideDialogContainer/LinuxUdevGuideDialogContainer';
import { LocalDbDowngradeDialogContainer } from './LocalDbDowngradeDialogContainer';
import { LocalSecretEnvelopeErrorDialogContainer } from './LocalSecretEnvelopeErrorDialogContainer';
import { MarketWidgetSync } from './MarketWidgetSync';
import { NavigationContainer } from './NavigationContainer';
import PageTrackerContainer from './PageTrackerContainer';
import { PerpsFloatingChartContainer } from './PerpsFloatingChartContainer';
import { PerpsUnifoldDepositTerminalDeliveryContainer } from './PerpsUnifoldDepositTerminalDeliveryContainer';
import { PrevCheckBeforeSendingContainer } from './PrevCheckBeforeSendingContainer';
import { PrimeGlobalEffectLazy } from './PrimeGlobalEffectLazy';
import { PrimeLoginContainerLazy } from './PrimeLoginContainer';
import { RecentFeaturesContainer } from './RecentFeaturesContainer';
import { RookieShareContainerLazy } from './RookieShareContainer/Lazy';
import { SupportPanelContainer } from './SupportPanelContainer';
import { ThirdPartyHardwareUiStateContainerLazy } from './ThirdPartyHardwareUiStateContainer/Lazy';
import { VerifyTxContainer } from './VerifyTxContainer';
import { WalletBackupPreCheckContainerLazy } from './WalletBackupPreCheckContainerLazy';
import { WebPerformanceMonitorContainer } from './WebPerformanceMonitor';

// Lazy on purpose: this host is the startup graph's only sync importer of
// wcPayDialogStore, so deferring it keeps the whole pay entry off the main
// startup graph. The store holds state (not events): a payment link that lands
// before the host is resident is picked up on its first render.
const WalletConnectPayDialogContainerLazy = lazy(() =>
  import('./WalletConnectPayDialogContainer').then((m) => ({
    default: m.WalletConnectPayDialogContainer,
  })),
);

// Lazy, and never mounted in the web dApp, which holds no keys and states the
// terms where wallets are connected: the dialog stays off the startup graph.
const TermsConsentContainerLazy = lazy(() =>
  import('./TermsConsentContainer').then((m) => ({
    default: m.TermsConsentContainer,
  })),
);

function GlobalRootAppNavigationUpdate() {
  const navigation = useAppNavigation();
  appGlobals.$rootAppNavigation = navigation;
  return null;
}

function DetailRouter() {
  const coldStart = useColdStart();
  return (
    <NavigationContainer
      seedColdStartOnboarding={
        coldStart?.state.phase === 'waiting-for-onboarding'
      }
    >
      <InAppNotification />
      <GlobalRootAppNavigationUpdate />
      <JotaiContextRootProvidersAutoMount />
      <IntercomNotificationContainer />
      <SupportPanelContainer />
      <Bootstrap />
      <MarketWidgetSync />
      <FullWindowOverlayContainer />
      <AirGapQrcodeDialogContainer />
      <CreateAddressContainer />
      <PrevCheckBeforeSendingContainer />
      <WalletBackupPreCheckContainerLazy />
      <VerifyTxContainer />
      <HardwareUiStateContainerLazy />
      <ThirdPartyHardwareUiStateContainerLazy />
      <DeviceStageContainerLazy />
      <PrimeLoginContainerLazy />
      <KeylessWebAutoConnectHashCleanupContainer />
      <DialogLoadingContainer />
      <DiskFullWarningDialogContainer />
      <LinuxUdevGuideDialogContainer />
      <LocalDbDowngradeDialogContainer />
      <LocalSecretEnvelopeErrorDialogContainer />
      {platformEnv.isWebDappMode ? null : (
        <Suspense fallback={null}>
          <TermsConsentContainerLazy />
        </Suspense>
      )}
      <CloudBackupContainer />

      {/* <PortalBodyContainer /> */}
      <PageTrackerContainer />
      <RecentFeaturesContainer />
      <ErrorToastContainer />
      <PerpsUnifoldDepositTerminalDeliveryContainer />
      <PerpsFloatingChartContainer />
      <GlobalErrorHandlerContainer />
      <ForceFirmwareUpdateContainer />
      <ColdStartByNotification />
      <PrimeGlobalEffectLazy />
      <WebPerformanceMonitorContainer />
      <RookieShareContainerLazy />
      <Suspense fallback={null}>
        <WalletConnectPayDialogContainerLazy />
      </Suspense>
    </NavigationContainer>
  );
}

export function Container() {
  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('Container render');
  }
  return (
    <RootSiblingParent>
      <AppLockBoundary>
        <GlobalWalletConnectModalContainer />
        <DetailRouter />
      </AppLockBoundary>
    </RootSiblingParent>
  );
}
