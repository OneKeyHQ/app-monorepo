import type { EPrimeTransferDataType } from '../../types/prime/primeTransferTypes';

export const ONEKEY_APP_DEEP_LINK_NAME = 'onekey-wallet';
export const ONEKEY_APP_DEEP_LINK = `${ONEKEY_APP_DEEP_LINK_NAME}://`; // onekey:// will open onekey legacy
export const WALLET_CONNECT_DEEP_LINK_NAME = 'wc';
export const WALLET_CONNECT_DEEP_LINK = `${WALLET_CONNECT_DEEP_LINK_NAME}://`;

export enum EOneKeyDeepLinkPath {
  swap_activity = 'swap_activity',
  url_account = 'url_account',
  market_detail = 'market_detail',
  invite_share = 'invite_share',
  invited_by_friend = 'invited_by_friend',
  redeem_bitcoin_voucher = 'redeem_bitcoin_voucher',
  prime_subscription = 'prime_subscription',
  prime_dashboard = 'prime_dashboard',
  prime_purchase_complete = 'prime_purchase_complete',
  cross_device_transfer = 'cross_device_transfer',
  // Value MUST equal the on-wire URL segment (compared as a raw string in the
  // deeplink switch); hence the hyphenated literal, not an underscore alias.
  preview_featured_changelog = 'preview-featured-changelog',
  // Web "open in App" entries (Smart App Banner, mobile web banner).
  web_open = 'web_open',
}
export type IEOneKeyDeepLinkParams = {
  [EOneKeyDeepLinkPath.swap_activity]:
    | { orderKey: string }
    | { mockPanel: '1' };
  [EOneKeyDeepLinkPath.url_account]: {
    networkCode: string;
    address: string;
  };
  [EOneKeyDeepLinkPath.market_detail]: {
    coinGeckoId: string;
  };
  [EOneKeyDeepLinkPath.invite_share]: {
    utm_source: string;
    code: string;
  };
  [EOneKeyDeepLinkPath.invited_by_friend]: {
    code: string;
    page?: string;
  };
  [EOneKeyDeepLinkPath.redeem_bitcoin_voucher]: {
    code?: string;
  };
  [EOneKeyDeepLinkPath.prime_subscription]: undefined;
  [EOneKeyDeepLinkPath.prime_dashboard]: undefined;
  [EOneKeyDeepLinkPath.prime_purchase_complete]: undefined;
  [EOneKeyDeepLinkPath.cross_device_transfer]: {
    code?: string;
    server?: string;
    transferType?: EPrimeTransferDataType;
    botWalletId?: string;
    defaultTab?: 'qr-code' | 'enter-link';
  };
  [EOneKeyDeepLinkPath.preview_featured_changelog]: {
    version?: string;
  };
  [EOneKeyDeepLinkPath.web_open]: {
    /** The app.onekey.so page the user was on. */
    url: string;
  };
};

export const PRIME_SUBSCRIPTION_EXT_HANDOFF_QUERY = 'prime_subscription';
export const PRIME_SUBSCRIPTION_EXT_HANDOFF_VALUE = '1';
// Popup -> expand tab handoff for card checkout; the value is the plan period.
export const PRIME_CARD_CHECKOUT_EXT_HANDOFF_QUERY = 'prime_card_checkout';
export const PRIME_CARD_CHECKOUT_EXT_HANDOFF_FEATURE_QUERY =
  'prime_card_checkout_feature';
export const PRIME_CARD_CHECKOUT_EXT_HANDOFF_CURRENCY_QUERY =
  'prime_card_checkout_currency';
// Set when the popup's embedded Stripe checkout failed; the value is the
// fallback trigger and the expand tab opens the hosted Purchase Link at once.
export const PRIME_CARD_CHECKOUT_EXT_HANDOFF_FALLBACK_QUERY =
  'prime_card_checkout_fallback';

// https://explorer-api.walletconnect.com/v3/all?projectId=2f05ae7f1116030fde2d36508f472bfb&entries=40&page=1&search=onekey&build=1710747625972
export const ONEKEY_UNIVERSAL_LINK_HOST = 'app.onekey.so';
export const ONEKEY_UNIVERSAL_TEST_LINK_HOST = 'app.onekeytest.com';

export const ONEKEY_STOCKS_APP_LINK_HOST = 'stocks.onekey.so';
export const ONEKEY_STOCKS_TEST_APP_LINK_HOST = 'stocks.onekeytest.com';
export const ONEKEY_PERPS_APP_LINK_HOST = 'perps.onekey.so';
export const ONEKEY_PERPS_TEST_APP_LINK_HOST = 'perps.onekeytest.com';
// No test-env variant: swap.onekeytest.com is the server-side base URL.
export const ONEKEY_SWAP_APP_LINK_HOST = 'swap.onekey.so';

export const WalletConnectUniversalLinkPath = 'wc/connect/wc';
export const WalletConnectUniversalLinkPathSchema = `/wc/connect/wc`; // do not add ? at the end (which meaning optional)
// use /wc/connect but not /wc/connect/wc, the last /wc will be added by WalletConnect SDK
export const WalletConnectUniversalLinkFull = `https://${ONEKEY_UNIVERSAL_LINK_HOST}/wc/connect`;

// Reject ASCII control characters (<= 0x20, 0x7f), raw whitespace, and raw double quotes (`"`, 0x22).
// Prevents quote-splitting command injection on Windows (`"%1"`) and malformed URL smuggling across platforms.
export function hasUnsafeUrlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x22 || code === 0x7f) {
      return true;
    }
  }
  return false;
}
