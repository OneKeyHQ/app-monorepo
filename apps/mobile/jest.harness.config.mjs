export const LSE_MMKV_RESTART_TEST_PATH_PATTERN =
  'apps/mobile/e2e/local-secret-envelope-mmkv-restart\\.(write|read)\\.harness\\.ts';

/** @type {import('jest').Config} */
export default {
  preset: 'react-native-harness',
  globalSetup: '<rootDir>/harness/globalSetup.mjs',
  globalTeardown: '<rootDir>/harness/globalTeardown.mjs',
  // rootDir defaults to apps/mobile/ (config file location).
  // rn-harness.config.mjs must be findable from rootDir, so we keep the default.
  // Use roots to include monorepo packages for cross-package test discovery.
  roots: [
    '<rootDir>',
    '<rootDir>/../../packages/shared/src',
    '<rootDir>/../../packages/core/src',
    '<rootDir>/../../packages/kit/src',
    '<rootDir>/../../packages/kit-bg/src',
  ],
  setupFilesAfterEnv: ['<rootDir>/jest-harness-setup.ts'],
  testMatch: [
    // Harness-specific smoke tests
    '**/*.harness.{ts,tsx,js,jsx}',
    // Existing unit tests from packages
    '**/*.test.{ts,tsx}',
  ],
  testPathIgnorePatterns: [
    'packages/kit/src/views/Market/MarketDetailV2/components/MarketDetailEmbeddedSwap\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketHomeV2/components/MarketStockList/hooks/useToMarketStockDetailPage\\.test\\.tsx',
    // The two-phase MMKV suite has a dedicated config that guarantees write,
    // native app restart, then read ordering.
    LSE_MMKV_RESTART_TEST_PATH_PATTERN,
    // Keep harness tests in apps/mobile/e2e discoverable; only ignore the
    // perf guard that runs under its own Jest setup.
    'apps/mobile/e2e/perf-regression-guard\\.test\\.js',
    // Same chain ignores as root jest.config.js
    'packages/core/src/chains/ada',
    'packages/core/src/chains/algo',
    'packages/core/src/chains/apt',
    'packages/core/src/chains/bch',
    'packages/core/src/chains/cfx',
    'packages/core/src/chains/doge',
    'packages/core/src/chains/dot',
    'packages/core/src/chains/fil',
    'packages/core/src/chains/kaspa',
    'packages/core/src/chains/ltc',
    'packages/core/src/chains/near',
    'packages/core/src/chains/nexa',
    'packages/core/src/chains/stc',
    'packages/core/src/chains/xmr',
    'packages/core/src/chains/xrp',
    // These files declare @jest-environment jsdom and rely on DOM/JSDOM
    // semantics. The React Native harness runs on-device Hermes, so keep them
    // on the normal Jest path instead of hanging the native runner.
    'packages/components/src/hooks/useNetInfo\\.test\\.tsx',
    'packages/kit/src/components/AppUpdate/useAppUpdate\\.test\\.ts',
    'packages/kit/src/components/AppUpdate/AppUpdateForeground\\.test\\.tsx',
    'packages/kit/src/hooks/usePromiseResult\\.test\\.tsx',
    'packages/kit/src/provider/SplashProvider\\.test\\.ts',
    'packages/kit/src/states/jotai/contexts/earn/actions\\.test\\.tsx',
    'packages/kit/src/views/Discovery/hooks/useSearchModalData\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketDetailV2/components/InformationTabs/components/TransactionsHistory/hooks/useTransactionsWebSocket\\.test\\.ts',
    'packages/kit/src/views/Market/MarketDetailV2/components/SwapPanel/MarketSwapReviewDialog\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketDetailV2/components/SwapPanel/MarketSwapReviewInitializer\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketDetailV2/components/SwapPanel/SwapPanelContent\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketDetailV2/components/SwapPanel/components/TokenInputSection/QuickAmountSelector\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useMarketSwapReviewActions\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useSpeedSwapActions\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketDetailV2/components/MarketDetailEmbeddedSwap\\.test\\.tsx',
    'packages/kit/src/views/Market/MarketHomeV2/components/MarketStockList/hooks/useToMarketStockDetailPage\\.test\\.tsx',
    'packages/kit/src/views/Market/hooks/useMarketWSSubscriptionRecovery\\.test\\.ts',
    'packages/kit/src/views/ScanQrCode/components/ScanCamera/(?:index|useScanCameras)\\.desktop\\.test\\.tsx?$',
    'packages/kit/src/views/Onboarding/pages/ImportWallet/hooks/useImportAddressForm\\.test\\.tsx',
    'packages/kit/src/views/Onboardingv2/pages/ConfirmPinPage\\.test\\.tsx',
    'packages/kit/src/views/Prime/hooks/usePrimePaymentMethods\\.web-embed\\.test\\.ts$',
    'packages/kit/src/views/Prime/pages/PrimeFeatures/PrimeFeatureVideo(?:Player\\.native)?\\.test\\.tsx',
    // Needs jest.isolateModules to give each case a fresh cache singleton.
    'packages/kit/src/views/Prime/pages/PrimeFeatures/primeFeatureVideoCache\\.test\\.ts',
    'packages/kit/src/views/ReferFriends/hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus\\.test\\.tsx',
    'packages/kit/src/views/ReferFriends/hooks/useWalletBoundReferralCode/useWalletBoundReferralCode\\.test\\.tsx',
    'packages/kit/src/views/ReferFriends/pages/RewardDistributionHistory/hooks/usePayoutAddressRow\\.test\\.tsx',
    'packages/kit/src/views/ReferFriends/pages/RewardDistributionHistory/hooks/usePayoutHistoryData\\.test\\.tsx',
    'packages/kit/src/views/Setting/pages/Notifications/ManageAccountActivity\\.test\\.tsx',
    'packages/kit/src/views/ScanQrCode/utils/scanFromURLAsync/index\\.web\\.test\\.ts$',
    'packages/kit/src/views/Swap/hooks/useSwapIncognitoRecipientInput\\.test\\.ts',
    'packages/kit/src/views/Swap/pages/components/SwapReviewDialog\\.test\\.tsx',
    // Boot recovery, TravelMode recovery, and native storage bootstrap Jest-only
    // suites rely on @jest-environment jsdom and/or jest.mock/jest.doMock/
    // jest.resetModules, which are incompatible with on-device Hermes harness.
    'apps/mobile/src/backgroundThread/NativeStorageBootstrapRoot(?:\\.[^/]+)?\\.test\\.tsx$',
    'apps/mobile/src/backgroundThread/backgroundEntryOrder\\.test\\.ts$',
    'packages/components/src/layouts/Page/BasicPage\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/components/Password/components/PasswordVerify\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/components/TradingView/TradingViewNative/TradingViewNativePresentation\\.ios\\.test\\.tsx$',
    'packages/kit/src/provider/AppResetStartupGate\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/provider/Container/AppStateLockContainer/index\\.test\\.tsx$',
    'packages/kit/src/provider/Container/AppStateLockContainer/components/AppStateContainer/index\\.test\\.tsx$',
    'packages/kit/src/provider/Container/NavigationContainer\\.bootRecovery\\.test\\.tsx$',
    'packages/kit/src/views/AssetDetails/pages/NativeMarketDetail/index\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/views/Earn/components/EarnLazyPageFallback\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/views/Market/LegacyMarketDetailRoute(?:\\.[^/]+)?\\.test\\.tsx$',
    'packages/kit/src/views/Market/MarketDetailV2/MarketDetailV2\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/views/Market/MarketHomeV2/MarketHomeV2\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/views/Onboardingv2/pages/CreatePasscodePage\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/kit/src/views/Swap/pages/modal/SwapLazyMarketModal\\.bootRecovery\\.native\\.test\\.tsx$',
    'packages/shared/src/modules/BootRecovery/index\\.native\\.test\\.ts$',
    'packages/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout\\.native\\.test\\.ts$',
    'packages/shared/src/storage/nativeStorageExecutor\\.test\\.ts$',
    'packages/kit/src/views/UniversalSearch/components/SearchResultItems/UniversalSearchDappItem\\.test\\.tsx',
  ],
};
