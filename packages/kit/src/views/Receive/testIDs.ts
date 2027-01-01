export const ReceiveTestIDs = {
  // ReceiveToken page
  ReceiveTokenPage: 'receive-token-page',
  HistoryButton: 'receive-history-button',
  HistoryPage: 'receive-history-page',
  HistoryRefresh: 'receive-history-refresh',
  HistoryExplorer: 'receive-history-explorer',
  HistoryRetry: 'receive-history-retry',
  QRCode: 'receive-qr-code',
  AddressText: 'receive-address-text',
  DerivationPath: 'receive-derivation-path',
  CopyAddressButton: 'receive-copy-address-button',
  VerifyOnDeviceButton: 'receive-verify-on-device-button',
  SkipVerifyButton: 'receive-skip-verify-button',
  AddressTypeSelector: 'receive-address-type-selector',
  AddressTypeMenuButton: 'receive-address-type-menu-button',
  LocalWalletAddressFormSelect: 'receive-local-wallet-address-form-select',
  LocalWalletAddressFormTrigger: 'receive-local-wallet-address-form-trigger',
  Banner: 'receive-banner',
  PageHeading: 'receive-page-heading',
  RequestedAmount: 'receive-requested-amount',
  CardHeaderNetworkEta: 'receive-card-network-eta',
  CardHeaderNetworkTrigger: 'receive-card-network-trigger',
  SwitchPlaceholder: 'receive-switch-placeholder',
  ShareButton: 'receive-share-button',
  DoneButton: 'receive-done-button',

  // Receive token / network selection (ReceiveSelectToken with secondaryTab)
  SelectSegment: 'receive-select-segment',
  SelectSegmentToken: 'receive-select-segment-token',
  SelectSegmentNetwork: 'receive-select-segment-network',
  SelectSearchBar: 'receive-select-search-bar',
  NetworkList: 'receive-network-list',
  NetworkListItem: (networkId: string) =>
    `receive-network-list-item-${networkId}`,

  // ReceiveSelectNetwork page (switch target of a network entry)
  SelectNetworkPage: 'receive-select-network-page',
  SelectNetworkSearchBar: 'receive-select-network-search-bar',
  SelectNetworkList: 'receive-select-network-list',

  // ReceiveShare dialog
  ShareDialogPreview: 'receive-share-preview',
  ShareSaveButton: 'receive-share-save-button',
  ShareMoreButton: 'receive-share-more-button',

  // ReceiveSelector page
  ReceiveSelectorPage: 'receive-selector-page',
  BuyCryptoOption: 'receive-buy-crypto-option',
  ReceiveFromWalletOption: 'receive-from-wallet-option',
  StockTopUpSwapOption: 'receive-stock-top-up-swap-option',
  ExchangeList: 'receive-exchange-list',
  ExchangeItem: 'receive-exchange-item',

  // ReceiveInvoice page
  ReceiveInvoicePage: 'receive-invoice-page',
  InvoiceQRCode: 'receive-invoice-qr-code',
  InvoiceText: 'receive-invoice-text',
  CopyInvoiceButton: 'receive-copy-invoice-button',

  // CreateInvoice page
  CreateInvoicePage: 'receive-create-invoice-page',
  AmountInput: 'receive-create-invoice-amount-input',
  DescriptionInput: 'receive-create-invoice-description-input',
  LightningUnitSwitch: 'receive-create-invoice-unit-switch',

  // BtcAddresses page
  BtcAddressesPage: 'receive-btc-addresses-page',
  BtcAddressTable: 'receive-btc-address-table',
  BtcAddressCopyButton: 'receive-btc-address-copy-button',
  BtcNextAddressCopyButton: 'receive-btc-next-address-copy-button',
  BtcAddressPagination: 'receive-btc-address-pagination',
  BtcAddressTypeSelector: 'receive-btc-address-type-selector',
  BtcFindAddressEntry: 'receive-btc-find-address-entry',
  BtcFindAddressIndexInput: 'receive-btc-find-address-index-input',
  BtcFindAddressCopyButton: 'receive-btc-find-address-copy-button',
  BtcFindAddressRemoveButton: 'receive-btc-find-address-remove-button',

  // BtcCoins page
  BtcCoinsSortSelect: 'receive-btc-coins-sort-select',

  // ExchangeOpenRedirect page
  ExchangeRedirectPage: 'receive-exchange-redirect-page',
  ExchangeRedirectLogo: 'receive-exchange-redirect-logo',
  ExchangeRedirectCountdown: 'receive-exchange-redirect-countdown',
} as const;
