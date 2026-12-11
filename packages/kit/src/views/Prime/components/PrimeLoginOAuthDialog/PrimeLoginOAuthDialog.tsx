/* cspell:ignore hoverable */
import {
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Accordion,
  Button,
  DashText,
  Dialog,
  HeightTransition,
  Icon,
  SizableText,
  Stack,
  Toast,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { MultipleClickStack } from '@onekeyhq/kit/src/components/MultipleClickStack';
import {
  redirectOneKeyIdAuthToExtExpandTab,
  shouldRunOneKeyIdAuthInExtExpandTab,
} from '@onekeyhq/kit/src/components/OneKeyAuth/extOneKeyIdAuthExpandTab';
import { OneKeyOAuthButton } from '@onekeyhq/kit/src/components/OneKeyAuth/OneKeyOAuthButton';
import { useIdentityExitFlow } from '@onekeyhq/kit/src/components/OneKeyAuth/useIdentityExitFlow';
import { usePrimeFreeTrialAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import {
  EExtOneKeyIdAuthFlow,
  EOAuthSocialLoginProvider,
} from '@onekeyhq/shared/src/consts/authConsts';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type { IOneKeyIdLoginWithLocalKeylessPrepareResult } from '@onekeyhq/shared/src/keylessWallet/keylessWalletTypes';
import {
  ELocalKeylessWalletOAuthState,
  EOneKeyIdLoginWithLocalKeylessPrepareStatus,
} from '@onekeyhq/shared/src/keylessWallet/keylessWalletTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isPrimeUserBannedError } from '@onekeyhq/shared/src/prime/primeUserBanned';
import { shouldClearKeylessOAuthSessionAfterError } from '@onekeyhq/shared/src/utils/keylessOAuthSessionUtils';
import type {
  IIdentityExitOAuthHandoff,
  IKeylessOAuthSessionRollbackHandle,
} from '@onekeyhq/shared/types/prime/identityExitTypes';
import type { IPrimeFreeTrialFeatureId } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

import {
  PRIME_FREE_USE_LOGIN_TITLE,
  getPrimeFreeUseLoginSubtitle,
} from '../../utils/primeFreeUseLoginCopy';
import {
  getSanitizedAuthErrorText,
  isDeliberateOAuthCancel,
  logOneKeyIdLoginFailureReason,
  scrubSensitiveErrorMessageText,
  showOneKeyIdLoginFailedToast,
  showOneKeyIdLoginSuccessToast,
  throwLocalizedOneKeyIdLoginError,
} from '../oneKeyIdLoginToastUtils';
import PrimeLoginEmailDialogV2 from '../PrimeLoginEmailDialogV2/PrimeLoginEmailDialogV2';
import {
  type IOneKeyIdLocalKeylessOAuthContext,
  useOneKeyIdLocalKeylessOAuth,
} from '../useOneKeyIdLocalKeylessOAuth';

import {
  type IOneKeyIdLoginMethod,
  getOneKeyIdLoginMethods,
} from './oneKeyIdLoginMethods';
import { OneKeyIdUsageLink } from './OneKeyIdUsageLink';
import {
  ONEKEY_ID_USAGE_TRACK_ID,
  OneKeyIdUsagePopover,
} from './OneKeyIdUsagePopover';

const MORE_SIGN_IN_METHODS_VALUE = 'more-sign-in-methods';

// How the usage panel is open: a hover open closes when the pointer leaves, a
// press open is a regular popover that an outside press closes.
type IUsagePanelState = 'closed' | 'hover' | 'press';

function PrimeLoginOAuthDialog(props: {
  successToastMessage?: string;
  onComplete: () => Promise<void>;
  onLoginSuccess?: () => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
  onReopenAfterOAuthFailure?: (options?: {
    showKeylessLogoutAction?: boolean;
  }) => void | Promise<void>;
  initialShowKeylessLogoutAction?: boolean;
  localKeylessLoginPrepareResult?: IOneKeyIdLoginWithLocalKeylessPrepareResult;
  localKeylessLoginPrepareErrorMessage?: string;
  toOneKeyIdPageOnLoginSuccess?: boolean;
  // The Prime free trial that asked for this login: free use title and
  // subtitle instead of the OneKey ID purpose, plus a way to Prime.
  freeTrialFeatureId?: IPrimeFreeTrialFeatureId;
  onViewPrime?: () => void | Promise<void>;
}) {
  const {
    successToastMessage,
    onComplete,
    onLoginSuccess,
    onCancel,
    onReopenAfterOAuthFailure,
    initialShowKeylessLogoutAction,
    localKeylessLoginPrepareResult,
    localKeylessLoginPrepareErrorMessage,
    toOneKeyIdPageOnLoginSuccess,
    freeTrialFeatureId,
    onViewPrime,
  } = props;
  const intl = useIntl();
  const [{ config: freeTrialConfig }] = usePrimeFreeTrialAtom();
  const { run: runIdentityExit } = useIdentityExitFlow();
  const [loggingInProvider, setLoggingInProvider] =
    useState<EOAuthSocialLoginProvider | null>(null);
  const [isEmailLoginStarting, setIsEmailLoginStarting] = useState(false);
  const [emailVerificationEmail, setEmailVerificationEmail] = useState<
    string | undefined
  >();
  const [expandedSignInMethod, setExpandedSignInMethod] = useState('');
  const [usagePanel, setUsagePanel] = useState<IUsagePanelState>('closed');
  // The latest state for callbacks that may run late: the email step's change
  // arrives after its storage write, by which time the panel may have opened.
  const usagePanelRef = useRef<IUsagePanelState>('closed');
  // Every open and close of the panel goes through here, so each is logged
  // once whatever triggered it (the popover itself logs nothing).
  const updateUsagePanel = useCallback((next: IUsagePanelState) => {
    const prev = usagePanelRef.current;
    usagePanelRef.current = next;
    setUsagePanel(next);
    if (prev === 'closed' && next !== 'closed') {
      defaultLogger.ui.popover.popoverOpen({
        trackId: ONEKEY_ID_USAGE_TRACK_ID,
      });
    } else if (prev !== 'closed' && next === 'closed') {
      defaultLogger.ui.popover.popoverClose({
        trackId: ONEKEY_ID_USAGE_TRACK_ID,
      });
    }
  }, []);
  // Closing the dialog unmounts an open panel without an onOpenChange.
  useEffect(
    () => () => {
      if (usagePanelRef.current !== 'closed') {
        // A late email callback must not log this close again.
        usagePanelRef.current = 'closed';
        defaultLogger.ui.popover.popoverClose({
          trackId: ONEKEY_ID_USAGE_TRACK_ID,
        });
      }
    },
    [],
  );
  // Web: the subtitle link span, which the wide-window panel anchors to and
  // opens on hover from.
  const [usageLinkElement, setUsageLinkElement] = useState<HTMLElement>();
  const [debugPanelOpenCount, setDebugPanelOpenCount] = useState(0);
  const [showKeylessLogoutAction, setShowKeylessLogoutAction] = useState(
    initialShowKeylessLogoutAction ?? false,
  );
  const loggingInProviderRef = useRef<EOAuthSocialLoginProvider | null>(null);
  const isEmailLoginStartingRef = useRef(false);
  const accountMismatchDetectedRef = useRef(
    initialShowKeylessLogoutAction ?? false,
  );
  const isDialogClosedForOAuthRef = useRef(false);
  loggingInProviderRef.current = loggingInProvider;
  const handleEmailSubmittingChange = useCallback(
    (nextIsEmailLoginStarting: boolean) => {
      isEmailLoginStartingRef.current = nextIsEmailLoginStarting;
      setIsEmailLoginStarting(nextIsEmailLoginStarting);
    },
    [],
  );
  const handleAccountMismatch = useCallback(() => {
    accountMismatchDetectedRef.current = true;
    if (!isDialogClosedForOAuthRef.current) {
      setShowKeylessLogoutAction(true);
    }
  }, []);
  const resetAccountMismatch = useCallback(() => {
    accountMismatchDetectedRef.current = false;
    if (!isDialogClosedForOAuthRef.current) {
      setShowKeylessLogoutAction(false);
    }
  }, []);
  const {
    localKeylessProvider,
    localKeylessWalletId,
    localKeylessProviderName,
    isLocalKeylessOAuthMode,
    getOAuthAccessToken,
    getFreshOAuthTokensForRegularLogin,
    rollbackProvisionalOAuthSession,
  } = useOneKeyIdLocalKeylessOAuth({
    localKeylessLoginPrepareResult,
    onAccountMismatch: handleAccountMismatch,
    forceAccountMismatchToast: true,
  });
  const loginMethods = getOneKeyIdLoginMethods({
    isLocalKeylessOAuthMode,
    isLocalKeylessDataUnavailable:
      localKeylessLoginPrepareResult?.status ===
      EOneKeyIdLoginWithLocalKeylessPrepareStatus.LocalKeylessDataUnavailable,
    localKeylessProvider,
  });
  const isEmailVerificationStep = emailVerificationEmail !== undefined;
  const signInMethodsAccordionValue = isEmailVerificationStep
    ? MORE_SIGN_IN_METHODS_VALUE
    : expandedSignInMethod;
  const isSignInMethodsExpanded =
    signInMethodsAccordionValue === MORE_SIGN_IN_METHODS_VALUE;
  const isLoginBusy = Boolean(loggingInProvider) || isEmailLoginStarting;

  // Fallback guard: the showOneKeyIdLoginDialog funnel already redirects the
  // ext action popup to the expand tab, but this dialog can also be rendered
  // directly. launchWebAuthFlow can never complete in the action popup
  // (Chrome destroys it on focus loss), so hand the flow off to the expand
  // tab on mount instead of showing the buttons.
  const shouldRedirectToExtExpandTab = shouldRunOneKeyIdAuthInExtExpandTab();
  const hasRedirectedToExtExpandTabRef = useRef(false);
  useEffect(() => {
    if (
      !shouldRedirectToExtExpandTab ||
      hasRedirectedToExtExpandTabRef.current
    ) {
      return;
    }
    hasRedirectedToExtExpandTabRef.current = true;
    void (async () => {
      await redirectOneKeyIdAuthToExtExpandTab({
        flow: EExtOneKeyIdAuthFlow.Login,
        toOneKeyIdPageOnLoginSuccess,
      });
      await onComplete();
      void onCancel?.();
    })();
  }, [
    onCancel,
    onComplete,
    shouldRedirectToExtExpandTab,
    toOneKeyIdPageOnLoginSuccess,
  ]);

  const performOAuthLogin = useCallback(
    async ({
      provider,
      useRegularOAuthLogin,
      closeDialogOnSuccess,
      identityExitOAuthHandoff,
      localKeylessContext,
    }: {
      provider: EOAuthSocialLoginProvider;
      useRegularOAuthLogin: boolean;
      closeDialogOnSuccess: boolean;
      identityExitOAuthHandoff?: IIdentityExitOAuthHandoff;
      localKeylessContext?: IOneKeyIdLocalKeylessOAuthContext;
    }) => {
      let isOneKeyIdLoginCommitted = false;
      let didUseOAuthSignIn = false;
      let didCloseDialogBeforeOAuth = false;
      let rollbackHandle: IKeylessOAuthSessionRollbackHandle | undefined;
      try {
        if (platformEnv.isNativeIOS && closeDialogOnSuccess) {
          // The iOS FullWindowOverlay sits above native auth controllers.
          // Wait for the dialog to disappear before presenting OAuth.
          await onComplete();
          didCloseDialogBeforeOAuth = true;
          isDialogClosedForOAuthRef.current = true;
        }
        let accessToken = '';
        let refreshToken = '';
        if (useRegularOAuthLogin) {
          const result = await getFreshOAuthTokensForRegularLogin({
            provider,
            missingTokenMessage: intl.formatMessage({
              id: ETranslations.global_unknown_error_retry_message,
            }),
          });
          accessToken = result.accessToken;
          refreshToken = result.refreshToken;
        } else {
          const result = await getOAuthAccessToken({
            provider,
            missingTokenMessage: intl.formatMessage({
              id: ETranslations.global_unknown_error_retry_message,
            }),
            localKeylessContext,
          });
          accessToken = result.accessToken;
          didUseOAuthSignIn = result.didUseOAuthSignIn;
          rollbackHandle = result.rollbackHandle;
        }
        try {
          if (useRegularOAuthLogin) {
            await backgroundApiProxy.servicePrime.apiOAuthLoginWithFreshSessionForLoggedOutState(
              {
                accessToken,
                refreshToken,
                ...(identityExitOAuthHandoff
                  ? { identityExitOAuthHandoff, provider }
                  : {}),
              },
            );
          } else {
            await backgroundApiProxy.servicePrime.apiOAuthLogin({
              accessToken,
            });
          }
          isOneKeyIdLoginCommitted = true;
        } catch (error) {
          if (
            !useRegularOAuthLogin &&
            shouldClearKeylessOAuthSessionAfterError(error)
          ) {
            if (didUseOAuthSignIn && rollbackHandle) {
              await rollbackProvisionalOAuthSession({ rollbackHandle });
            }
          }
          throw error;
        }
        showOneKeyIdLoginSuccessToast(intl, successToastMessage);
        if (closeDialogOnSuccess && !didCloseDialogBeforeOAuth) {
          await onComplete();
        }
        await onLoginSuccess?.();
      } catch (error) {
        if (
          !isOneKeyIdLoginCommitted &&
          (error as IOneKeyError | undefined)?.className ===
            EOneKeyErrorClassNames.OAuthLoginCancelError
        ) {
          defaultLogger.prime.subscription.onekeyIdOAuthLoginExited({
            method: provider,
            featureId: freeTrialFeatureId,
            reason: isDeliberateOAuthCancel(error) ? 'cancelled' : 'unknown',
          });
        }
        if (!isOneKeyIdLoginCommitted) {
          showOneKeyIdLoginFailedToast({ error, intl });
        }
        if (didCloseDialogBeforeOAuth && !isOneKeyIdLoginCommitted) {
          if (isPrimeUserBannedError(error)) {
            await onCancel?.();
          } else if (onReopenAfterOAuthFailure) {
            await onReopenAfterOAuthFailure({
              showKeylessLogoutAction: accountMismatchDetectedRef.current,
            });
          } else {
            await onCancel?.();
          }
        }
        throw error;
      }
    },
    [
      freeTrialFeatureId,
      getFreshOAuthTokensForRegularLogin,
      getOAuthAccessToken,
      intl,
      onCancel,
      onComplete,
      onLoginSuccess,
      onReopenAfterOAuthFailure,
      rollbackProvisionalOAuthSession,
      successToastMessage,
    ],
  );

  const handleSocialLogin = useCallback(
    async (provider: EOAuthSocialLoginProvider) => {
      if (loggingInProviderRef.current || isEmailLoginStartingRef.current) {
        return;
      }
      loggingInProviderRef.current = provider;
      try {
        resetAccountMismatch();
        setLoggingInProvider(provider);
        await performOAuthLogin({
          provider,
          useRegularOAuthLogin: false,
          closeDialogOnSuccess: true,
        });
      } catch {
        // performOAuthLogin owns user feedback and restores the iOS dialog.
      } finally {
        loggingInProviderRef.current = null;
        setLoggingInProvider(null);
      }
    },
    [performOAuthLogin, resetAccountMismatch],
  );

  const handleSwitchOAuthProvider = useCallback(
    async (
      provider: EOAuthSocialLoginProvider,
      options?: {
        expectedWalletId?: string;
        reuseBusyLock?: boolean;
      },
    ) => {
      const expectedWalletId =
        options?.expectedWalletId ?? localKeylessWalletId;
      if (
        (loggingInProviderRef.current && !options?.reuseBusyLock) ||
        isEmailLoginStartingRef.current ||
        !expectedWalletId
      ) {
        return;
      }
      loggingInProviderRef.current = provider;
      let didCloseDialogForNextStep = false;
      let didCompleteOAuthContinuation = false;
      try {
        resetAccountMismatch();
        setLoggingInProvider(provider);
        const result = await runIdentityExit(
          {
            type: 'switchOAuth',
            expectedWalletId,
            nextProvider: provider,
            scene: 'oneKeyIdLogin',
          },
          {
            confirmButtonTestID:
              'prime-login-switch-oauth-logout-keyless-wallet-confirm-btn',
            beforePresentReadyPlan: async () => {
              try {
                await onComplete();
                didCloseDialogForNextStep = true;
              } catch (error) {
                await onCancel?.();
                throw error;
              }
            },
            onCompletedReceipt: async (receipt) => {
              const continuation = receipt.startIndependentOneKeyIdOAuth;
              if (!continuation || continuation.provider !== provider) {
                throwLocalizedOneKeyIdLoginError({
                  intl,
                  reason:
                    'OAuth provider-switch continuation failed: unavailable.',
                });
              }
              await backgroundApiProxy.serviceIdentityExit.validateOAuthHandoffBeforeLaunch(
                {
                  handoff: continuation.handoff,
                  provider,
                },
              );
              await performOAuthLogin({
                provider,
                useRegularOAuthLogin: true,
                closeDialogOnSuccess: false,
                identityExitOAuthHandoff: continuation.handoff,
              });
              didCompleteOAuthContinuation = true;
            },
          },
        );
        if (
          didCloseDialogForNextStep &&
          (result.status !== 'completed' || !didCompleteOAuthContinuation)
        ) {
          await onCancel?.();
        }
      } finally {
        loggingInProviderRef.current = null;
        if (!didCloseDialogForNextStep) {
          setLoggingInProvider(null);
        }
      }
    },
    [
      intl,
      localKeylessWalletId,
      onCancel,
      onComplete,
      performOAuthLogin,
      resetAccountMismatch,
      runIdentityExit,
    ],
  );

  const handleMalformedKeylessOAuth = useCallback(
    async (provider: EOAuthSocialLoginProvider) => {
      if (loggingInProviderRef.current || isEmailLoginStartingRef.current) {
        return;
      }
      loggingInProviderRef.current = provider;
      resetAccountMismatch();
      setLoggingInProvider(provider);

      let inspection;
      try {
        inspection =
          await backgroundApiProxy.serviceKeylessWallet.inspectLocalKeylessWalletForOAuth();
      } catch (error) {
        logOneKeyIdLoginFailureReason(
          `PrimeLoginOAuthDialog failed to inspect local Keyless wallet: ${getSanitizedAuthErrorText(
            error,
          )} prepareResult=${scrubSensitiveErrorMessageText(
            localKeylessLoginPrepareResult?.errorMessage || '',
          )} prepareError=${scrubSensitiveErrorMessageText(
            localKeylessLoginPrepareErrorMessage || '',
          )}`,
          error,
          { trigger: 'interactive' },
        );
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.keyless_wallet_data_unavailable__title,
          }),
          message: intl.formatMessage({
            id: ETranslations.keyless_wallet_data_unavailable__desc,
          }),
        });
        loggingInProviderRef.current = null;
        setLoggingInProvider(null);
        return;
      }

      if (inspection.status === ELocalKeylessWalletOAuthState.Absent) {
        try {
          await performOAuthLogin({
            provider,
            useRegularOAuthLogin: true,
            closeDialogOnSuccess: true,
          });
        } finally {
          loggingInProviderRef.current = null;
          setLoggingInProvider(null);
        }
        return;
      }

      if (inspection.status === ELocalKeylessWalletOAuthState.Ready) {
        if (inspection.provider !== provider) {
          await handleSwitchOAuthProvider(provider, {
            expectedWalletId: inspection.walletId,
            reuseBusyLock: true,
          });
          return;
        }
        try {
          await performOAuthLogin({
            provider,
            useRegularOAuthLogin: false,
            closeDialogOnSuccess: true,
            localKeylessContext: {
              provider: inspection.provider,
              walletId: inspection.walletId,
            },
          });
        } finally {
          loggingInProviderRef.current = null;
          setLoggingInProvider(null);
        }
        return;
      }

      let didCloseDialogForNextStep = false;
      let didCompleteOAuthContinuation = false;
      try {
        const result = await runIdentityExit(
          {
            type: 'recoverMalformedKeyless',
            expectedWalletId: inspection.walletId,
            nextProvider: provider,
            scene: 'oneKeyIdLogin',
          },
          {
            confirmButtonTestID:
              'prime-login-recover-keyless-wallet-confirm-btn',
            beforePresentReadyPlan: async () => {
              try {
                await onComplete();
                didCloseDialogForNextStep = true;
              } catch (error) {
                await onCancel?.();
                throw error;
              }
            },
            onCompletedReceipt: async (receipt) => {
              const continuation = receipt.startIndependentOneKeyIdOAuth;
              if (!continuation || continuation.provider !== provider) {
                throwLocalizedOneKeyIdLoginError({
                  intl,
                  reason:
                    'OAuth continuation after Keyless recovery failed: unavailable.',
                });
              }
              await backgroundApiProxy.serviceIdentityExit.validateOAuthHandoffBeforeLaunch(
                { handoff: continuation.handoff, provider },
              );
              await performOAuthLogin({
                provider,
                useRegularOAuthLogin: true,
                closeDialogOnSuccess: false,
                identityExitOAuthHandoff: continuation.handoff,
              });
              didCompleteOAuthContinuation = true;
            },
          },
        );
        if (
          didCloseDialogForNextStep &&
          (result.status !== 'completed' || !didCompleteOAuthContinuation)
        ) {
          await onCancel?.();
        }
      } finally {
        loggingInProviderRef.current = null;
        if (!didCloseDialogForNextStep) {
          setLoggingInProvider(null);
        }
      }
    },
    [
      handleSwitchOAuthProvider,
      intl,
      localKeylessLoginPrepareResult?.errorMessage,
      localKeylessLoginPrepareErrorMessage,
      onCancel,
      onComplete,
      performOAuthLogin,
      resetAccountMismatch,
      runIdentityExit,
    ],
  );

  const handleLogoutKeylessWallet = useCallback(async () => {
    if (
      loggingInProviderRef.current ||
      isEmailLoginStartingRef.current ||
      !localKeylessWalletId
    ) {
      return;
    }
    let didCloseDialogForNextStep = false;
    await runIdentityExit(
      {
        type: 'removeKeyless',
        expectedWalletId: localKeylessWalletId,
        scene: 'oneKeyIdLogin',
      },
      {
        beforePresentReadyPlan: async () => {
          try {
            await onComplete();
            didCloseDialogForNextStep = true;
          } catch (error) {
            await onCancel?.();
            throw error;
          }
        },
      },
    );
    if (didCloseDialogForNextStep) {
      await onCancel?.();
    }
  }, [localKeylessWalletId, onCancel, onComplete, runIdentityExit]);

  // A press on the link turns a hover open into a regular one; the anchored
  // form and its registration stay the same, only the hover handling and the
  // backdrop switch.
  const handleShowUsage = useCallback(() => {
    if (usagePanelRef.current !== 'press') {
      updateUsagePanel('press');
    }
  }, [updateUsagePanel]);
  // The code step drops the header and its link: a panel left open there would
  // have nothing to anchor to or hover away from.
  const handleEmailVerificationEmailChange = useCallback(
    (email: string | undefined) => {
      setEmailVerificationEmail(email);
      if (email !== undefined) {
        updateUsagePanel('closed');
      }
    },
    [updateUsagePanel],
  );
  // The popover reports hover opens and its own closes.
  const handleUsagePopoverOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        updateUsagePanel('closed');
        return;
      }
      if (usagePanelRef.current === 'closed') {
        updateUsagePanel('hover');
      }
    },
    [updateUsagePanel],
  );

  const renderOAuthLoginMethod = (method: IOneKeyIdLoginMethod) => {
    const providerName =
      method.provider === EOAuthSocialLoginProvider.Google ? 'Google' : 'Apple';
    const handleOAuthPress = () => {
      defaultLogger.prime.subscription.onekeyIdOAuthLoginClick({
        method: method.provider,
        featureId: freeTrialFeatureId,
      });
      if (method.requiresMalformedKeylessRecovery) {
        void handleMalformedKeylessOAuth(method.provider);
        return;
      }
      if (method.requiresKeylessLogout) {
        void handleSwitchOAuthProvider(method.provider);
        return;
      }
      void handleSocialLogin(method.provider);
    };
    return (
      <OneKeyOAuthButton
        key={method.provider}
        provider={method.provider}
        testID={`prime-login-oauth-${method.provider}-btn`}
        disabled={isLoginBusy}
        loading={loggingInProvider === method.provider}
        onPress={handleOAuthPress}
        label={intl.formatMessage(
          { id: ETranslations.continue_with_social_platform },
          { platform: providerName },
        )}
      />
    );
  };

  if (shouldRedirectToExtExpandTab) {
    // Render nothing while the expand-tab handoff closes this dialog.
    return null;
  }

  // Every locale ends this message with the link, so the formatted parts are
  // the leading sentence followed by the link.
  const purposeParts = [
    intl.formatMessage(
      { id: ETranslations.onekey_id_purpose__desc },
      {
        link: (chunks: ReactNode[]) => (
          <OneKeyIdUsageLink
            key="usage-link"
            onPress={handleShowUsage}
            onElementChange={setUsageLinkElement}
          >
            {chunks}
          </OneKeyIdUsageLink>
        ),
      },
    ),
  ].flat();
  const purposeLink = purposeParts[purposeParts.length - 1];
  const purposeLeadingText = purposeParts.slice(0, -1);

  const titleContent = (
    <Dialog.Title testID="prime-login-title">
      {intl.formatMessage({
        id: freeTrialFeatureId
          ? PRIME_FREE_USE_LOGIN_TITLE[freeTrialFeatureId]
          : ETranslations.sign_in_to_onekey_id__title,
      })}
    </Dialog.Title>
  );

  // Free use entry only: Prime is the other answer to "sign in to use this
  // feature", so it sits below the sign-in methods as its own row.
  const handleViewPrime = () => {
    if (isLoginBusy || !onViewPrime) {
      return;
    }
    void onViewPrime();
  };
  // Free use entry only: the subtitle ends with a dashed link to Prime, in
  // the place where the OneKey ID purpose shows "Learn more".
  const freeUseSubtitle = freeTrialFeatureId
    ? getPrimeFreeUseLoginSubtitle({
        featureId: freeTrialFeatureId,
        config: freeTrialConfig.data,
      })
    : undefined;
  // Every locale ends these messages with the link, like the OneKey ID
  // purpose above.
  const freeUseSubtitleParts = freeUseSubtitle
    ? [
        intl.formatMessage(
          { id: freeUseSubtitle.id },
          {
            count: freeUseSubtitle.count,
            link: (chunks: ReactNode[]) => (
              <SizableText
                key="view-prime-link"
                testID="prime-login-free-use-get-prime"
                size="$bodyLg"
                color="$textSubdued"
                cursor="pointer"
                onPress={handleViewPrime}
              >
                {chunks}
              </SizableText>
            ),
          },
        ),
      ].flat()
    : [];
  // DashText dashes only its children, so the link has to be the last part;
  // anything else (a locale with trailing text, a missing key) renders plain.
  const freeUseLink = freeUseSubtitleParts[freeUseSubtitleParts.length - 1];
  const isFreeUseLinkLast =
    isValidElement(freeUseLink) && freeUseLink.key === 'view-prime-link';

  return (
    <Stack>
      {isEmailVerificationStep ? null : (
        <Dialog.Header>
          <Dialog.Icon icon="OnekeyBrand" />
          {isSignInMethodsExpanded && !isLoginBusy ? (
            <MultipleClickStack
              key={debugPanelOpenCount}
              devSettingsOnly
              testID="prime-login-debug-trigger"
              onPress={() => setDebugPanelOpenCount((count) => count + 1)}
            >
              {titleContent}
            </MultipleClickStack>
          ) : (
            titleContent
          )}
          {freeTrialFeatureId ? (
            <YStack mt="$1.5">
              {isFreeUseLinkLast ? (
                <DashText
                  size="$bodyLg"
                  color="$textSubdued"
                  leadingText={freeUseSubtitleParts.slice(0, -1)}
                  dashColor="$textDisabled"
                  dashLength={3}
                  dashGap={2}
                  dashThickness={1}
                  dashSpacing={2}
                >
                  {freeUseLink}
                </DashText>
              ) : (
                <SizableText size="$bodyLg" color="$textSubdued">
                  {freeUseSubtitleParts}
                </SizableText>
              )}
            </YStack>
          ) : (
            <YStack mt="$1.5">
              <DashText
                size="$bodyLg"
                color="$textSubdued"
                leadingText={purposeLeadingText}
                dashColor="$textDisabled"
                dashLength={3}
                dashGap={2}
                dashThickness={1}
                dashSpacing={2}
              >
                {purposeLink}
              </DashText>
            </YStack>
          )}
        </Dialog.Header>
      )}
      <YStack gap="$3">
        {isEmailVerificationStep ? null : (
          <>
            {loginMethods.map(renderOAuthLoginMethod)}
            {isLocalKeylessOAuthMode && localKeylessProvider ? (
              <SizableText size="$bodySm" color="$textSubdued" ta="center">
                {intl.formatMessage(
                  { id: ETranslations.use_keyless_linked_account__desc },
                  { provider: localKeylessProviderName },
                )}
              </SizableText>
            ) : null}
          </>
        )}
        <Accordion
          type="single"
          collapsible
          value={signInMethodsAccordionValue}
          onValueChange={setExpandedSignInMethod}
        >
          <Accordion.Item value={MORE_SIGN_IN_METHODS_VALUE}>
            {isEmailVerificationStep ? null : (
              <Accordion.Trigger
                unstyled
                testID="prime-login-more-methods-trigger"
                disabled={isLoginBusy}
                alignSelf="center"
                minHeight={44}
                px="$1"
                py="$2"
                borderWidth={0}
                bg="$transparent"
                flexDirection="row"
                alignItems="center"
                justifyContent="center"
                gap="$1"
                hoverStyle={{ opacity: 0.8 }}
                pressStyle={{ opacity: 0.7 }}
                focusVisibleStyle={{
                  outlineColor: '$focusRing',
                  outlineStyle: 'solid',
                  outlineWidth: 2,
                }}
              >
                {({ open }: { open: boolean }) => (
                  <>
                    <SizableText
                      size="$bodyMdMedium"
                      color="$textSubdued"
                      textAlign="center"
                    >
                      {intl.formatMessage({
                        id: ETranslations.more_sign_in_methods__action,
                      })}
                    </SizableText>
                    <Stack transition="quick" rotate={open ? '180deg' : '0deg'}>
                      <Icon
                        name="ChevronDownSmallOutline"
                        size="$4"
                        color="$iconSubdued"
                      />
                    </Stack>
                  </>
                )}
              </Accordion.Trigger>
            )}
            <HeightTransition hide={!isSignInMethodsExpanded}>
              <Accordion.Content
                unstyled
                forceMount
                testID="prime-login-more-methods-content"
                p={0}
                pt={isEmailVerificationStep ? 0 : '$3'}
                pointerEvents={isSignInMethodsExpanded ? 'auto' : 'none'}
                aria-hidden={!isSignInMethodsExpanded}
                accessibilityElementsHidden={!isSignInMethodsExpanded}
                importantForAccessibility={
                  isSignInMethodsExpanded ? 'auto' : 'no-hide-descendants'
                }
                {...(platformEnv.isNative
                  ? {}
                  : { inert: !isSignInMethodsExpanded })}
              >
                <PrimeLoginEmailDialogV2
                  embedded
                  successToastMessage={successToastMessage}
                  debugPanelOpenCount={debugPanelOpenCount}
                  embeddedVerificationEmail={emailVerificationEmail}
                  onEmbeddedVerificationEmailChange={
                    handleEmailVerificationEmailChange
                  }
                  disabled={Boolean(loggingInProvider)}
                  onSubmittingChange={handleEmailSubmittingChange}
                  onComplete={onComplete}
                  onLoginSuccess={onLoginSuccess}
                  onCancel={onCancel}
                />
              </Accordion.Content>
            </HeightTransition>
          </Accordion.Item>
        </Accordion>
        {!isEmailVerificationStep &&
        showKeylessLogoutAction &&
        isLocalKeylessOAuthMode ? (
          <YStack gap="$2" ai="center">
            <SizableText size="$bodySm" color="$textSubdued" ta="center">
              {intl.formatMessage({
                id: ETranslations.keyless_wallet_verify_pin_account_mismatch_desc,
              })}
            </SizableText>
            <Button
              size="small"
              variant="secondary"
              icon="LogoutOutline"
              testID="prime-login-oauth-logout-keyless-wallet-btn"
              disabled={isLoginBusy}
              onPress={handleLogoutKeylessWallet}
            >
              {intl.formatMessage({
                id: ETranslations.log_out_wallet,
              })}
            </Button>
          </YStack>
        ) : null}
      </YStack>
      {isEmailVerificationStep ? null : <Dialog.Footer showFooter={false} />}
      {/* Kept outside Dialog.Header, which hands its children to the dialog
          frame through context. */}
      <OneKeyIdUsagePopover
        open={usagePanel !== 'closed'}
        onOpenChange={handleUsagePopoverOpenChange}
        hoverable={usagePanel !== 'press'}
        webAnchorElement={usageLinkElement}
      />
    </Stack>
  );
}

export default PrimeLoginOAuthDialog;
