export const PerpTestIDs = {
  // -- Settings --
  HeaderSettingsButton: 'perp-header-settings-button',
  MobileSettingsButton: 'perp-mobile-settings-button',
  MobileSettingsFeatureDot: 'perp-mobile-settings-feature-dot',
  MobileChartPositionSetting: 'perp-mobile-chart-position-setting',
  MobileChartPositionControl: 'perp-mobile-chart-position-control',
  MobileLayoutSettingsButton: 'perp-mobile-layout-settings-button',
  MobileLayoutSettingsFeatureDot: 'perp-mobile-layout-settings-feature-dot',
  MobileLayoutSettingsPage: 'perp-mobile-layout-settings-page',
  MobileChartPositionOption: (position: string) =>
    `perp-mobile-chart-position-option-${position}`,

  // -- Market selector --
  CollapseMarketSidebar: 'perp-collapse-market-sidebar',
  ExpandMarketSidebar: 'perp-expand-market-sidebar',
  CollapseOrderBook: 'perp-collapse-order-book',
  ExpandOrderBook: 'perp-expand-order-book',
  TokenSelector: 'perp-token-selector',
  TokenSelectorMobile: 'perp-token-selector-mobile',
  TokenSelectorSearch: 'perp-token-selector-search',
  TokenSelectorRow: (coin: string) =>
    `perp-token-selector-row-${coin.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
  TokenSelectorQuickAddCheckbox: (coin: string) =>
    `perp-token-selector-quick-add-checkbox-${coin.toLowerCase()}`,
  ActiveDexBadge: 'perp-active-dex-badge',
  TokenSelectorDexBadge: (coin: string) =>
    `perp-token-selector-${coin.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-dex-badge`,

  // -- Trading form: margin & leverage --
  MarginModeSelector: 'perp-margin-mode-selector',
  LeverageSelector: 'perp-leverage-selector',

  // -- Trading form: order type --
  OrderTypeSelector: 'perp-order-type-selector',
  OrderTypeMarketTab: 'perp-order-type-market-tab',
  OrderTypeLimitTab: 'perp-order-type-limit-tab',
  OrderTypeTriggerTab: 'perp-order-type-trigger-tab',
  OrderTypeInfoButton: 'perp-order-type-info-button',

  // -- Trading form: price inputs --
  PriceInput: 'perp-price-input',
  TriggerPriceInput: 'perp-trigger-price-input',
  ExecutionPriceInput: 'perp-execution-price-input',
  BBOToggleButton: 'perp-bbo-toggle-button',

  // -- Trading form: size input --
  SizeInput: 'perp-size-input',
  SizeSlider: 'perp-size-slider',

  // -- Trading form: TP/SL --
  TpslCheckbox: 'perp-tpsl-checkbox',
  TpInput: 'perp-tp-input',
  SlInput: 'perp-sl-input',
  TriggerReduceOnlyCheckbox: 'perp-trigger-reduce-only-checkbox',
  StandardReduceOnlyCheckbox: 'perp-standard-reduce-only-checkbox',

  // -- Trading buttons: side toggle + place order --
  TradeSideToggle: 'perp-trade-side-toggle',
  LongButton: 'perp-long-button',
  ShortButton: 'perp-short-button',
  PlaceOrderButton: 'perp-place-order-button',
  EnableTradingButton: 'perp-enable-trading-button',
  ConnectWalletButton: 'perp-connect-wallet-button',

  // -- Deposit --
  DepositButton: 'perp-deposit-button',
  MobileDepositButton: 'perp-trading-form-mobile-deposit-button',
  MarginToastDepositButton: 'perp-margin-toast-deposit-button',

  // -- Order info panel tabs --
  PositionsTab: 'perp-positions-tab',
  OpenOrdersTab: 'perp-open-orders-tab',
  TradesHistoryTab: 'perp-trades-history-tab',
  AccountTab: 'perp-account-tab',

  // -- Account overview --
  MarginRatioRiskButton: 'perp-margin-ratio-risk-button',
  MarginRatioRiskDialog: 'perp-margin-ratio-risk-dialog',

  // -- Positions list --
  PositionRow: 'perp-position-row',
  PositionCloseMarketButton: 'perp-position-close-market-button',
  PositionCloseLimitButton: 'perp-position-close-limit-button',
  PositionSetTpslButton: 'perp-position-set-tpsl-button',
  PositionShareButton: 'perp-position-share-button',
  PositionShareRetryButton: 'perp-position-share-retry-button',
  PositionAdjustMarginButton: 'perp-position-adjust-margin-button',
  PositionReverseButton: 'perp-position-reverse-button',
  ReversePositionDialog: 'perp-reverse-position-dialog',
  ReversePositionConfirmButton: 'perp-reverse-position-confirm-button',
  PositionActionsSettingsButton: 'perp-position-actions-settings-button',
  PositionActionsSettingsDialog: 'perp-position-actions-settings-dialog',
  PositionActionSwitch: (action: string) =>
    `perp-position-action-switch-${action}`,
  PositionAddButton: 'perp-position-add-button',
  CloseAllPositionsButton: 'perp-close-all-positions-button',

  // -- Open orders list --
  OpenOrderRow: 'perp-open-order-row',
  CancelOrderButton: (orderId: string | number) =>
    `perp-cancel-order-${orderId}-button`,
  ChaseOrderButton: (orderId: string | number) =>
    `perp-chase-order-${orderId}-button`,
  CancelAllOrdersButton: 'perp-cancel-all-orders-button',

  // -- Close position modal --
  ClosePositionConfirmButton: 'perp-close-position-confirm-button',
  ClosePositionAmountInput: 'perp-close-position-amount-input',
  ClosePositionTypeToggle: 'perp-close-position-type-toggle',

  // -- Add position modal --
  AddPositionConfirmButton: 'perp-add-position-confirm-button',
  AddPositionAmountInput: 'perp-add-position-amount-input',
  AddPositionTypeToggle: 'perp-add-position-type-toggle',

  // -- Set TP/SL modal --
  SetTpslConfirmButton: 'perp-set-tpsl-confirm-button',

  // -- Close all positions modal --
  CloseAllConfirmButton: 'perp-close-all-confirm-button',

  // -- Cancel all orders modal --
  CancelAllConfirmButton: 'perp-cancel-all-confirm-button',

  // -- Leverage adjust modal --
  LeverageInput: 'perp-leverage-input',
  LeverageSlider: 'perp-leverage-slider',
  LeverageConfirmButton: 'perp-leverage-confirm-button',

  // -- Mobile market footer --
  FooterLongButton: 'perp-footer-long-button',
  FooterShortButton: 'perp-footer-short-button',

  // -- Mobile candle chart button --
  CandleChartButton: 'perp-candle-chart-button',
  LiquidationMapSettings: 'perp-liquidation-map-settings',
  LiquidationMapCard: 'perp-liquidation-map-card',
  DesktopSplitRoot: 'perp-desktop-split-root',
  DesktopChartSplit: 'perp-desktop-chart-split',
  DesktopChartBoundary: 'perp-desktop-chart-boundary',
  DesktopAccountBoundary: 'perp-desktop-account-boundary',
  DesktopChartDragShield: 'perp-desktop-chart-drag-shield',
  NativeChartSplitView: 'perp-native-chart-split-view',
  NativeChartPanel: 'perp-native-chart-panel',
  NativeChartPanelToken: 'perp-native-chart-panel-token',
  NativeChartPanelHeader: 'perp-native-chart-panel-header',
  // The chart's view actions at the end of the workspace tabs.
  WorkspaceChartActions: 'perp-workspace-chart-actions',
  ChartTradeSettingsTrigger: 'perp-chart-trade-settings-trigger',
  ChartTradeSettingsOption: (key: string) => `perp-chart-trade-settings-${key}`,
  ResetLayoutButton: 'perp-reset-layout-button',
  MobileChart: 'perp-mobile-chart',
  MobileChartOverlay: 'perp-mobile-chart-overlay',
  MobileChartCornerBorder: 'perp-mobile-chart-corner-border',
  MobileChartToggle: 'perp-mobile-chart-toggle',
  MobileChartContent: 'perp-mobile-chart-content',
  MobileTopChartToggle: 'perp-mobile-top-chart-toggle',
  MobileTopChartContent: 'perp-mobile-top-chart-content',

  // -- Floating chart --
  FloatingChartButton: 'perp-floating-chart-button',
  // In the floating window's document on the web and the desktop app.
  FloatingChartWindow: 'perp-floating-chart-window',
  FloatingChartWindowTitle: 'perp-floating-chart-window-title',
  FloatingChartWindowChart: 'perp-floating-chart-window-chart',
  FloatingChartWindowDepth: 'perp-floating-chart-window-depth',
  FloatingChartWindowSplitView: 'perp-floating-chart-window-split-view',

  // -- Portfolio --
  PortfolioButton: 'perp-portfolio-button',

  // -- Activity center --
  ActivityCenterButton: 'perp-activity-center-button',

  // -- Guide --
  GuideButton: 'perp-guide-button',

  // -- Hyperliquid terms --
  TermsConfirmationSlide: 'hyperliquid-intro-confirmation-slide',

  // -- Android market footer (kept for backwards compat) --
  PageFooterCancel: 'page-footer-cancel',
  PageFooterConfirm: 'page-footer-confirm',

  // -- Empty state CTAs (positions / holdings panels) --
  PositionsEmptyDepositButton: 'perp-positions-empty-deposit-button',
  PositionsEmptyGuideButton: 'perp-positions-empty-guide-button',
  TwapEmptyGuideButton: 'perp-twap-empty-guide-button',
  HoldingsEmptyDepositButton: 'perp-holdings-empty-deposit-button',
  HoldingsEmptyGuideButton: 'perp-holdings-empty-guide-button',

  // -- Balance row token contract actions --
  BalanceRowShareButton: 'perp-balance-row-share-button',
  BalanceRowCopyContractButton: 'perp-balance-row-copy-contract-button',
  BalanceRowOpenContractButton: 'perp-balance-row-open-contract-button',

  // -- Market detail header / dialog --
  MarketDetailLinkButton: (label: string) =>
    `perp-market-detail-link-${label}-button`,
  MarketDetailInfoButton: 'perp-market-detail-info-button',
  MarketIntroLinkButton: (label: string) =>
    `perp-market-intro-link-${label}-button`,

  // -- Desktop ticker bar contract actions --
  TickerBarCopyContractButton: 'perp-ticker-bar-copy-contract-button',
  TickerBarOpenContractButton: 'perp-ticker-bar-open-contract-button',
} as const;
