export enum ERootRoutes {
  Main = 'main', // TabNavigator -> ETabRoutes

  Modal = 'modal',

  iOSFullScreen = 'iOSFullScreen',

  // iPhone: a site's confirmation in its own floating sheet, as tall as its content.
  ConfirmSheet = 'confirmSheet',
  WalletConnectApproval = 'WalletConnectApproval',

  FullScreenPush = 'fullScreenPush',

  TradingViewNativeFullscreen = 'TradingViewNativeFullscreen',

  Onboarding = 'onboarding',

  WebView = 'RootWebView',

  Gallery = 'gallery',

  NotFound = 'NotFound',

  PermissionWebDevice = 'PermissionWebDevice',

  // web-only OAuth popup callback landing page (OAUTH_CALLBACK_WEB_PATH)
  OAuthCallbackWeb = 'OAuthCallbackWeb',

  AppClipMarketWeb = 'AppClipMarketWeb',
}
