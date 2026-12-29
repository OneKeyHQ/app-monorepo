/* cspell:ignore Infini */
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import type { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import type {
  EPrimeFeatures,
  IPrimeDashboardFreeTrialReason,
  ISubscriptionPeriod,
} from '@onekeyhq/shared/src/routes/prime';
import { sanitizeCaptchaDiagnostic } from '@onekeyhq/shared/src/utils/captchaDiagnostics';
import type { ICaptchaDiagnostic } from '@onekeyhq/shared/src/utils/captchaDiagnostics';
import type {
  IPrimeFreeTrialAttemptParams,
  IPrimeFreeTrialResultParams,
} from '@onekeyhq/shared/src/utils/primeFreeTrialAnalytics';
import { getPrimeInfiniPaymentSafeLogParams } from '@onekeyhq/shared/src/utils/primeInfiniPaymentDiagnostics';
import type {
  IPrimePackagesFailureKind,
  IPrimePurchaseErrorAnalytics,
} from '@onekeyhq/shared/src/utils/primePurchaseErrorAnalytics';
import {
  getOneKeyIdAuthFailureServerParams,
  getOneKeyIdAuthFailureSite,
  scrubSensitiveErrorMessageText,
} from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import type {
  IOneKeyIdAuthFailureLogSource,
  IOneKeyIdAuthFailureStep,
  IOneKeyIdAuthFailureTrigger,
} from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import type {
  IPrimeGiftDiscoveryChannel,
  IPrimeGiftDiscoveryOptionSet,
} from '@onekeyhq/shared/types/prime/primeGiftTypes';
import type { IPrimeInfiniPaymentSource } from '@onekeyhq/shared/types/prime/primeTypes';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';
import { NO_LOG_OUTPUT } from '../../../types';
import {
  getOneKeyIdAuthFailureSignature,
  oneKeyIdAuthFailureLogLimiter,
} from '../oneKeyIdAuthFailureLogLimiter';

import type {
  IOneKeyIdAuthFailureDueSummaries,
  IOneKeyIdAuthFailureLogPayload,
  IOneKeyIdAuthFailureLogTrigger,
  IOneKeyIdAuthFailureOverflowSummary,
  IOneKeyIdAuthFailureRepeatSummary,
} from '../oneKeyIdAuthFailureLogLimiter';
import type {
  IPrimeEntitlementSource,
  IPrimeFreeTrialExhaustedTrigger,
  IPrimeFreeTrialLoginResult,
} from '../types';

// Payment channel dimension: 'iap' = native in-app purchase (RevenueCat),
// 'stripe' = RevenueCat web billing (Stripe), 'crypto' = Infini crypto checkout
export type IPrimePaymentMethod = 'iap' | 'stripe' | 'crypto';

// Card checkout flow for paymentMethod 'stripe': 'embedded' = purchases-js
// Stripe form inside the app, 'hostedLink' = RevenueCat Web Purchase Link.
export type IPrimeCardCheckoutFlow = 'embedded' | 'hostedLink';

export type IPrimeWebCheckoutFlowParams = {
  stage:
    | 'extensionHandoff'
    | 'fallback'
    | 'baseline'
    | 'open'
    | 'reopen'
    | 'return'
    | 'polling'
    | 'settle'
    | 'recovery';
  status:
    | 'started'
    | 'succeeded'
    | 'failed'
    | 'blocked'
    | 'pending'
    | 'timedOut'
    | 'cancelled';
  reason?: string;
  platform?: string;
  isSandbox?: boolean;
  subscriptionPeriod?: ISubscriptionPeriod;
  featureName?: EPrimeFeatures | string;
  periodType?: string;
};

// Interactive login method dimension for the OneKey ID login funnel.
export type IOneKeyIdLoginMethod = 'email' | 'google' | 'apple' | 'oauth';

// Failure classification for a purchase attempt that never became a
// subscription. RevenueCat server events only cover post-purchase lifecycle,
// so the attempt-level outcome is client-only signal.
export type IPrimeSubscribeFailedReason =
  | 'userCancelled'
  | 'paymentFailed'
  | 'clientError';

export type IPrimeManageSubscriptionTarget =
  | 'infiniPage'
  | 'externalUrl'
  | 'unresolved';

export type IPrimeManageSubscriptionEntryPoint =
  | 'userMenu'
  | 'billingIssueAlert';

// Strip query string and hash before a request URL reaches the analytics
// server: they may carry tokens or other request-scoped material.
function sanitizeUrlForServerLog(url: string): string {
  return (url || '').split(/[?#]/)[0];
}

export type IPrimeCryptoPaymentStage =
  | 'sessionLoad'
  | 'paymentRestore'
  | 'responseValidation'
  | 'sessionPersistence'
  | 'polling'
  | 'paymentMethod'
  | 'walletPaymentPage'
  | 'paymentContext'
  | 'paymentSession'
  | 'paymentCreation'
  | 'paymentReplacement'
  | 'assetSelection'
  | 'accountSelection'
  | 'paymentPreflight'
  | 'sendConfirmation'
  | 'broadcast'
  | 'paymentPolling'
  | 'externalCheckout'
  | 'purchaseCompletion';

export type IPrimeCryptoPaymentStatus =
  | 'started'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'blocked'
  | 'pending'
  | 'expired'
  | 'selected'
  | 'restored'
  | 'refreshed'
  | 'recovered';

export type IPrimeCryptoPaymentFlowParams = {
  flowId?: string;
  paymentSource?: IPrimeInfiniPaymentSource;
  failureReason?: string;
  expectedChain?: string;
  expectedToken?: string;
  actualChain?: string;
  actualToken?: string;
  remainingMs?: number;
  sessionAgeMs?: number;
  sessionMode?: 'quote' | 'tracking';
  hasPaymentProgress?: boolean;
  createNewPaymentIntent?: boolean;
  stage: IPrimeCryptoPaymentStage;
  status: IPrimeCryptoPaymentStatus;
  subscriptionPeriod?: ISubscriptionPeriod;
  featureName?: EPrimeFeatures;
  plan?: 'monthly' | 'yearly';
  checkoutType?: 'internalWallet' | 'externalWallet';
  paymentId?: string;
  networkId?: string;
  tokenSymbol?: string;
  amountDue?: string;
  reason?: string;
  sendStarted?: boolean;
  hasBeforeBroadcastAction?: boolean;
  isDevModeEnabled?: boolean;
  isAlwaysSignOnlySendTxConfigured?: boolean;
  isSignOnlyRequested?: boolean;
  isExternalAccount?: boolean;
  hasCompletedBeforeBroadcastAction?: boolean;
  hasAttemptedBroadcast?: boolean;
  hasBroadcastTxId?: boolean;
  isWithoutBroadcastTxIdAllowed?: boolean;
  isRetry?: boolean;
  durationMs?: number;
  retryCount?: number;
  errorName?: string;
  errorCode?: string;
  requestId?: string;
  httpStatusCode?: number;
};

export type IOneKeyIdRemoteLogoutFlowParams = {
  stage:
    | 'initiatorRequest'
    | 'initiatorRefresh'
    | 'targetMessage'
    | 'targetStaging'
    | 'targetAcknowledgement'
    | 'targetReconciliation'
    | 'targetPresentation'
    | 'targetRetry';
  status:
    | 'started'
    | 'succeeded'
    | 'failed'
    | 'blocked'
    | 'skipped'
    | 'deduplicated';
  flowId: string;
  operationId?: string;
  requestId?: string;
  reason?: string;
  oneKeyIdLoggedOut?: boolean;
};

export type IOneKeyIdAuthStateMigrationParams = {
  stage:
    | 'candidateDetected'
    | 'walletSessionValidation'
    | 'profileValidation'
    | 'stateCommit';
  status: 'started' | 'succeeded' | 'failed' | 'blocked';
  operationId: string;
  reason?: string;
};

export type IOneKeyIdAuthStateRepairParams = {
  stage: 'candidateDetected' | 'stateCommit';
  status: 'started' | 'succeeded' | 'failed' | 'stateChanged';
  repairType:
    | 'legacyLoggedOutWithoutTombstone'
    | 'invalidLoggedInProjection'
    | 'incompleteLogoutProjection';
};

export type IPrimeGiftAnalyticsSource =
  | 'onboarding'
  | 'deviceDetails'
  | 'primeDashboard';

export type IPrimeGiftStageParams =
  | {
      stage: 'login';
      status: 'start' | 'success' | 'cancel' | 'failed';
    }
  | {
      stage: 'verify';
      status:
        | 'start'
        | 'success'
        | 'noCode'
        | 'alreadyClaimed'
        | 'cancel'
        | 'failed';
    }
  | {
      stage: 'claim';
      status: 'submit';
    }
  | {
      stage: 'code';
      status: 'view' | 'copy';
    };

export class PrimeSubscriptionScene extends BaseScene {
  @LogToLocal()
  public emailOtpCaptchaDiagnostic(params: ICaptchaDiagnostic) {
    return sanitizeCaptchaDiagnostic(params) ?? NO_LOG_OUTPUT;
  }

  /**
   * Prime feature entry click
   * Triggered when a user clicks on any Prime feature entry point.
   */
  @LogToServer()
  public primeEntryClick({
    featureName,
    entryPoint,
    isPrimeActive,
  }: {
    featureName: EPrimeFeatures;
    entryPoint:
      | 'settingsPage'
      | 'moreActions'
      // Wallet page More menu
      | 'walletMore'
      | 'approvalPopup'
      | 'primePage'
      | 'walletEdit'
      | 'accountSelectorAddMenu'
      | 'browserTranslate'
      | 'historySettings'
      | 'sendAddressInput'
      | 'signatureConfirm'
      | 'approvalBulkRevoke';
    isPrimeActive: boolean;
  }) {
    return {
      featureName,
      entryPoint,
      isPrimeActive,
    };
  }

  /**
   * Prime upsell/paywall shown
   * Triggered when the feature introduction or subscription prompt page/dialog is displayed
   */
  @LogToServer()
  public primeUpsellShow({
    featureName,
    entryPoint,
    isPrimeActive,
  }: {
    featureName: EPrimeFeatures;
    entryPoint?: 'settingsPage' | 'moreActions' | 'approvalPopup' | 'primePage';
    isPrimeActive?: boolean;
  }) {
    return {
      featureName,
      entryPoint,
      isPrimeActive,
    };
  }

  /**
   * Prime dashboard shown
   * Triggered once when PrimeDashboard mounts.
   */
  @LogToServer()
  public primeDashboardShow({
    featureName,
    isPrimeActive,
    entitlementSource,
    freeTrialReason,
  }: {
    featureName?: EPrimeFeatures;
    isPrimeActive: boolean;
    // Set when the dashboard is opened by the free-trial flow
    entitlementSource?: IPrimeEntitlementSource;
    freeTrialReason?: IPrimeDashboardFreeTrialReason;
  }) {
    return {
      featureName,
      isPrimeActive,
      entitlementSource,
      freeTrialReason,
    };
  }

  /**
   * Free-trial login result
   * Triggered when a logged-out user is asked to log in to try a feature.
   */
  @LogToServer()
  public primeFreeTrialLoginResult(params: {
    featureName: EPrimeFeatures;
    featureId: EPrimeFeatures;
    result: IPrimeFreeTrialLoginResult;
  }) {
    return params;
  }

  /**
   * Free-trial usage consumed
   * Triggered once per usage id (or translate session) at the background
   * success settle point, i.e. when the usage is charged.
   */
  @LogToServer()
  public primeFreeTrialUsageSuccess(params: {
    featureName: EPrimeFeatures;
    featureId: EPrimeFeatures;
    entitlementSource: IPrimeEntitlementSource;
  }) {
    return params;
  }

  /**
   * Free-trial quota exhausted feedback shown
   */
  @LogToServer()
  public primeFreeTrialQuotaExhausted(params: {
    featureName: EPrimeFeatures;
    featureId: EPrimeFeatures;
    trigger: IPrimeFreeTrialExhaustedTrigger;
  }) {
    return params;
  }

  /**
   * "Get Prime" button pressed on a free-trial exhausted toast
   */
  @LogToServer()
  public primeFreeTrialUpgradeClick(params: {
    featureName: EPrimeFeatures;
    featureId: EPrimeFeatures;
  }) {
    return params;
  }

  /** Client attempts, including requests blocked before any server call. */
  @LogToServer()
  public primeFreeTrialAttempt(
    params: IPrimeFreeTrialAttemptParams & { source: 'client' },
  ) {
    return params;
  }

  /** Access grants are distinct from completed business execution. */
  @LogToServer()
  public primeFreeTrialResult(
    params: IPrimeFreeTrialResultParams & { source: 'client' },
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public primeFreeTrialTrace(params: {
    featureId?: EPrimeFeatures;
    stage: string;
    reason?: string;
  }) {
    return params;
  }

  /** Track when a logged-in user opens the Prime redemption dialog. */
  @LogToServer()
  public primeRedemptionEntryClick({
    isPrimeActiveBeforeRedeem,
  }: {
    isPrimeActiveBeforeRedeem: boolean;
  }) {
    return { isPrimeActiveBeforeRedeem };
  }

  /** Track the user-visible result without sending the redemption code. */
  @LogToServer()
  public primeRedemptionResult({
    result,
    isPrimeActiveBeforeRedeem,
    addedDays,
    errorCode,
    source,
    entry,
    claimSource,
  }: {
    result: 'success' | 'failed' | 'unknown';
    isPrimeActiveBeforeRedeem: boolean;
    addedDays?: number;
    errorCode?: number;
    source?: IPrimeGiftAnalyticsSource;
    entry?: 'primeGift';
    // Claim-source option id, so every gift claim can be joined to its answer.
    // `source` here is already the entry, hence the different name.
    claimSource?: IPrimeGiftDiscoveryChannel;
  }) {
    return {
      result,
      isPrimeActiveBeforeRedeem,
      addedDays,
      errorCode,
      ...(source && entry ? { source, entry } : {}),
      ...(source && entry && claimSource ? { claimSource } : {}),
    };
  }

  /** The claim-source question became visible after device verification. */
  @LogToServer()
  public primeClaimSourceShown({
    entry,
    optionSet,
  }: {
    entry: IPrimeGiftAnalyticsSource;
    optionSet: IPrimeGiftDiscoveryOptionSet;
  }) {
    return { entry, optionSet };
  }

  /**
   * User pressed claim with an answer selected. `source` is the option id,
   * never localized text. `position` is the 1-based slot of the answer in
   * the shuffled list, used to check order bias.
   */
  @LogToServer()
  public primeClaimSourceSubmitted({
    source,
    position,
    optionSet,
    entry,
  }: {
    source: IPrimeGiftDiscoveryChannel;
    position: number;
    optionSet: IPrimeGiftDiscoveryOptionSet;
    entry: IPrimeGiftAnalyticsSource;
  }) {
    return { source, position, optionSet, entry };
  }

  /** Banner became actually visible for an eligible unclaimed gift. */
  @LogToServer()
  public primeGiftOfferShown({
    source,
    deviceCount,
  }: {
    source: IPrimeGiftAnalyticsSource;
    deviceCount?: number;
  }) {
    return {
      source,
      ...(typeof deviceCount === 'number' ? { deviceCount } : {}),
    };
  }

  /** User tapped a visible Prime gift banner. */
  @LogToServer()
  public primeGiftOfferClick({
    source,
    deviceCount,
  }: {
    source: IPrimeGiftAnalyticsSource;
    deviceCount?: number;
  }) {
    return {
      source,
      ...(typeof deviceCount === 'number' ? { deviceCount } : {}),
    };
  }

  /** Campaign banner on the Prime gift claim-success page became visible. */
  @LogToServer()
  public primeGiftClaimSuccessBannerShown({
    slot,
    linkId,
  }: {
    slot: string;
    linkId: string;
  }) {
    return { slot, linkId };
  }

  /** User tapped the Prime gift claim-success campaign banner. */
  @LogToServer()
  public primeGiftClaimSuccessBannerClick({
    slot,
    linkId,
  }: {
    slot: string;
    linkId: string;
  }) {
    return { slot, linkId };
  }

  /**
   * Controlled gift funnel stages. Never includes serial, email, address,
   * redemption code, or raw error text.
   */
  @LogToServer()
  public primeGiftStage(
    params: IPrimeGiftStageParams & { source: IPrimeGiftAnalyticsSource },
  ) {
    return params;
  }

  /**
   * Prime subscribe button click
   * Triggered when user taps the subscribe button on PrimeDashboard, before the
   * login / IAP flow runs. Pair with primeSubscribeIntent to isolate login drop-off.
   */
  @LogToServer()
  public primeSubscribeButtonClick({
    subscriptionPeriod,
    featureName,
    isLoggedIn,
    paymentMethod,
    freeTrialReason,
  }: {
    subscriptionPeriod: ISubscriptionPeriod;
    featureName?: EPrimeFeatures;
    isLoggedIn: boolean;
    paymentMethod?: IPrimePaymentMethod;
    // Set when a free-trial entry opened the dashboard
    freeTrialReason?: IPrimeDashboardFreeTrialReason;
  }) {
    return {
      subscriptionPeriod,
      featureName,
      isLoggedIn,
      paymentMethod,
      freeTrialReason,
    };
  }

  /**
   * Prime subscribe intent
   * Triggered immediately before RevenueCat purchase is initiated. Pair with
   * primeSubscribeSuccess to measure the true payment-attempt → success rate.
   */
  @LogToServer()
  public primeSubscribeIntent({
    subscriptionPeriod,
    featureName,
    currency,
    paymentMethod,
    cardCheckoutFlow,
  }: {
    subscriptionPeriod: ISubscriptionPeriod;
    featureName?: EPrimeFeatures;
    currency?: string;
    paymentMethod?: IPrimePaymentMethod;
    cardCheckoutFlow?: IPrimeCardCheckoutFlow;
  }) {
    return {
      subscriptionPeriod,
      featureName,
      currency,
      paymentMethod,
      cardCheckoutFlow,
    };
  }

  /**
   * RevenueCat hosted card checkout (Web Purchase Link) lifecycle: opening,
   * returning from the hosted page, polling and settling the result.
   * Never carries the checkout URL, which contains the OneKey ID and email.
   */
  @LogToLocal({ level: 'info' })
  @LogToServer()
  public primeWebCheckoutFlow(
    params: IPrimeWebCheckoutFlowParams,
  ): IPrimeWebCheckoutFlowParams {
    return params;
  }

  @LogToLocal({ level: 'info' })
  @LogToServer()
  public primeCryptoPaymentFlow(
    params: IPrimeCryptoPaymentFlowParams,
  ): IPrimeCryptoPaymentFlowParams {
    return getPrimeInfiniPaymentSafeLogParams(params);
  }

  @LogToLocal({ level: 'error' })
  public primeCryptoPaymentError(
    params: IPrimeCryptoPaymentFlowParams,
  ): IPrimeCryptoPaymentFlowParams {
    // Free-form error messages can include a server warning or response body.
    // Classifications and request metadata are sufficient for correlation.
    return getPrimeInfiniPaymentSafeLogParams(params);
  }

  /**
   * Prime upsell CTA button click
   * Triggered when user clicks the "Subscribe" or similar call-to-action button on the upsell/paywall page
   */
  @LogToServer()
  public primeUpsellActionClick({
    featureName,
    entryPoint,
  }: {
    featureName: EPrimeFeatures;
    entryPoint?: 'settingsPage' | 'moreActions' | 'approvalPopup' | 'primePage';
  }) {
    return {
      featureName,
      entryPoint,
    };
  }

  /**
   * Prime feature CTA button click
   * Triggered when an active Prime user clicks a feature action CTA on the feature intro page/dialog.
   */
  @LogToServer()
  public primeFeatureCtaClick({
    featureName,
    entryPoint,
    isPrimeActive,
  }: {
    featureName: EPrimeFeatures;
    entryPoint: 'primePage';
    isPrimeActive: boolean;
  }) {
    return {
      featureName,
      entryPoint,
      isPrimeActive,
    };
  }

  /**
   * Prime subscription success
   * Triggered when user completes payment and successfully subscribes to Prime
   * @param featureName - The feature that led to this subscription (for tracking which feature attracts users)
   */
  @LogToServer()
  public primeSubscribeSuccess({
    planType,
    amount,
    currency,
    featureName,
    paymentMethod,
    cardCheckoutFlow,
    periodType,
  }: {
    planType: 'monthly' | 'yearly';
    amount: number;
    currency: string;
    featureName?: EPrimeFeatures;
    paymentMethod?: IPrimePaymentMethod;
    cardCheckoutFlow?: IPrimeCardCheckoutFlow;
    // RevenueCat entitlement period type ('trial' / 'intro' / 'normal'),
    // known only when success is confirmed by polling RevenueCat.
    periodType?: string;
  }) {
    return {
      planType,
      amount,
      currency,
      featureName,
      paymentMethod,
      cardCheckoutFlow,
      periodType,
    };
  }

  /**
   * Prime subscription attempt failed or was cancelled (IAP / Stripe).
   * Pairs with primeSubscribeIntent to measure attempt → success drop-off per
   * channel; crypto attempts are covered by primeCryptoPaymentFlow instead.
   * The server receives only structured fields; the free-text error message
   * stays in local logs (scrubbed).
   */
  @LogToServer()
  public primeSubscribeFailed({
    paymentMethod,
    subscriptionPeriod,
    featureName,
    reason,
    errorCode,
    errorMessage,
    cardCheckoutFlow,
  }: {
    paymentMethod: IPrimePaymentMethod;
    subscriptionPeriod?: ISubscriptionPeriod;
    featureName?: EPrimeFeatures;
    reason: IPrimeSubscribeFailedReason;
    errorCode?: string;
    errorMessage?: string;
    cardCheckoutFlow?: IPrimeCardCheckoutFlow;
  }) {
    this.primeSubscribeFailedLocal({
      paymentMethod,
      reason,
      errorCode,
      errorMessage: errorMessage ?? '',
    });
    return {
      paymentMethod,
      subscriptionPeriod,
      featureName,
      reason,
      errorCode,
      cardCheckoutFlow,
    };
  }

  // Keeps the scrubbed purchase-failure diagnostics on the device only.
  @LogToLocal({ level: 'error' })
  public primeSubscribeFailedLocal({
    paymentMethod,
    reason,
    errorCode,
    errorMessage,
  }: {
    paymentMethod: IPrimePaymentMethod;
    reason: IPrimeSubscribeFailedReason;
    errorCode?: string;
    errorMessage: string;
  }) {
    return {
      paymentMethod,
      reason,
      errorCode,
      errorMessage: scrubSensitiveErrorMessageText(errorMessage),
    };
  }

  /**
   * Restore purchases result (native IAP only).
   * Key path for device-switch users.
   */
  @LogToServer()
  @LogToLocal()
  public primeRestorePurchaseResult({
    result,
    source,
  }: {
    result: 'success' | 'noPurchases' | 'failed';
    // Unset for the restore button. `purchaseExistingSubscription`: the
    // purchase button got the store account's existing subscription back
    // instead of a new charge.
    source?: 'purchaseExistingSubscription';
  }) {
    return { result, source };
  }

  /**
   * Prime "Manage subscription" entry click.
   * Cancellation intent signal; the actual cancellation is reported
   * server-side by the RevenueCat integration (primeSubscriptionCancelled).
   * Only the resolved destination type is sent, never the URL itself.
   */
  @LogToServer()
  public primeManageSubscriptionClick({
    target,
    entryPoint,
  }: {
    target: IPrimeManageSubscriptionTarget;
    entryPoint: IPrimeManageSubscriptionEntryPoint;
  }) {
    return { target, entryPoint };
  }

  /**
   * Prime billing issue alert shown (renewal charge failed).
   * Deduplicated by the caller to once per session.
   */
  @LogToServer()
  public primeBillingIssueAlertShow() {
    return {};
  }

  @LogToLocal()
  @LogToServer()
  public fetchPackagesFailed({
    errorMessage,
    errorCode,
    errorName,
    underlyingErrorCategory,
    failureKind,
    storefrontCountryCode,
  }: {
    errorMessage: string;
    errorCode?: string;
    errorName?: string;
    underlyingErrorCategory?: IPrimePurchaseErrorAnalytics['underlyingErrorCategory'];
    // Fail state shown on the paywall for this error.
    failureKind?: IPrimePackagesFailureKind;
    // Purchase account Storefront country, not the device region or IP:
    // ISO 3166-1 alpha-3 on Apple stores, alpha-2 on Google Play.
    storefrontCountryCode?: string;
  }) {
    return {
      // Store SDK errors are free text; scrub before they leave the device.
      errorMessage: scrubSensitiveErrorMessageText(errorMessage),
      errorCode,
      errorName,
      underlyingErrorCategory,
      failureKind,
      storefrontCountryCode,
    };
  }

  /**
   * Paywall fail state shown because no subscription plans could be loaded.
   * Pairs with fetchPackagesFailed (cause) and primePackagesFailStateAction
   * (recovery attempt). Fired each time the fail state appears, including
   * after a failed retry.
   */
  @LogToServer()
  public primePackagesFailStateShow({
    failureKind,
    storefrontCountryCode,
  }: {
    failureKind: IPrimePackagesFailureKind;
    storefrontCountryCode?: string;
  }) {
    return { failureKind, storefrontCountryCode };
  }

  /**
   * Retry pressed on the plans fail state. Whether it recovered shows up as
   * a later primeSubscribeButtonClick.
   */
  @LogToServer()
  public primePackagesFailStateAction({
    failureKind,
    action,
  }: {
    failureKind: IPrimePackagesFailureKind;
    action: 'retry';
  }) {
    return { failureKind, action };
  }

  /**
   * Interactive OneKey ID login succeeded.
   * Fired once per completed interactive login (email OTP or OAuth), pairing
   * with onekeyIdLoginFailedReason to complete the login funnel. Never carries
   * the email address or any token material.
   */
  @LogToLocal()
  @LogToServer()
  public onekeyIdLoginSuccess({ method }: { method: IOneKeyIdLoginMethod }) {
    return { method };
  }

  /**
   * Google / Apple button pressed in the OneKey ID login dialog.
   * With onekeyIdOAuthLoginExited, tells a login dialog closed untouched
   * from a provider sign-in abandoned midway. `featureId` is set when a
   * Prime free trial asked for the login.
   * Both events carry their own time ($timestamp): in a fresh extension expand
   * tab they can happen before analytics is initialized, and the events cached
   * until then are sent later and in reverse order.
   */
  @LogToServer()
  public onekeyIdOAuthLoginClick(params: {
    method: EOAuthSocialLoginProvider;
    featureId?: EPrimeFeatures;
  }) {
    return { ...params, $timestamp: Date.now() };
  }

  /**
   * The Google / Apple sign-in ended without signing in and without an error.
   * `cancelled`: the user certainly cancelled (a native sheet, or the
   * extension). `unknown`: a web sign-in page that failed to load ends the
   * same way, so it may not be the user's choice.
   */
  @LogToServer()
  public onekeyIdOAuthLoginExited(params: {
    method: EOAuthSocialLoginProvider;
    featureId?: EPrimeFeatures;
    reason: 'cancelled' | 'unknown';
  }) {
    return { ...params, $timestamp: Date.now() };
  }

  /**
   * Identity link between the device-scoped analytics id and the OneKey ID.
   *
   * Server contract (analytics proxy): translate this event into a PostHog
   * `$identify` capture with distinct_id = onekeyUserId and
   * $anon_distinct_id = the event's own distinct_id (app instanceId), so the
   * device person merges with the person used by server-side subscription
   * events (RevenueCat app_user_id = onekeyUserId).
   *
   * Deduplicated by the caller via a persisted TTL.
   */
  @LogToLocal()
  @LogToServer({ level: 'info', waitForServer: true })
  private onekeyIdIdentityLinked({ onekeyUserId }: { onekeyUserId: string }) {
    return { onekeyUserId };
  }

  public reportOneKeyIdIdentityLinked(params: {
    onekeyUserId: string;
  }): Promise<void> {
    return this.onekeyIdIdentityLinked(params) as unknown as Promise<void>;
  }

  /**
   * Local-only trace for auth/prime state maintenance (atom clears, discarded
   * responses, cleanup failures). These fire on hot paths for every user, so
   * they must never reach the analytics server — the server-side
   * onekeyIdLogout event is reserved for genuine logout actions.
   */
  @LogToLocal()
  public onekeyIdStateTrace({ reason }: { reason: string }) {
    return { reason: scrubSensitiveErrorMessageText(reason) };
  }

  @LogToLocal()
  @LogToServer()
  public onekeyIdLogout({ reason }: { reason: string }) {
    return {
      reason,
    };
  }

  /**
   * Local diagnostic trail for correlating both sides of a remote logout.
   * This deliberately stays off analytics because socket retries can repeat.
   */
  @LogToLocal()
  public onekeyIdRemoteLogoutFlow(params: IOneKeyIdRemoteLogoutFlowParams) {
    return params;
  }

  /**
   * Local diagnostic trail for the narrowly gated pre-upgrade auth migration.
   */
  @LogToLocal()
  public onekeyIdAuthStateMigration(params: IOneKeyIdAuthStateMigrationParams) {
    return params;
  }

  /**
   * Sanitized diagnostics for repairing an inconsistent local OneKey ID projection.
   */
  @LogToLocal()
  @LogToServer()
  public onekeyIdAuthStateRepair(params: IOneKeyIdAuthStateRepairParams) {
    return params;
  }

  @LogToLocal()
  @LogToServer()
  public onekeyIdAtomNotLoggedIn({ reason }: { reason: string }) {
    return {
      reason,
    };
  }

  @LogToLocal()
  @LogToServer()
  public onekeyIdInvalidToken({
    url,
    errorCode,
    errorMessage,
  }: {
    url: string;
    errorCode: number;
    errorMessage: string;
  }) {
    return {
      // Query/hash may carry request tokens; the message is free text from
      // interceptors — both are sanitized before leaving the device.
      url: sanitizeUrlForServerLog(url),
      errorCode,
      errorMessage: scrubSensitiveErrorMessageText(errorMessage),
    };
  }

  // Local Supabase session persistence failed (e.g. setSession's internal
  // GET /auth/v1/user was rejected). The scrubbed reason stays in exported
  // local logs; the server event receives only structured safe fields.
  @LogToServer()
  public onekeyIdSessionPersistFailed({ reason }: { reason: string }) {
    const source = 'sessionPersist';
    this.onekeyIdAuthFailureLocal({ source, reason });
    return getOneKeyIdAuthFailureServerParams({ source, reason });
  }

  // The fallback login-failed toast was shown (errors NOT handled by the
  // global auto toast). Mirrors the toast body into exported local logs.
  @LogToServer()
  public onekeyIdLoginFailedToast({ reason }: { reason: string }) {
    const source = 'fallbackToast';
    this.onekeyIdAuthFailureLocal({ source, reason });
    return getOneKeyIdAuthFailureServerParams({ source, reason });
  }

  // A OneKey ID auth failure reason recorded at the throw site. Fires
  // regardless of which toast (auto, fallback, or none) surfaces the
  // failure — unlike onekeyIdLoginFailedToast above, which strictly means
  // "the fallback toast was shown". It also fires from passive session
  // checks, so `trigger` separates real login attempts from those.
  // The scrubbed reason stays in local logs; the server gets structured
  // fields plus the code-authored failure location, never error text.
  // Every call, from logOneKeyIdLoginFailureReason or direct, goes through
  // oneKeyIdAuthFailureLogLimiter: repeats of one failure inside its window
  // are counted instead of written locally or sent, and reported later by
  // onekeyIdLoginFailedReasonRepeated.
  @LogToServer()
  public onekeyIdLoginFailedReason({
    reason,
    step,
    trigger,
    error,
  }: {
    reason: string;
    step?: IOneKeyIdAuthFailureStep;
    trigger?: IOneKeyIdAuthFailureTrigger;
    // The caught error, if any. Only its Desktop API IPC call context
    // (module/method) is read; the error itself is never logged.
    error?: unknown;
  }) {
    const source = 'throwSite';
    const payload: IOneKeyIdAuthFailureLogPayload = {
      ...getOneKeyIdAuthFailureServerParams({ source, reason, step, error }),
      trigger: trigger ?? 'unknown',
      failureSite: getOneKeyIdAuthFailureSite(reason),
    };
    const { shouldReport, ...due } = oneKeyIdAuthFailureLogLimiter.consume({
      signature: getOneKeyIdAuthFailureSignature(payload),
      payload,
    });
    this.reportOneKeyIdAuthFailureSummaries(due);
    this.scheduleOneKeyIdAuthFailureSummaryFlush();
    if (!shouldReport) {
      return NO_LOG_OUTPUT;
    }
    this.onekeyIdAuthFailureLocal({
      source,
      reason,
      trigger: payload.trigger,
      ipcModule: payload.ipcModule,
      ipcMethod: payload.ipcMethod,
    });
    return payload;
  }

  // Occurrences of one onekeyIdLoginFailedReason failure that were held back
  // during its window: how many, and the first/last time (epoch ms). Sent
  // when the window ends, as its own event so it never inflates the failure
  // count.
  @LogToLocal({ level: 'warn' })
  @LogToServer()
  public onekeyIdLoginFailedReasonRepeated(
    summary: IOneKeyIdAuthFailureRepeatSummary,
  ) {
    return summary;
  }

  // onekeyIdLoginFailedReason occurrences dropped untracked because every
  // limiter slot was in use during the window.
  @LogToLocal({ level: 'warn' })
  @LogToServer()
  public onekeyIdLoginFailedReasonOverflow(
    summary: IOneKeyIdAuthFailureOverflowSummary,
  ) {
    return summary;
  }

  private reportOneKeyIdAuthFailureSummaries({
    summaries,
    overflow,
  }: IOneKeyIdAuthFailureDueSummaries) {
    summaries.forEach((summary) =>
      this.onekeyIdLoginFailedReasonRepeated(summary),
    );
    if (overflow) {
      this.onekeyIdLoginFailedReasonOverflow(overflow);
    }
  }

  private oneKeyIdAuthFailureSummaryFlush:
    | { dueAt: number; timer: ReturnType<typeof setTimeout> }
    | undefined;

  // Reports held-back repeats when their window ends, even if the failure
  // never recurs. A runtime restart drops the timer; the persisted counts
  // are then reported on the next OneKey ID auth failure of any kind.
  private scheduleOneKeyIdAuthFailureSummaryFlush() {
    const dueAt = oneKeyIdAuthFailureLogLimiter.getNextSummaryDueAt();
    const scheduled = this.oneKeyIdAuthFailureSummaryFlush;
    if (dueAt === undefined || (scheduled && scheduled.dueAt <= dueAt)) {
      return;
    }
    if (scheduled) {
      clearTimeout(scheduled.timer);
    }
    const timer = setTimeout(
      () => {
        this.oneKeyIdAuthFailureSummaryFlush = undefined;
        this.reportOneKeyIdAuthFailureSummaries(
          oneKeyIdAuthFailureLogLimiter.takeDueSummaries(),
        );
        this.scheduleOneKeyIdAuthFailureSummaryFlush();
      },
      Math.max(0, dueAt - Date.now()),
    );
    // Node-based runtimes (tests, tooling) must not stay alive for it.
    (timer as { unref?: () => void }).unref?.();
    this.oneKeyIdAuthFailureSummaryFlush = { dueAt, timer };
  }

  // Keeps the scrubbed diagnostic text on the device. The corresponding
  // server events above receive only structured fields.
  @LogToLocal({ level: 'error' })
  public onekeyIdAuthFailureLocal({
    source,
    reason,
    trigger,
    ipcModule,
    ipcMethod,
  }: {
    source: IOneKeyIdAuthFailureLogSource;
    reason: string;
    trigger?: IOneKeyIdAuthFailureLogTrigger;
    ipcModule?: string;
    ipcMethod?: string;
  }) {
    return {
      source,
      trigger,
      ipcModule,
      ipcMethod,
      reason: scrubSensitiveErrorMessageText(reason),
    };
  }
}
