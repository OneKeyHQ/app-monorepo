const TRAVEL_MODE_ALLOWED_METHODS: Readonly<
  Record<string, ReadonlySet<string>>
> = {
  $root: new Set(['getAtomStates', 'setAtomValue']),
  accountSelector: new Set([
    // These init guards only access background-owned in-memory counters.
    'beginAccountSelectorStorageInit',
    'getRawData',
    'getSelectedAccount',
    'getSelectedAccountWriteIntentEpoch',
    'getSelectedAccountsMap',
    'isAccountSelectorStorageInitGenerationCurrent',
  ]),
  browserTabs: new Set(['getRawData']),
  marketTokenPreference: new Set(['getPreference']),
  perp: new Set([
    'getAllDexsAssetCtxsSnapshotCache',
    'getOrderBookTickOptions',
    'getPerpData',
  ]),
  swapConfigs: new Set([
    'getBridgeProviderManager',
    'getSwapProviderManager',
    'getSwapUserCloseTips',
    'setBridgeProviderManager',
    'setSwapProviderManager',
  ]),
  swapNetworksSort: new Set(['getRawData', 'setRawData']),
  swapProSelectToken: new Set([
    'getSwapProSelectToken',
    'setSwapProSelectToken',
  ]),
  serviceAccount: new Set([
    'clearAccountCache',
    'getAllHdHwQrWallets',
    'getSingletonAccountsOfWallet',
    'getWallets',
  ]),
  serviceAccountSelector: new Set([
    'buildActiveAccountInfoFromSelectedAccount',
    'fixDeriveTypesForInitAccountSelectorMap',
    'getGlobalDeriveType',
    'mergeHomeDataToSwapMap',
    'shouldUseGlobalDeriveType',
  ]),
  serviceApp: new Set(['isAppLocked', 'prepareAppRestart', 'restartApp']),
  serviceDiscovery: new Set([
    'buildWebsiteIconUrl',
    'fetchDiscoveryHomePageData',
    'getBookmarkData',
    // Checks only the format of typed browser text: no storage, network or
    // wallet access. Browser web searches wait for it.
    'isWalletSecretSearchInput',
  ]),
  serviceHyperliquid: new Set([
    'cancelPendingActiveAssetChange',
    'changeActiveAsset',
    'changeActivePerpsAccount',
    'clearActiveAssetCtxForActiveAssetChange',
    'getActiveTradeInstrumentTarget',
    'getL2BookSnapshotCache',
    'getRecentSpotAssetCtxsMap',
    'getSpotMeta',
    'getTokenSearchAliases',
    'getTradingUniverse',
    'hydrateActiveAssetCtxSnapshotCache',
    'prepareInitialSymbolSelect',
    'refreshActiveAssetCtxSnapshot',
    'refreshSpotMeta',
    'refreshTradingMeta',
    'restoreActiveAssetAfterFailedChange',
    'setActiveOrderBookOptions',
    'setTradingModeForActiveAssetChange',
    'updatePerpsConfigByServer',
    'updatePerpsConfigByServerSilently',
    'updatePerpsConfigByServerWithCache',
  ]),
  serviceHyperliquidSubscription: new Set([
    'connect',
    'disableSubscriptionsHandler',
    'disconnect',
    'enableSubscriptionsHandler',
    'forceReloadCandlesWebview',
    'getSubscriptionsHandlerDisabledCount',
    'pauseSubscriptions',
    'reconnect',
    'recoverSubscriptionsAfterLivenessProof',
    'refreshAllPerpsData',
    'requestAllDexsAssetCtxsSnapshot',
    'resumeSubscriptions',
    'setRouteSubscriptionState',
    'updateSubscriptions',
  ]),
  serviceMarket: new Set(['fetchMarketAssetList']),
  serviceMarketV2: new Set([
    'fetchMarketBannerList',
    'fetchMarketBannerPerpsTokenList',
    'fetchMarketBannerTokenList',
    'fetchMarketBannerStockTokenList',
    'fetchMarketBasicConfig',
    'fetchMarketChains',
    'fetchMarketPerpsTokenList',
    'fetchMarketStockBatch',
    'fetchMarketStockList',
    'fetchMarketTokenList',
    'fetchMarketTokenListBatch',
    // The background-owned writer strips identities in masked runtimes.
    'setMarketWidgetConfiguration',
  ]),
  serviceNetwork: new Set([
    'getAllNetworkIds',
    'getDeriveInfoItemsOfNetwork',
    'getDeriveTypeOrFallbackToGlobal',
    'getGlobalDeriveTypeOfNetwork',
  ]),
  servicePassword: new Set([
    'cancelPasswordPromptDialog',
    'checkLockStatus',
    'encodeSensitiveText',
    'lockApp',
    'promptPasswordVerify',
    'refreshHyperLiquidAgentPasswordStatus',
    'rejectPasswordPromptDialog',
    'resetPasswordStatus',
    'resolvePasswordPromptDialog',
    'unLockApp',
    'verifyPassword',
    'verifyPasswordFromInput',
    'waitPasswordEncryptorReady',
  ]),
  servicePrimeTransfer: new Set(['isInTransferImportOrBackupRestoreFlow']),
  serviceSetting: new Set([
    'refreshLastActivity',
    'setCurrency',
    'setHapticFeedbackEnabled',
    'setLocale',
    'setSelectedBrowserTab',
    'setTheme',
  ]),
  serviceSwap: new Set([
    'checkStableCoinsList',
    'cleanApprovingInterval',
    'cleanSpeedSwapApprovingInterval',
    'fetchSwapConfigs',
    'fetchSwapNativeTokenConfig',
    'fetchSwapNetworks',
    'fetchSwapProviderSupportNetworks',
    'fetchSpeedSwapConfig',
    'fetchSwapTokenDetails',
    'fetchSwapTokens',
    'fetchSwapTokensByHex64Contract',
    'fetchSwapTips',
    'getSwapProviderManager',
    'markAllSwapHistoryPreviewRead',
    'swapHistoryStatusFetchLoop',
    'swapLimitOrdersFetchLoop',
    'swapRecentTokenSync',
  ]),
  serviceStaking: new Set([
    'getAvailableAssets',
    'getAvailableAssetsV2',
    'getBlockRegion',
    'getEarnPageBannerList',
    'getEarnPageBannerListFromCache',
    'getFAQListForHome',
  ]),
  // Its table and map stores skip persistence while Travel Mode masks it.
  serviceTradingViewNativeLayouts: new Set([
    'loadLayouts',
    'saveLayoutChanges',
  ]),
  serviceTravelMode: new Set([
    'enterPage',
    'leavePage',
    'requestPageAdmission',
    'retryRestart',
    'setEnabled',
  ]),
};

function normalizeServiceName(serviceName: string): string | undefined {
  if (serviceName === '') {
    return '$root';
  }
  const parts = serviceName.split('@');
  if (parts.length === 1) {
    return parts[0] || undefined;
  }
  if (parts.length === 2 && parts[0] && parts[1]) {
    return parts[1];
  }
  return undefined;
}

export function shouldRejectTravelModeServiceCall({
  methodName,
  serviceName,
}: {
  methodName: string;
  serviceName: string;
}): boolean {
  const normalizedServiceName = normalizeServiceName(serviceName);
  if (!normalizedServiceName) {
    return true;
  }
  const allowedMethods = TRAVEL_MODE_ALLOWED_METHODS[normalizedServiceName];
  return !allowedMethods?.has(methodName);
}

export function isTravelModeRecoveryServiceCall({
  methodName,
  serviceName,
}: {
  methodName: string;
  serviceName: string;
}): boolean {
  return (
    normalizeServiceName(serviceName) === 'serviceTravelMode' &&
    methodName === 'retryRestart'
  );
}
