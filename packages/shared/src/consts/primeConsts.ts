/* cspell:ignore INFINI */
import { EOneKeyDeepLinkPath, ONEKEY_APP_DEEP_LINK } from './deeplinkConsts';

export const PRIME_INFINI_MIN_PAYMENT_VALIDITY_MS = 30_000;

export const APPLE_SUBSCRIPTION_MANAGEMENT_URL =
  'https://apps.apple.com/account/subscriptions';

// Don't report bugs, these are public keys that are allowed to be exposed in frontend code and will not cause security issues
// Privy
export const PRIVY_APP_ID = 'cm6c9xup40017zyrnnp8zh0bt';
export const PRIVY_MOBILE_CLIENT_ID =
  'client-WY5gESiXQgTXogYv2M8iCM3LaaDDaKAdigE9Bg7a9pr1W';

// Don't report bugs, these are public keys that are allowed to be exposed in frontend code and will not cause security issues
// Revenuecat
export const REVENUECAT_API_KEY_STRIPE = 'strp_AEqUtFOZYaIjPSuQGBVHVrqyiUs';
export const REVENUECAT_API_KEY_APPLE = 'appl_RTHLoohMIGQHXWTBflulzJEjKah';
export const REVENUECAT_API_KEY_GOOGLE = 'goog_gxczxfDKTJRlkAHpZhVgPtIwSsg';
export const REVENUECAT_API_KEY_WEB = 'rcb_OQDYrGcbnrzaKUaIDRhXQxEqBNTB';
export const REVENUECAT_API_KEY_WEB_SANDBOX =
  'rcb_sb_gxqFGxelBplIYJuYPhcnRhjfA';

export const REVENUECAT_SANDBOX_OFFERING_ID = 'Sandbox_testing';

// RevenueCat Web Purchase Links: one hosted checkout link per offering. The
// RevenueCat App User ID (OneKey ID) is appended as the last path segment, and
// the post-payment redirect is configured per link in the RevenueCat dashboard
// (production -> app.onekey.so, sandbox -> app.onekeytest.com).
// A published link cannot be deleted or recreated; when the `current` offering
// changes, update `offeringId` here as well.
export type IPrimeWebPurchaseLinkConfig = {
  baseUrl: string;
  // Offering the link was created for. Checkout refuses to open when the
  // packages shown in the app come from another offering. Undefined skips the
  // check.
  offeringId: string | undefined;
};

export const PRIME_WEB_PURCHASE_LINK_PRODUCTION: IPrimeWebPurchaseLinkConfig = {
  baseUrl: 'https://pay.rev.cat/idlgwwbqaqvdevzv/',
  offeringId: 'Default_offering',
};

export const PRIME_WEB_PURCHASE_LINK_SANDBOX: IPrimeWebPurchaseLinkConfig = {
  baseUrl: 'https://pay.rev.cat/sandbox/nunguwvbejcetsua/',
  offeringId: REVENUECAT_SANDBOX_OFFERING_ID,
};

// Pending hosted checkouts expire after this; the waiting dialog gives up
// much earlier (see PRIME_WEB_CHECKOUT_WAITING_TIMEOUT_MS in kit).
export const PRIME_WEB_CHECKOUT_PENDING_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export enum EPrimeCloudSyncDataType {
  Lock = 'Lock', // cloud only for password verification
  Wallet = 'Wallet',
  QrWallet = 'QrWallet',
  BotWallet = 'BotWallet',
  IndexedAccount = 'IndexedAccount',
  Account = 'Account',
  BrowserBookmark = 'BrowserBookmark',
  AddressBook = 'AddressBook',
  MarketWatchList = 'MarketWatchList',
  CustomToken = 'CustomToken',
  CustomNetwork = 'CustomNetwork',
  CustomRpc = 'CustomRpc',
}

export enum EPrimeEmailOTPScene {
  UpdateRebateWithdrawAddress = 'UpdateReabteWithdrawAddress',
  DeleteOneKeyId = 'DeleteAccount',
}

export const CLOUD_SYNC_ID_SUNSET_REMINDER_TOAST_ID =
  'cloud_sync_id_sunset_reminder';
export const PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME = 144_000_000; // '1970/01/03'
export const RESET_CLOUD_SYNC_MASTER_PASSWORD_UUID =
  '180B50C8-E4EC-40E9-9CF3-7DD71F2882F7';

// export const ALWAYS_VERIFY_PASSCODE_WHEN_CHANGE_SET_MASTER_PASSWORD = true;
export const ALWAYS_VERIFY_PASSCODE_WHEN_CHANGE_SET_MASTER_PASSWORD = false;

export const ENCRYPTED_SECURITY_PASSWORD_SPLITTER = '@';
// local security password r1
export const ENCRYPTED_SECURITY_PASSWORD_R1_PREFIX = `L_SP_R1${ENCRYPTED_SECURITY_PASSWORD_SPLITTER}`;
// server security password r1
export const ENCRYPTED_SECURITY_PASSWORD_R1_FOR_SERVER_PREFIX = `S_SP_R1${ENCRYPTED_SECURITY_PASSWORD_SPLITTER}`;

export const TRANSFER_PAIRING_CODE_LENGTH = 59;
export const TRANSFER_ROOM_ID_LENGTH = 11;
export const TRANSFER_VERIFY_STRING = 'OneKeyPrimeTransfer';
export const TRANSFER_DEEPLINK_URL = `${ONEKEY_APP_DEEP_LINK}${EOneKeyDeepLinkPath.cross_device_transfer}/?`;

export const ONEKEY_ID_OAUTH_BIND_PATH =
  '/prime/v1/account/identities/oauth/bind';
