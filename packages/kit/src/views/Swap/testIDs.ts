export const SwapTestIDs = {
  // Page
  pageContainer: 'swap-content-container', // preserve existing
  typeTab: (type: string) => `swap-type-tab-${type}`,

  // Token selection
  fromTokenSelector: 'swap-from-token-selector',
  toTokenSelector: 'swap-to-token-selector',
  tokenSelectorSeeAll: 'swap-token-selector-see-all',
  switchTokensButton: 'swap-switch-tokens-button',

  // Amount
  fromAmountInput: 'swap-from-amount-input',
  toAmountInput: 'swap-to-amount-input',
  maxButton: 'swap-max-button',
  balanceRefreshButton: 'swap-balance-refresh-button',
  balanceDetailsButton: 'swap-balance-details-button',
  amountKeypad: 'swap-amount-keypad',
  amountShortcut: (stage: number) => `swap-amount-shortcut-${stage}`,
  amountKeypadClose: 'swap-amount-keypad-close',
  // The page's button, copied into the keypad where the keys would cover it
  keypadSlotAction: 'swap-keypad-slot-action',

  // Actions
  swapButton: 'swap-action-button',
  approveButton: 'swap-approve-button',
  kLineButton: 'swap-kline-button',
  kLineChart: 'swap-kline-chart',
  kLineModal: 'swap-kline-modal',
  settingsButton: 'swap-settings-button',
  activityHubSettingsItem: 'swap-activity-hub-settings-item',

  // Slippage
  slippageSelector: 'swap-slippage-selector',
  slippageOption: (value: string) => `swap-slippage-${value}`,
  slippageCustomInput: 'swap-slippage-custom-input',

  // Provider
  unavailableProvidersToggle: 'swap-unavailable-providers-toggle',
  providerSelector: 'swap-provider-selector',
  quoteDetailsToggle: 'swap-quote-details-toggle',
  providerItem: (name: string) => `swap-provider-${name}`,
  tipsContainer: 'swap-tips-container',

  // Pro
  proContainer: 'swap-pro-container',
  proTokenSelector: 'swap-pro-token-selector',
  proPrice: 'swap-pro-price',
  proTransactionList: 'swap-pro-transaction-list',
  proPositionListHeader: 'Swap-Pro-Position-List-Header', // preserve existing
  proBuySellGroup: 'swap-pro-buy-sell-group',
  proSearchTokenList: 'swap-pro-search-token-list',

  // Stock
  stockBuyTab: 'swap-stock-buy-tab',
  stockSellTab: 'swap-stock-sell-tab',
  stockAmountInputSkeleton: 'swap-stock-amount-input-skeleton',
  stockIncomingFunds: 'swap-stock-incoming-funds',
  stockTradeHeaderSkeleton: 'swap-stock-trade-header-skeleton',
  stockEstimatedReceive: 'swap-stock-estimated-receive',
  stockMobileContainer: 'swap-stock-mobile-container',
  stockMarketTokenHeader: 'swap-stock-market-token-header',
  stockMobileVariantRow: 'swap-stock-mobile-variant-row',
  stockVariantRetry: 'swap-stock-variant-retry',
  stockMarketPanel: 'swap-stock-market-panel',
  stockMarketDataGrid: 'swap-stock-market-data-grid',
  stockTokenDetails: 'swap-stock-token-details',
  stockTokenIssuerOpen: 'swap-stock-token-issuer-open',
  stockTokenContractCopy: 'swap-stock-token-contract-copy',
  stockTokenContractOpen: 'swap-stock-token-contract-open',
  stockTokenRatioInfo: 'swap-stock-token-ratio-info',
  stockTokenRatioDialog: 'swap-stock-token-ratio-dialog',
  stockTokenRatioDialogClose: 'swap-stock-token-ratio-dialog-close',
  stockTokenDetailsLoading: 'swap-stock-token-details-loading',
  stockChartLoading: 'swap-stock-chart-loading',
  stockChartContent: 'swap-stock-chart-content',
  stockChartEmpty: 'swap-stock-chart-empty',
  stockChartError: 'swap-stock-chart-error',
  stockChartRetry: 'swap-stock-chart-retry',
  stockTradeStatusAlert: 'swap-stock-trade-status-alert',

  // Limit order
  limitPriceInput: 'swap-limit-price-input',
  limitOrderItem: (index: number) => `swap-limit-order-${index}`,

  // History
  historyButton: 'swap-history-button',
  pendingHistoryList: 'swap-pending-history-list',

  // Incognito / recipient
  incognitoModeSwitch: 'swap-incognito-mode-switch',
  incognitoRecipientPickerButton: 'swap-incognito-recipient-picker-button',

  // Action footer
  actionPrimaryButton: 'swap-action-primary-button',
} as const;
