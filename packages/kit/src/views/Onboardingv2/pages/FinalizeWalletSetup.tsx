import { useCallback, useEffect, useRef, useState } from 'react';

import { range } from 'lodash';
import { type IntlShape, useIntl } from 'react-intl';
import {
  Easing,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  AnimatePresence,
  Button,
  Dialog,
  HeightTransition,
  Icon,
  LinearGradient,
  Notice,
  SizableText,
  Toast,
  XStack,
  YStack,
  resetOnboardingModal,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_OPACITY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import { PrimeGiftOffer } from '@onekeyhq/kit/src/views/Prime/components/PrimeGiftOffer';
import type {
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import type { IThirdPartyConnectedDevicePayload } from '@onekeyhq/kit-bg/src/services/ServiceHardware/adapters/types';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { usePrimeGiftEligibilityPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import type {
  IHardwareErrorRecoveryHint,
  IOneKeyError,
  IOneKeyErrorI18nInfo,
} from '@onekeyhq/shared/src/errors/types/errorTypes';
import { convertThirdPartyDeviceError } from '@onekeyhq/shared/src/errors/utils/thirdPartyDeviceErrorUtils';
import type { IThirdPartyDeviceErrorPayload } from '@onekeyhq/shared/src/errors/utils/thirdPartyDeviceErrorUtils';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  EAppEventBusNames,
  EFinalizeWalletSetupSteps,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { getThirdPartyBleRecoveryGuide } from '@onekeyhq/shared/src/hardware/thirdPartyBleRecovery';
import {
  EThirdPartyHardwareRetryAction,
  getThirdPartyHardwareRetryAction,
} from '@onekeyhq/shared/src/hardware/thirdPartyHardwareRetry';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { isKnownTranslationKey } from '@onekeyhq/shared/src/locale/translationKeys';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { buildWalletCreatedAtISOString } from '@onekeyhq/shared/src/referralCode/creationRecordUtils';
import type { ICheckWalletBindStatusResponse } from '@onekeyhq/shared/src/referralCode/type';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
  type EOnboardingPagesV2,
  type IOnboardingParamListV2,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';
import { EMnemonicType } from '@onekeyhq/shared/src/utils/secret';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { EHardwareTransportType } from '@onekeyhq/shared/types';
import {
  EHardwareVendor,
  type IOneKeyDeviceFeatures,
} from '@onekeyhq/shared/types/device';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { useKeylessSunset } from '../../../components/KeylessWallet/useKeylessSunset';
import { getKeylessOnboardingPin } from '../../../components/KeylessWallet/useKeylessWallet';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useDeviceStageBurst } from '../../../hooks/useDeviceStageBurst';
import { useUserWalletProfile } from '../../../hooks/useUserWalletProfile';
import { useKeylessWebFlowAutoConnectDapp } from '../../../hooks/useWebDapp/useKeylessWebFlow';
import { waitForDeviceStageExit } from '../../../provider/Container/DeviceStageContainer/waitForDeviceStageExit';
import { ensureLedgerCoreAppsReady } from '../../../provider/Container/ThirdPartyHardwareUiStateContainer/LedgerInstallCoreAppsDialog';
import {
  type IFinalizeWalletSetupAccountCreationResult,
  useAccountSelectorActions,
} from '../../../states/jotai/contexts/accountSelector/actions';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector/atoms';
import { withPromptPasswordVerify } from '../../../utils/passwordUtils';
import {
  flushPendingExistingWalletSwitchToast,
  setExistingWalletSwitchToastDeferred,
} from '../../../utils/toastExistingWalletSwitch';
import { TermsAndPrivacy } from '../../Onboarding/pages/GetStarted/components/TermsAndPrivacy';
import { OnboardingPage } from '../components/Layout';
import {
  type IShowOnboardingInviteCodeDialog,
  useShowOnboardingInviteCodeDialog,
} from '../components/OnboardingInviteCodeDialog';
import { OrbShader } from '../components/OrbShader';
import {
  useConnectDeviceError,
  useDeviceConnect,
} from '../hooks/useDeviceConnect';
import { OnboardingTestIDs } from '../testIDs';
import {
  getForceTransportType,
  getHardwareCommunicationTypeString,
  trackHardwareWalletConnection,
} from '../utils';
import {
  enterWalletAfterOnboarding,
  registerOnboardingCompletion,
} from '../utils/enterWalletAfterOnboarding';

import {
  FinalizeWalletSetupAttempts,
  resolveOperationReleaseForAttempt,
} from './finalizeWalletSetupOperationUtils';

import type {
  IFinalizeWalletSetupActiveOperation,
  IFinalizeWalletSetupOperation,
} from './finalizeWalletSetupOperationUtils';
import type { SearchDevice } from '@onekeyfe/hd-core';

const POPUP_LAYERED_SHADOW =
  'inset 0 1px 0 0 rgba(255, 255, 255, 0.08), inset 0 0 0 1px rgba(255, 255, 255, 0.04), 0 0 0 1px rgba(0, 0, 0, 0.16), 0 1px 1px -0.5px rgba(0, 0, 0, 0.18), 0 3px 3px -1.5px rgba(0, 0, 0, 0.18), 0 6px 6px -3px rgba(0, 0, 0, 0.18), 0 12px 12px -6px rgba(0, 0, 0, 0.18)';

// Stable identity: HeightTransition memoizes its style prop.
const fullWidthStyle = {
  width: '100%',
} as const;
const fixErrorString = (errorMessage: string) => {
  if (errorMessage.toLowerCase() === 'no wallet creation strategy') {
    return ETranslations.hardware_user_cancel_error;
  }
  return errorMessage;
};

function stringifyOptionalFailureField(value: unknown) {
  if (typeof value === 'string') {
    return value;
  }
  if (value) {
    return String(value);
  }
  return undefined;
}

function getTrezorConnectFailureDebugPayload(payload: unknown) {
  const failure =
    payload && typeof payload === 'object'
      ? (payload as {
          code?: unknown;
          error?: unknown;
          message?: unknown;
          params?: unknown;
        })
      : undefined;
  const errorText = stringifyOptionalFailureField(failure?.error);
  const messageText = stringifyOptionalFailureField(failure?.message);
  return {
    code: failure?.code,
    error: errorText,
    message: messageText,
    params: failure?.params,
    raw: failure ? undefined : String(payload),
  };
}

function getTrezorConnectFailureMessage(payload: unknown) {
  const failure = getTrezorConnectFailureDebugPayload(payload);
  return failure.error || failure.message;
}

function getTrezorConnectFailureError(
  payload: unknown,
  vendor: EHardwareVendor,
  intl: IntlShape,
) {
  const failure =
    payload && typeof payload === 'object'
      ? (payload as Partial<IThirdPartyDeviceErrorPayload>)
      : undefined;
  if (typeof failure?.code === 'number' && typeof failure.error === 'string') {
    return convertThirdPartyDeviceError(
      {
        ...failure,
        code: failure.code,
        error: failure.error,
      },
      { vendor },
    );
  }
  const failureMessage = getTrezorConnectFailureMessage(payload);
  if (failureMessage) {
    return new OneKeyLocalError(failureMessage);
  }
  return new OneKeyLocalError({
    message: intl.formatMessage({
      id: ETranslations.trezor_connect_failed_before_wallet_creation__msg,
    }),
  });
}

// EncryptingData is declared in the enum but never emitted; fall back to the
// CreatingWallet copy so the UI has something to show if it ever appears.
const STEP_MESSAGE_IDS: Record<EFinalizeWalletSetupSteps, ETranslations> = {
  [EFinalizeWalletSetupSteps.ConnectingDevice]:
    ETranslations.connecting_your_device,
  [EFinalizeWalletSetupSteps.CreatingWallet]:
    ETranslations.onboarding_finalize_creating_wallet,
  [EFinalizeWalletSetupSteps.GeneratingAccounts]:
    ETranslations.onboarding_finalize_generating_accounts,
  [EFinalizeWalletSetupSteps.EncryptingData]:
    ETranslations.onboarding_finalize_creating_wallet,
  [EFinalizeWalletSetupSteps.Ready]: ETranslations.your_wallet_is_ready,
};

function StepTextSwap({ text }: { text: string }) {
  return (
    <YStack w="100%" h={32} position="relative" overflow="hidden">
      <AnimatePresence>
        <SizableText
          key={text}
          position="absolute"
          top={0}
          left={0}
          right={0}
          size="$heading2xl"
          textAlign="center"
          transition="medium"
          animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
          enterStyle={{ opacity: 0, y: 16 }}
          exitStyle={{ opacity: 0, y: -16 }}
        >
          {text}
        </SizableText>
      </AnimatePresence>
    </YStack>
  );
}

// Invisible child of `<OnboardingPage>` whose only job is to call
// `useShowOnboardingInviteCodeDialog()` from a position where `PageContext`
// is available, so `useInPageDialog` can capture the page's `pagePortalId`.
// Without this, the hook captures `pagePortalId = undefined` and falls back
// to `FULL_WINDOW_OVERLAY_PORTAL` on iOS, which is rendered above the
// signature-confirm modal pushed by Apply.
function OnboardingInviteCodeDialogBridge({
  bridgeRef,
}: {
  bridgeRef: React.MutableRefObject<IShowOnboardingInviteCodeDialog | null>;
}) {
  const show = useShowOnboardingInviteCodeDialog();
  useEffect(() => {
    bridgeRef.current = show;
    return () => {
      if (bridgeRef.current === show) {
        bridgeRef.current = null;
      }
    };
  }, [show, bridgeRef]);
  return null;
}

function FinalizeWalletSetupPage({
  route,
}: IPageScreenProps<
  IOnboardingParamListV2,
  EOnboardingPagesV2.FinalizeWalletSetup
>) {
  const intl = useIntl();
  const navigation = useAppNavigation();

  const [setupError, setSetupError] = useState<
    | {
        messageId: ETranslations;
        code?: number;
        info?: IOneKeyErrorI18nInfo;
        recovery?: IHardwareErrorRecoveryHint;
        operationMayHaveCompleted?: boolean;
      }
    | undefined
  >(undefined);
  const [
    isWalletCreationReadyForReferralCheck,
    setIsWalletCreationReadyForReferralCheck,
  ] = useState(false);
  const [isWalletCreationRecordHandled, setIsWalletCreationRecordHandled] =
    useState(false);

  const created = useRef(false);
  // Hardware create in flight. `created` only guards the mnemonic branch;
  // without this, a remount (back-swipe + re-select) fires a second
  // createWallet concurrently with the abandoned one.
  const hardwareCreateInFlightRef = useRef(false);
  const setupAttemptsRef = useRef(new FinalizeWalletSetupAttempts());
  const activeThirdPartyOperationRef = useRef<
    IFinalizeWalletSetupActiveOperation | undefined
  >(undefined);
  const createdWalletRef = useRef<IDBWallet | undefined>(undefined);
  const prefetchedGiftSerialNoRef = useRef<string | undefined>(undefined);
  const [creatingGiftWalletId, setCreatingGiftWalletId] = useState<string>();
  const accountCreationResultRef = useRef<
    IFinalizeWalletSetupAccountCreationResult | undefined
  >(undefined);
  const mnemonic = route?.params?.mnemonic;
  const mnemonicType = route?.params?.mnemonicType;
  const deviceData = route?.params?.deviceData;
  const connectProtocol = route?.params?.connectProtocol;
  const ledgerTabValue = route?.params?.tabValue;
  const isFirmwareVerified = route?.params?.isFirmwareVerified;
  const isWalletBackedUp = route?.params?.isWalletBackedUp;
  const isKeylessWallet = route?.params?.isKeylessWallet;
  const keylessDetailsInfo = route?.params?.keylessDetailsInfo;
  const shouldAutoResetKeylessPinAfterRestore =
    route?.params?.shouldAutoResetKeylessPinAfterRestore;

  // Hardware path starts with "Connecting to device" because connectDevice()
  // runs before the backend wallet creation pipeline emits any events.
  const initialStep = route?.params?.deviceData
    ? EFinalizeWalletSetupSteps.ConnectingDevice
    : EFinalizeWalletSetupSteps.CreatingWallet;

  const [currentStep, setCurrentStep] =
    useState<EFinalizeWalletSetupSteps>(initialStep);

  const stepQueue = useRef<EFinalizeWalletSetupSteps[]>([]);

  const closePageCalled = useRef(false);
  // Prefetched referral bind-status check started the moment the Ready step
  // fires. Reading off this ref in `handleLetsGo` avoids paying the network
  // round-trip after the user clicks Enter wallet — by then it's usually
  // already resolved, so the button feels instant.
  const referralCheckPromiseRef = useRef<
    Promise<ICheckWalletBindStatusResponse | undefined>
  >(Promise.resolve(undefined));
  const closePage = useCallback(() => {
    closePageCalled.current = true;
    void backgroundApiProxy.serviceHardware.clearForceTransportType();
    resetOnboardingModal();
  }, []);

  const {
    setPendingKeylessAutoConnectWalletId,
    openKeylessAutoConnectDappModal,
  } = useKeylessWebFlowAutoConnectDapp();
  // The show function captures `pagePortalId` at hook-call time via
  // `usePageContext()` inside `useInPageDialog`. This call site sits OUTSIDE
  // the `<OnboardingPage>` (= `<Page>`) wrapper rendered below, so the
  // context is empty and the dialog would fall back to
  // `FULL_WINDOW_OVERLAY_PORTAL` on iOS — which sits above the signature
  // confirm modal and re-introduces the occlusion that 176b3c556c set out
  // to fix. Defer the hook to a bridge component mounted inside
  // `<OnboardingPage>` (Page context is available there); the ref carries
  // the captured callback back here so `handleLetsGo` can invoke it.
  const showInviteCodeDialogRef =
    useRef<IShowOnboardingInviteCodeDialog | null>(null);
  const readyReferralCheckHandledRef = useRef(false);

  // Hold the "existing wallet switched" toast until the user confirms with
  // Enter wallet, so it doesn't pop over the setup progress animation.
  useEffect(() => {
    setExistingWalletSwitchToastDeferred(true);
    return () => {
      // Flush before releasing so the toast still fires if the page was
      // dismissed without Enter wallet (hardware back, app kill, etc.);
      // the setter would otherwise drop the pending result.
      flushPendingExistingWalletSwitchToast();
      setExistingWalletSwitchToastDeferred(false);
    };
  }, []);

  // Set only for those who got here without agreeing on Get Started and whom
  // the terms dialog never asked, such as a new user connecting a hardware
  // wallet from device management. As on Get Started, the notice sits above
  // Enter wallet and tapping it counts as agreeing.
  const [termsVersion, setTermsVersion] = useState<string>();
  useEffect(() => {
    void (async () => {
      try {
        setTermsVersion(
          await backgroundApiProxy.serviceSetting.getTermsConsentPendingVersion(),
        );
      } catch {
        // No notice: the terms dialog asks after entering the wallet.
      }
    })();
  }, []);

  const { isSunset: isKeylessSunset } = useKeylessSunset();

  const handleLetsGo = useCallback(() => {
    if (termsVersion) {
      void backgroundApiProxy.serviceSetting
        .acceptTermsConsent({ source: 'wallet_ready', version: termsVersion })
        .catch(() => undefined);
    }
    const result = enterWalletAfterOnboarding(route.key);
    const restoredKeylessWalletId = createdWalletRef.current?.id;
    if (isKeylessWallet && isKeylessSunset && restoredKeylessWalletId) {
      setTimeout(() => {
        navigation.pushModal(EModalRoutes.AccountManagerStacks, {
          screen: EAccountManagerStacksRoutes.KeylessMigrationTargetSetup,
          params: {
            sourceWalletId: restoredKeylessWalletId,
          },
        });
      }, 300);
    }
    return result;
  }, [isKeylessSunset, isKeylessWallet, navigation, route.key, termsVersion]);

  const processNextStep = useCallback(() => {
    while (stepQueue.current.length > 0) {
      const nextStep = stepQueue.current.shift();
      if (nextStep) {
        setCurrentStep(nextStep);
      }
    }
  }, []);

  const goNextStep = useCallback(
    (step: EFinalizeWalletSetupSteps) => {
      if (!stepQueue.current.includes(step)) {
        stepQueue.current.push(step);
      }
      processNextStep();
    },
    [processNextStep],
  );

  const actions = useAccountSelectorActions();
  const {
    activeAccount: { wallet: activeWallet },
  } = useActiveAccount({ num: 0 });
  const [{ hardwareTransportType }] = useSettingsPersistAtom();
  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();

  const { connectDevice, createHWWallet } = useDeviceConnect();
  const { ensureBurst, endBurst } = useDeviceStageBurst();
  const createWallet = useCallback(async () => {
    const attempt = setupAttemptsRef.current.begin();
    // The operation this run opened itself, so a superseded run can still
    // release it without touching the ref a newer run owns.
    let ownThirdPartyOperation: IFinalizeWalletSetupOperation | undefined;
    let pairingCancellation: { error: unknown } | undefined;
    const isCurrentAttempt = () => setupAttemptsRef.current.isCurrent(attempt);
    // The stage hold is opened inside the hardware branch below, and only
    // there: a software wallet (new mnemonic, import, keyless restore) has
    // no device, and a hold taken here regardless painted the connecting
    // replica over its password prompt 120ms later. endBurst() in the
    // finally is a no-op for a run that never held.
    try {
      let hdWalletCreatedResult:
        | {
            wallet: IDBWallet;
            indexedAccount: IDBIndexedAccount | undefined;
            isOverrideWallet: boolean | undefined;
          }
        | undefined;
      if (mnemonic && !created.current) {
        await withPromptPasswordVerify({
          run: async () => {
            if (mnemonicType === EMnemonicType.TON) {
              await actions.current.createTonImportedWallet({ mnemonic });
              return;
            }
            const shouldRunAutoReset =
              !!isKeylessWallet && !!shouldAutoResetKeylessPinAfterRestore;
            hdWalletCreatedResult = await actions.current.createHDWallet({
              mnemonic,
              isWalletBackedUp,
              isKeylessWallet,
              keylessDetailsInfo,
            });
            // `isOverrideWallet` is set by serviceAccount when the same-hash
            // dedup branch ran — i.e. the mnemonic matches an existing
            // wallet. The invite-code dialog is a setup ritual for first-
            // time creation only, so skip the bind check on re-imports.
            // Mirrors the HW branch's `existingWalletIds` filter.
            if (!hdWalletCreatedResult.isOverrideWallet) {
              createdWalletRef.current = hdWalletCreatedResult.wallet;
            }
            if (shouldRunAutoReset) {
              void (async () => {
                try {
                  if (!keylessDetailsInfo?.keylessOwnerId) {
                    return;
                  }
                  const token =
                    await backgroundApiProxy.serviceKeylessWallet.getActiveKeylessOAuthAccessTokenForLocalWallet();
                  if (!token) {
                    return;
                  }
                  const pin = await getKeylessOnboardingPin();
                  if (!pin) {
                    console.error(
                      'Skip keyless auto reset pin: missing onboarding token or pin.',
                    );
                    return;
                  }

                  await backgroundApiProxy.serviceKeylessWallet.autoResetKeylessWalletPinAfterRestoreForSameEmailAccount(
                    {
                      token,
                      pin,
                    },
                  );
                } catch (autoResetError) {
                  console.error(
                    'autoResetKeylessWalletPinAfterRestoreForSameEmailAccount error:',
                    autoResetError,
                  );
                  // A swallowed failure here leaves the server share under
                  // the old provider/PIN while the UI reports success —
                  // an inconsistent keyless wallet state. Mirror the reason
                  // into exported logs so it stays diagnosable in production
                  // (the bg-side @toastIfError decorator already surfaces a
                  // toast for this rejected background call).
                  defaultLogger.wallet.keyless.dataCorruptedError({
                    reason: `autoResetKeylessWalletPinAfterRestoreForSameEmailAccount failed: ${
                      (autoResetError as Error | undefined)?.message ||
                      String(autoResetError)
                    }`,
                  });
                }
              })();
            }

            if (isKeylessWallet && keylessDetailsInfo) {
              defaultLogger.account.wallet.walletAdded({
                status: 'success',
                addMethod: 'CreateKeylessWallet',
                isSoftwareWalletOnlyUser: true,
                details: {
                  provider:
                    keylessDetailsInfo.keylessProvider ===
                    EOAuthSocialLoginProvider.Google
                      ? 'google'
                      : 'apple',
                },
              });

              if (
                platformEnv.isExtension &&
                accountUtils.isKeylessWallet({
                  walletId: hdWalletCreatedResult?.wallet.id,
                })
              ) {
                setPendingKeylessAutoConnectWalletId(
                  hdWalletCreatedResult?.wallet.id,
                );
              }
            }
          },
        });
        created.current = true;
      } else if (deviceData && isFirmwareVerified !== undefined) {
        if (hardwareCreateInFlightRef.current) {
          return;
        }
        hardwareCreateInFlightRef.current = true;
        // The wallet-creation run is one conversation with the device
        // across several hardware calls (wallet, passphrase, accounts) with
        // app work between them. Legacy showed a checking dialog per call,
        // which is what flickered through the onboarding animation; one
        // hold spans it.
        await ensureBurst({
          connectId: deviceData.device?.connectId ?? undefined,
          deviceType: deviceData.device?.deviceType ?? undefined,
          deviceName: deviceData.device?.name ?? undefined,
          deviceColor: deviceUtils.getDeviceColorFromSearchDevice(
            deviceData.device,
          ),
        });
        const { wallets: walletsBeforeCreate } =
          await backgroundApiProxy.serviceAccount.getWallets({
            nestedHiddenWallets: false,
          });
        if (deviceData.vendor && !isCurrentAttempt()) return;
        const existingWalletIds = new Set(
          walletsBeforeCreate.map((walletItem) => walletItem.id),
        );
        if (deviceData.vendor) {
          // Third-party vendor device (e.g., Ledger): call
          // createHWWalletWithoutHidden directly to avoid the
          // onSelectAddWalletType path which would push another
          // FinalizeWalletSetup page on top of this one.
          //
          // Analytics: this branch is the real Ledger creation site —
          // the useDeviceConnect tracking calls never reach Ledger because
          // verifyHardware/onSelectAddWalletType are bypassed. Mirror the
          // OneKey-side `addWalletStarted` + success/failure tracking here.
          let thirdPartyDevice = deviceData.device as SearchDevice;
          if (deviceData.vendor === EHardwareVendor.ledger) {
            const ledgerSearchTarget = deviceData.searchTarget;
            if (!ledgerSearchTarget) {
              throw new OneKeyLocalError({
                message: 'Ledger device search target is required',
              });
            }
            goNextStep(EFinalizeWalletSetupSteps.ConnectingDevice);
            const connected =
              await backgroundApiProxy.serviceThirdPartyHardware.connectDevice({
                vendor: deviceData.vendor,
                searchTargetId: ledgerSearchTarget.searchTargetId,
              });
            if (!connected.success) {
              throw convertThirdPartyDeviceError(
                connected.payload as { error: string; code: number },
                { vendor: 'Ledger' },
              );
            }
            const connectedDevice = connected.payload;
            ownThirdPartyOperation = {
              vendor: deviceData.vendor,
              operationId: connectedDevice.operationId,
            };
            if (!isCurrentAttempt()) return;
            activeThirdPartyOperationRef.current = {
              ...ownThirdPartyOperation,
              attempt,
            };
            const rawThirdPartyDevice = (
              thirdPartyDevice as SearchDevice & {
                raw?: Record<string, unknown>;
              }
            ).raw;
            thirdPartyDevice = {
              ...thirdPartyDevice,
              // USB search target ids are session handles; only Ledger BLE ids persist.
              connectId:
                ledgerSearchTarget.connectionType === 'ble'
                  ? connectedDevice.connectId
                  : thirdPartyDevice.connectId,
              name:
                thirdPartyDevice.name ||
                connectedDevice.label ||
                connectedDevice.modelName ||
                connectedDevice.model ||
                'Ledger',
              vendorModel:
                connectedDevice.model ??
                (thirdPartyDevice as SearchDevice & { vendorModel?: string })
                  .vendorModel,
              vendorModelName:
                connectedDevice.modelName ??
                (
                  thirdPartyDevice as SearchDevice & {
                    vendorModelName?: string;
                  }
                ).vendorModelName,
              raw: {
                ...rawThirdPartyDevice,
                connectionType:
                  connectedDevice.connectionType ??
                  ledgerSearchTarget.connectionType,
                capabilities: connectedDevice.capabilities,
                vendorRaw: connectedDevice.raw,
              },
            } as SearchDevice;
            const ensureResult = await ensureLedgerCoreAppsReady({
              connectId: connectedDevice.operationId,
            });
            if (!isCurrentAttempt()) return;
            if (!ensureResult.ok) {
              throw (
                ensureResult.error ??
                new OneKeyLocalError({
                  message: intl.formatMessage({
                    id: ETranslations.hardware_third_party_no_app_installed_on_device,
                  }),
                })
              );
            }
          }

          // Resolve the per-session transport from the tabValue passed by the
          // Ledger entry points. Mirrors the OneKey pattern in useDeviceConnect
          // (`forceTransportType || hardwareTransportType`) so the analytics
          // event reflects the channel actually used for this connection, not
          // the stale persisted setting.
          //
          // The resolver calls background services (devSetting / setting) over
          // IPC and can fail. Per-session attribution is an analytics nice-to-
          // have; it must not block Ledger wallet creation or suppress the
          // walletAdded failure event. Fall back to the persisted setting on
          // any error so the create + tracking pipeline runs unconditionally.
          let forceTransportType: EHardwareTransportType | undefined;
          if (ledgerTabValue) {
            try {
              forceTransportType = await getForceTransportType(ledgerTabValue);
            } catch (transportResolveError) {
              defaultLogger.hardware.sdkLog.log(
                `[3rdPartyHW] getForceTransportType failed; falling back to persisted hardwareTransportType: ${
                  (transportResolveError as Error)?.message ??
                  String(transportResolveError)
                }`,
              );
            }
          }
          const resolvedTransportType =
            forceTransportType || hardwareTransportType;
          const thirdPartyConnectionType =
            deviceData.searchTarget?.connectionType ??
            (
              thirdPartyDevice as SearchDevice & {
                raw?: { connectionType?: string };
              }
            ).raw?.connectionType;
          const analyticsTransportType =
            deviceData.vendor === EHardwareVendor.keystone &&
            thirdPartyConnectionType === 'qr'
              ? ('QRCode' as const)
              : resolvedTransportType;
          defaultLogger.account.wallet.addWalletStarted({
            addMethod: 'ConnectHWWallet',
            details: {
              hardwareWalletType: 'Standard',
              communication: getHardwareCommunicationTypeString(
                analyticsTransportType,
              ),
              vendor: deviceData.vendor,
            },
            isSoftwareWalletOnlyUser,
          });
          try {
            let featuresForCreate = {
              device_id: thirdPartyDevice?.deviceId || '',
              vendor: deviceData.vendor,
            } as unknown as IOneKeyDeviceFeatures;
            let thirdPartyWalletCreated = false;
            if (
              deviceData.vendor === EHardwareVendor.keystone &&
              thirdPartyConnectionType === 'qr'
            ) {
              // QR: one scan yields identity and accounts, handled in background.
              goNextStep(EFinalizeWalletSetupSteps.ConnectingDevice);
              setupAttemptsRef.current.startFirstContact(attempt);
              try {
                await actions.current.createKeystoneWalletWithDefaultAccounts(
                  {},
                );
              } finally {
                setupAttemptsRef.current.finishFirstContact(attempt);
              }
              if (!isCurrentAttempt()) return;
              thirdPartyWalletCreated = true;
            } else if (deviceData.vendor === EHardwareVendor.keystone) {
              const keystoneSearchTarget = deviceData.searchTarget;
              if (!keystoneSearchTarget) {
                throw new OneKeyLocalError({
                  message: 'Keystone device search target is required',
                });
              }
              // Onboarding explicitly selected USB for this attempt. Keep connection failures
              // on that channel and derive accounts in the same wallet creation operation.
              goNextStep(EFinalizeWalletSetupSteps.ConnectingDevice);
              setupAttemptsRef.current.startFirstContact(attempt);
              const connected =
                await backgroundApiProxy.serviceThirdPartyHardware.connectDevice(
                  {
                    vendor: deviceData.vendor,
                    searchTargetId: keystoneSearchTarget.searchTargetId,
                  },
                );
              setupAttemptsRef.current.finishFirstContact(attempt);
              if (!connected.success) {
                throw convertThirdPartyDeviceError(
                  connected.payload as { error: string; code: number },
                  { vendor: 'Keystone' },
                );
              }
              const connectedDevice: IThirdPartyConnectedDevicePayload =
                connected.payload;
              ownThirdPartyOperation = {
                vendor: deviceData.vendor,
                operationId: connectedDevice.operationId,
              };
              if (!isCurrentAttempt()) return;
              activeThirdPartyOperationRef.current = {
                ...ownThirdPartyOperation,
                attempt,
              };
              const rawThirdPartyDevice = (
                thirdPartyDevice as SearchDevice & {
                  raw?: Record<string, unknown>;
                }
              ).raw;
              const connectedDeviceName =
                thirdPartyConnectionType === 'qr'
                  ? connectedDevice.modelName ||
                    connectedDevice.model ||
                    thirdPartyDevice.name ||
                    'Keystone'
                  : thirdPartyDevice.name ||
                    connectedDevice.modelName ||
                    connectedDevice.model ||
                    'Keystone';
              thirdPartyDevice = {
                ...thirdPartyDevice,
                // Identity is deviceId (the mfp); only the USB serial is a
                // transport locator worth keeping.
                connectId: null,
                deviceId: connectedDevice.deviceId,
                usbConnectId: keystoneSearchTarget.serialNumber,
                name: connectedDeviceName,
                vendorModel: connectedDevice.model,
                vendorModelName: connectedDevice.modelName,
                raw: {
                  ...rawThirdPartyDevice,
                  connectionType:
                    connectedDevice.connectionType ?? thirdPartyConnectionType,
                  firmwareVersion: connectedDevice.firmwareVersion,
                  capabilities: connectedDevice.capabilities,
                  vendorRaw: connectedDevice.raw,
                },
              } as SearchDevice;
              featuresForCreate = {
                device_id: connectedDevice.deviceId,
                vendor: deviceData.vendor,
              } as unknown as IOneKeyDeviceFeatures;
              // USB: same one-call flow over the interaction just opened.
              await actions.current.createKeystoneWalletWithDefaultAccounts({
                usb: {
                  operationId: connectedDevice.operationId,
                  device: thirdPartyDevice,
                },
              });
              if (!isCurrentAttempt()) return;
              thirdPartyWalletCreated = true;
            }
            if (deviceData.vendor === EHardwareVendor.trezor) {
              const trezorSearchTarget = deviceData.searchTarget;
              if (!trezorSearchTarget) {
                throw new OneKeyLocalError({
                  message: 'Trezor device search target is required',
                });
              }
              const connectedResult =
                await backgroundApiProxy.serviceThirdPartyHardware.connectDevice(
                  {
                    vendor: deviceData.vendor,
                    searchTargetId: trezorSearchTarget.searchTargetId,
                  },
                );
              if (!connectedResult.success) {
                throw getTrezorConnectFailureError(
                  connectedResult.payload,
                  deviceData.vendor,
                  intl,
                );
              }
              const connected = connectedResult.payload;
              ownThirdPartyOperation = {
                vendor: deviceData.vendor,
                operationId: connected.operationId,
              };
              if (!isCurrentAttempt()) return;
              activeThirdPartyOperationRef.current = {
                ...ownThirdPartyOperation,
                attempt,
              };
              const connectedFeatures = connected.features;
              const legacyConnectedFeatures = connectedFeatures as
                | {
                    device_id?: string;
                  }
                | undefined;
              const connectedDeviceId =
                connected.deviceId ||
                (typeof legacyConnectedFeatures?.device_id === 'string'
                  ? legacyConnectedFeatures.device_id
                  : '');
              // No firmware or no seed yet: no device_id exists, so check this
              // before the device_id guard to show the real reason.
              if (
                connectedFeatures?.firmware_present === false ||
                connectedFeatures?.initialized === false
              ) {
                await trackHardwareWalletConnection({
                  status: 'failure',
                  deviceType: thirdPartyDevice.deviceType,
                  hardwareTransportType: resolvedTransportType,
                  isSoftwareWalletOnlyUser,
                  vendor: deviceData.vendor,
                });
                // Terminal outcome, not abandonment: release the in-flight
                // guard before the pop unmounts this instance. A superseded attempt must not release the guard the live one holds.
                if (isCurrentAttempt()) {
                  hardwareCreateInFlightRef.current = false;
                }
                if (!isCurrentAttempt()) return;
                navigation.pop();
                Dialog.show({
                  title: intl.formatMessage({
                    id: ETranslations.trezor_device_not_initialized__title,
                  }),
                  description: intl.formatMessage({
                    id: ETranslations.trezor_device_not_initialized__desc,
                  }),
                  showCancelButton: false,
                  onConfirmText: intl.formatMessage({
                    id: ETranslations.global_i_got_it,
                  }),
                });
                return;
              }
              if (!connectedDeviceId) {
                throw new OneKeyLocalError({
                  message: intl.formatMessage({
                    id: ETranslations.trezor_device_id_required_before_wallet_creation__msg,
                  }),
                });
              }
              featuresForCreate = {
                ...connectedFeatures,
                device_id: connectedDeviceId,
              } as unknown as IOneKeyDeviceFeatures;
              const rawThirdPartyDevice = (
                thirdPartyDevice as SearchDevice & {
                  raw?: Record<string, unknown>;
                }
              ).raw;
              thirdPartyDevice = {
                ...thirdPartyDevice,
                connectId: connected.connectId,
                deviceId: connectedDeviceId,
                name:
                  thirdPartyDevice.name ||
                  connected.label ||
                  connected.modelName ||
                  connected.model ||
                  'Trezor',
                raw: {
                  ...rawThirdPartyDevice,
                  connectionType:
                    connected.connectionType ??
                    trezorSearchTarget.connectionType,
                  capabilities: connected.capabilities,
                  vendorRaw: connected.raw,
                },
                vendorModel: connected.model,
                vendorModelName: connected.modelName,
              } as SearchDevice;
            }
            if (!thirdPartyWalletCreated) {
              const { accountCreationResult } =
                await actions.current.createHWWalletWithoutHidden(
                  {
                    device: thirdPartyDevice,
                    hideCheckingDeviceLoading: true,
                    features: featuresForCreate,
                    isFirmwareVerified: true,
                    defaultIsTemp: true,
                    vendor: deviceData.vendor,
                    hardwareOperationContext: {
                      operationId: ownThirdPartyOperation?.operationId,
                    },
                  },
                  { mode: 'onboarding' },
                );
              if (!isCurrentAttempt()) return;
              accountCreationResultRef.current = accountCreationResult;
            }
            await trackHardwareWalletConnection({
              status: 'success',
              deviceType: thirdPartyDevice.deviceType,
              hardwareTransportType: analyticsTransportType,
              isSoftwareWalletOnlyUser,
              vendor: deviceData.vendor,
            });
            if (!isCurrentAttempt()) return;
            // After a reset the same device re-onboards with a new device_id;
            // mark the stale wallet deprecated so only the current one lights
            // up. Trezor-specific dedup, matched on the device's transport
            // connect ids (same key set as the connection-status light).
            if (deviceData.vendor === EHardwareVendor.trezor) {
              await actions.current.updateTrezorWalletsDeprecatedStatus({
                connectId: thirdPartyDevice.connectId ?? '',
                deviceId: thirdPartyDevice.deviceId ?? '',
              });
            }
          } catch (createError) {
            await trackHardwareWalletConnection({
              status: 'failure',
              deviceType: thirdPartyDevice.deviceType,
              hardwareTransportType: analyticsTransportType,
              isSoftwareWalletOnlyUser,
              vendor: deviceData.vendor,
            });
            throw createError;
          }
        } else {
          goNextStep(EFinalizeWalletSetupSteps.ConnectingDevice);
          await connectDevice(deviceData.device as SearchDevice);
          await createHWWallet({
            connectProtocol,
            device: deviceData.device as SearchDevice,
            isFirmwareVerified,
            skipFinalizeNavigation: true,
          });
        }
        // The device conversation is over: release the hold and let the
        // stage leave before the page turns to its ready state, so the
        // processing capsule never overlaps the Enter-wallet button
        // (OK-62092). The finally's endBurst is a no-op after this.
        if (deviceData.vendor && !isCurrentAttempt()) return;
        await endBurst();
        await waitForDeviceStageExit();
        const { wallets: walletsAfterCreate } =
          await backgroundApiProxy.serviceAccount.getWallets({
            nestedHiddenWallets: false,
          });
        const createdWallet =
          walletsAfterCreate.find(
            (walletItem) =>
              !existingWalletIds.has(walletItem.id) &&
              !accountUtils.isHwHiddenWallet({ wallet: walletItem }),
          ) ??
          walletsAfterCreate.find(
            (walletItem) => !existingWalletIds.has(walletItem.id),
          );
        if (createdWallet && isCurrentAttempt()) {
          createdWalletRef.current = createdWallet;
        }
      }
      if (isCurrentAttempt()) {
        hardwareCreateInFlightRef.current = false;
        setIsWalletCreationReadyForReferralCheck(true);
      }
    } catch (error) {
      if (isCurrentAttempt()) {
        hardwareCreateInFlightRef.current = false;
        // A throw means connectDevice has settled; nothing is left to cancel.
        setupAttemptsRef.current.finishFirstContact(attempt);
      }
      const hardwareError = error as IOneKeyError<IOneKeyErrorI18nInfo> & {
        messageId?: ETranslations;
        payload?: {
          recovery?: IHardwareErrorRecoveryHint;
          params?: { operationMayHaveCompleted?: boolean };
        };
      };
      const errorKey = hardwareError?.key;
      // A stale run must not paint its error over the run now in progress.
      if (!isCurrentAttempt()) {
        return;
      }
      if (
        platformEnv.isDesktopWin &&
        deviceData?.searchTarget?.connectionType === 'ble' &&
        !ownThirdPartyOperation &&
        hardwareError?.code === THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE
      ) {
        pairingCancellation = { error };
        return;
      }
      console.error('createWallet error:', error);
      setSetupError({
        code: hardwareError?.code,
        recovery: hardwareError?.payload?.recovery,
        operationMayHaveCompleted:
          hardwareError?.payload?.params?.operationMayHaveCompleted,
        messageId: fixErrorString(
          hardwareError
            ? (errorKey && isKnownTranslationKey(errorKey)
                ? errorKey
                : undefined) ||
                hardwareError.messageId ||
                hardwareError.message ||
                ETranslations.global_unknown_error
            : ETranslations.global_unknown_error,
        ) as ETranslations,
        info: hardwareError?.info,
      });
    } finally {
      const { operationToRelease, shouldClearActiveOperation } =
        resolveOperationReleaseForAttempt({
          attempt,
          activeOperation: activeThirdPartyOperationRef.current,
          ownOperation: ownThirdPartyOperation,
        });
      if (shouldClearActiveOperation) {
        activeThirdPartyOperationRef.current = undefined;
      }
      if (operationToRelease) {
        await backgroundApiProxy.serviceThirdPartyHardware
          .releaseOperation(operationToRelease)
          .catch((endError: unknown) => {
            defaultLogger.hardware.sdkLog.log(
              '[3rdPartyHW] releaseOperation failed',
              endError instanceof Error ? endError.message : String(endError),
            );
          });
      }
      // A replacement attempt reuses the flow's hold; only its owner may end it.
      if (!deviceData?.vendor || isCurrentAttempt()) {
        await endBurst(pairingCancellation);
        if (pairingCancellation) {
          await waitForDeviceStageExit();
          if (isCurrentAttempt()) navigation.pop();
        }
      }
    }
  }, [
    ensureBurst,
    endBurst,
    mnemonic,
    deviceData,
    isFirmwareVerified,
    mnemonicType,
    actions,
    isWalletBackedUp,
    isKeylessWallet,
    keylessDetailsInfo,
    shouldAutoResetKeylessPinAfterRestore,
    connectDevice,
    createHWWallet,
    connectProtocol,
    setPendingKeylessAutoConnectWalletId,
    goNextStep,
    hardwareTransportType,
    isSoftwareWalletOnlyUser,
    ledgerTabValue,
    intl,
    navigation,
  ]);

  useEffect(() => {
    const setupAttempts = setupAttemptsRef.current;
    void createWallet();
    return () => {
      // Keystone cold-start jobs serialize, so an abandoned connectDevice
      // blocks the next attempt forever; scoped to Keystone's connectDevice window only, since a vendor-wide cancel would tear down unrelated Ledger/Trezor jobs (e.g. app install).
      const shouldCancelFirstContact = deviceData?.vendor
        ? setupAttempts.invalidate()
        : false;
      if (
        deviceData?.vendor === EHardwareVendor.keystone &&
        shouldCancelFirstContact
      ) {
        void backgroundApiProxy.serviceThirdPartyHardware.thirdPartyHardwareCancel(
          { vendor: EHardwareVendor.keystone },
        );
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const fn = (
      event: IAppEventBusPayload[EAppEventBusNames.FinalizeWalletSetupStep],
    ) => {
      if (
        event.step === EFinalizeWalletSetupSteps.GeneratingAccounts &&
        event.walletId &&
        event.dbDeviceId
      ) {
        setCreatingGiftWalletId(event.walletId);
      }
      goNextStep(event.step);
    };

    appEventBus.on(EAppEventBusNames.FinalizeWalletSetupStep, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.FinalizeWalletSetupStep, fn);
    };
  }, [goNextStep]);

  useConnectDeviceError(
    useCallback((errorMessageId) => {
      setSetupError({
        messageId: errorMessageId,
      });
    }, []),
  );

  const retryAction = deviceData?.vendor
    ? getThirdPartyHardwareRetryAction({
        errorCode: setupError?.code,
        recovery: setupError?.recovery,
        searchTarget: deviceData.searchTarget,
        operationMayHaveCompleted: setupError?.operationMayHaveCompleted,
      })
    : EThirdPartyHardwareRetryAction.retrySelectedSearchTarget;

  const retrySetup = useCallback(() => {
    if (retryAction === EThirdPartyHardwareRetryAction.doNotRetry) {
      return;
    }
    if (retryAction === EThirdPartyHardwareRetryAction.restartDeviceSearch) {
      setSetupError(undefined);
      navigation.pop();
      return;
    }
    setSetupError(undefined);
    setCurrentStep(initialStep);
    stepQueue.current = [];
    // Retry is explicit user intent to re-enter: clear the in-flight guard.
    // An event-bus error (useConnectDeviceError) can render this button while
    // createWallet is still pending; without this, retry silently no-ops.
    hardwareCreateInFlightRef.current = false;
    createdWalletRef.current = undefined;
    readyReferralCheckHandledRef.current = false;
    referralCheckPromiseRef.current = Promise.resolve(undefined);
    setIsWalletCreationReadyForReferralCheck(false);
    setIsWalletCreationRecordHandled(false);
    setCreatingGiftWalletId(undefined);
    prefetchedGiftSerialNoRef.current = undefined;
    // Reset the dedup guard so a retry triggered after a late, post-success
    // error (e.g. a hardware-connect event firing after a non-hardware
    // wallet was already created) can re-enter the create-wallet branch
    // instead of being short-circuited.
    created.current = false;
    void createWallet();
  }, [createWallet, initialStep, navigation, retryAction]);

  const bleRecoveryGuide = getThirdPartyBleRecoveryGuide({
    searchTarget: deviceData?.searchTarget,
    errorCode: setupError?.code,
    retryAction,
  });
  const bleRepairSteps = bleRecoveryGuide?.repairSteps;
  const showBleRecoveryGuide = (steps: ETranslations[]) => {
    Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.device_stage_reconnect__action,
      }),
      description: steps
        .map((id, index) => `${index + 1}. ${intl.formatMessage({ id })}`)
        .join('\n\n'),
      onConfirmText: intl.formatMessage({
        id: ETranslations.device_stage_reconnect__action,
      }),
      onConfirm: retrySetup,
    });
  };

  const { gtMd } = useMedia();
  const theme = useTheme();
  const [eligibilityBySerialNo] = usePrimeGiftEligibilityPersistAtom();

  const isReady = currentStep === EFinalizeWalletSetupSteps.Ready;
  const stepText = intl.formatMessage({ id: STEP_MESSAGE_IDS[currentStep] });

  useEffect(() => {
    // Hardware wallet creation may emit Ready before the post-create wallet
    // lookup has stored createdWalletRef.
    if (
      !isReady ||
      setupError ||
      !isWalletCreationReadyForReferralCheck ||
      readyReferralCheckHandledRef.current
    ) {
      return;
    }
    readyReferralCheckHandledRef.current = true;
    // Unblock the Enter wallet button immediately. The record persistence
    // below is best-effort (the startup migration retries with the cached
    // timestamp) and the server-side call can hang for ~10s if referral
    // endpoints are unhealthy — gating the CTA on it would strand the user.
    setIsWalletCreationRecordHandled(true);

    const createdWallet = createdWalletRef.current;
    if (!createdWallet) return;

    // Single round-trip shared by the record-write below and the bind-status
    // prefetch — both want the same { address, networkId } for this wallet.
    const walletInfoPromise =
      backgroundApiProxy.serviceReferralCode.getReferralCodeWalletInfo({
        walletId: createdWallet.id,
      });

    // Best-effort record write. Startup migration retries from the cached
    // creation timestamp if this fails (network down, backend hiccup, etc.).
    void (async () => {
      try {
        const walletCreatedAt = buildWalletCreatedAtISOString();
        await backgroundApiProxy.serviceReferralCode.cacheWalletCreationRecordTimestamp(
          {
            walletId: createdWallet.id,
            walletCreatedAt,
          },
        );
        const info = await walletInfoPromise;
        if (info) {
          await backgroundApiProxy.serviceReferralCode.recordWalletCreation([
            {
              address: info.address,
              networkId: info.networkId,
              walletCreatedAt,
            },
          ]);
        }
      } catch {
        // Best-effort; startup migration will retry.
      }
    })();

    // Prefetch bind status so the user's Enter wallet click feels instant.
    // By the time they finish the success animation, this is usually done.
    referralCheckPromiseRef.current = (async () => {
      try {
        const info = await walletInfoPromise;
        if (!info) return undefined;
        return await backgroundApiProxy.serviceReferralCode.checkWalletBindStatus(
          {
            address: info.address,
            networkId: info.networkId,
          },
        );
      } catch {
        return undefined;
      }
    })();
  }, [isReady, isWalletCreationReadyForReferralCheck, setupError]);

  // Breathe up to 0.8 during active steps; on Ready fade to a faint hold
  // (0.15) so the orb visibly "settles" before the user taps Enter wallet.
  const orbIntensity = useSharedValue(0);
  useEffect(() => {
    if (isReady) {
      orbIntensity.value = withTiming(0.15, { duration: 600 });
      return;
    }
    orbIntensity.value = withRepeat(
      withTiming(0.8, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [isReady, orbIntensity]);

  // Release the shader canvas ~1s after Ready so the GPU isn't running a
  // per-frame noise pass while the user lingers on the success badge.
  const [isOrbMounted, setIsOrbMounted] = useState(true);
  useEffect(() => {
    if (!isReady) {
      setIsOrbMounted(true);
      return undefined;
    }
    const timeout = setTimeout(() => setIsOrbMounted(false), 1000);
    return () => clearTimeout(timeout);
  }, [isReady]);

  const orbSize = 160;
  const isReadyActionVisible = isReady && isWalletCreationRecordHandled;

  useEffect(() => {
    if (!isReadyActionVisible) return undefined;
    return registerOnboardingCompletion(route.key, {
      getCreatedWallet: () => createdWalletRef.current,
      getReferralCheck: () => referralCheckPromiseRef.current,
      getInviteDialog: () => showInviteCodeDialogRef.current,
      isClosed: () => closePageCalled.current,
      closePage,
      openKeylessAutoConnectDappModal: async () => {
        if (
          accountCreationResultRef.current?.status === 'requires-hidden-wallet'
        ) {
          accountCreationResultRef.current = undefined;
          Toast.error({
            title:
              ETranslations.hardware_third_party_passphrase_always_on_device,
          });
        }
        await openKeylessAutoConnectDappModal();
      },
    });
  }, [
    isReadyActionVisible,
    route.key,
    closePage,
    openKeylessAutoConnectDappModal,
  ]);

  const giftWalletId =
    isReadyActionVisible && activeWallet?.associatedDevice
      ? activeWallet.id
      : creatingGiftWalletId;
  const [giftWalletDevice, setGiftWalletDevice] = useState<{
    walletId: string;
    device: IDBDevice;
  }>();
  useEffect(() => {
    if (!giftWalletId || accountUtils.isQrWallet({ walletId: giftWalletId })) {
      return undefined;
    }
    let cancelled = false;
    // The wallet and device are saved before account generation begins.
    // Resolve the serial from DB while the remaining setup runs independently.
    void backgroundApiProxy.serviceAccount
      .getWalletDevice({ walletId: giftWalletId })
      .then((device) => {
        if (cancelled) return;
        setGiftWalletDevice({ walletId: giftWalletId, device });
        const serialNo = deviceUtils.getDeviceSerialNoFromDbDevice(device);
        if (serialNo && prefetchedGiftSerialNoRef.current !== serialNo) {
          prefetchedGiftSerialNoRef.current = serialNo;
          void backgroundApiProxy.servicePrime
            .apiGetPrimeGiftEligibility({ serialNo })
            .catch(() => undefined);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [giftWalletId]);
  const primeGiftDevice =
    giftWalletDevice && giftWalletDevice.walletId === giftWalletId
      ? giftWalletDevice.device
      : undefined;
  const primeGiftSerialNo = primeGiftDevice
    ? deviceUtils.getDeviceSerialNoFromDbDevice(primeGiftDevice)
    : undefined;
  const primeGiftEligibility = primeGiftSerialNo
    ? eligibilityBySerialNo[primeGiftSerialNo]
    : undefined;
  const isPrimeGiftOfferVisible = Boolean(
    isReadyActionVisible &&
    primeGiftDevice &&
    primeGiftEligibility?.eligible &&
    primeGiftEligibility.hasUnclaimedGift,
  );

  const [isExtensionTopRightVisible, setIsExtensionTopRightVisible] =
    useState(false);
  useEffect(() => {
    if (!platformEnv.isExtension || !isReadyActionVisible || setupError) {
      setIsExtensionTopRightVisible(false);
      return undefined;
    }

    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    void (async () => {
      try {
        // chrome.action.getUserSettings (Chrome 91+) reports whether the
        // extension is already pinned to the toolbar. If pinned, the hint
        // is redundant. Older Chrome / non-Chrome → fall through and show
        // the hint as before.
        const settings = await chrome.action?.getUserSettings?.();
        if (cancelled) {
          return;
        }
        if (settings?.isOnToolbar) {
          return;
        }
      } catch {
        // Permission / version edge cases — show the hint anyway.
      }
      if (cancelled) {
        return;
      }
      timeout = setTimeout(() => {
        if (!cancelled) {
          setIsExtensionTopRightVisible(true);
        }
      }, 1000);
    })();

    return () => {
      cancelled = true;
      if (timeout) {
        clearTimeout(timeout);
      }
    };
  }, [isReadyActionVisible, setupError]);

  const enterWalletTransitionProps = {
    collapsable: platformEnv.isNativeAndroid ? false : undefined,
    opacity: isReadyActionVisible ? 1 : 0,
    pointerEvents: isReadyActionVisible ? ('auto' as const) : ('none' as const),
    ...(!platformEnv.isNative && {
      transition: 'quick' as const,
      animateOnly: ANIMATE_ONLY_OPACITY_TRANSFORM,
    }),
  };

  const desktopEnterWalletButtonProps = isPrimeGiftOfferVisible
    ? { w: 400 }
    : { minWidth: 240 };
  const enterWalletButton = (
    <Button
      testID={OnboardingTestIDs.finalizeSetupEnterWalletBtn}
      variant="primary"
      size="large"
      onPress={handleLetsGo}
      iconAfter="ArrowRightOutline"
      transition="quick"
      animateOnly={['opacity']}
      enterStyle={{ opacity: 0 }}
      {...(gtMd ? desktopEnterWalletButtonProps : { w: '100%' as const })}
    >
      {intl.formatMessage({ id: ETranslations.enter_wallet })}
    </Button>
  );
  // Grows in with Enter wallet, spacing included, as the gift offer does, so
  // it never shifts the centered layout while the wallet is being created.
  const termsNotice =
    termsVersion && isReadyActionVisible ? (
      <YStack w="100%" $gtMd={{ w: 400 }}>
        <HeightTransition
          duration={300}
          roundHeightToNearestPixel={platformEnv.isNativeIOS}
          style={fullWidthStyle}
        >
          <YStack pb="$4" w="100%">
            <TermsAndPrivacy
              messageId={ETranslations.onboarding_terms_consent__desc}
              contentContainerProps={{
                $md: { px: '$5' },
                $gtMd: { alignSelf: 'center' },
              }}
            />
          </YStack>
        </HeightTransition>
      </YStack>
    ) : null;

  return (
    <OnboardingPage
      testID={OnboardingTestIDs.finalizeSetupPage}
      headerBack={false}
      showLanguageSelector={false}
      enterAnimation={false}
    >
      <OnboardingInviteCodeDialogBridge bridgeRef={showInviteCodeDialogRef} />
      <YStack flex={1}>
        {platformEnv.isExtension && isExtensionTopRightVisible ? (
          <YStack
            gap="$4"
            zIndex={10}
            top="$4"
            right="$4"
            style={{ position: 'fixed' }}
            borderRadius="$4"
            p="$4"
            bg="$bg"
            width="$72"
            $platform-web={{
              boxShadow: POPUP_LAYERED_SHADOW,
            }}
            enterStyle={{
              y: '$-2',
              opacity: 0,
            }}
            transition="quick"
            animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
          >
            <SizableText>
              {intl.formatMessage({
                id: ETranslations.onboarding_ext_popup_text,
              })}
            </SizableText>
            <XStack gap="$2" position="relative">
              <XStack
                flex={1}
                py="$2"
                px="$4"
                borderRadius="$full"
                bg="$bgStrong"
                justifyContent="space-between"
                alignItems="center"
              >
                {range(6).map((index) => (
                  <YStack
                    key={index}
                    w="$4"
                    h="$4"
                    borderWidth={1.5}
                    borderColor="$iconDisabled"
                    borderStyle="dashed"
                    borderRadius="$full"
                  />
                ))}
              </XStack>
              <YStack p="$2" borderRadius="$full" bg="$bgStrong">
                <Icon name="PuzzleOutline" color="$iconActive" size="$5" />
              </YStack>
              <LinearGradient
                colors={[theme.bg.val, `${theme.bg.val}00`]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  right: 0,
                }}
                pointerEvents="none"
              />
            </XStack>
            <XStack
              px="$4"
              py="$3"
              bg="$neutral2"
              borderRadius="$3"
              $platform-web={{
                boxShadow: POPUP_LAYERED_SHADOW,
              }}
              gap="$2"
              alignItems="center"
            >
              <Icon name="OnekeyBrand" />
              <SizableText flex={1} size="$bodyLgMedium">
                OneKey
              </SizableText>
              <Icon name="ThumbtackSolid" size="$5" color="$iconInfo" />
            </XStack>
          </YStack>
        ) : null}
        {setupError ? (
          <YStack flex={1} justifyContent="center" alignItems="center">
            <YStack maxWidth={400} width="100%" minHeight={400} gap="$7">
              {/* The size variant's 24pt line box clipped the 48pt emoji to
                  a band on iOS (OK-62173); the line height must grow with
                  the glyph. */}
              <SizableText fontSize={48} lineHeight={60}>
                💆‍♀️
              </SizableText>
              <SizableText size="$heading4xl" fontWeight={600}>
                {intl.formatMessage({
                  id: ETranslations.failed_to_create_wallet,
                })}
              </SizableText>
              <Notice
                type="critical"
                announce
                title={intl.formatMessage(
                  {
                    id: setupError.messageId,
                    defaultMessage: setupError.messageId,
                  },
                  setupError.info,
                )}
              />
              <XStack gap="$4" alignItems="center">
                {retryAction !== EThirdPartyHardwareRetryAction.doNotRetry ? (
                  <Button
                    testID={OnboardingTestIDs.finalizeSetupRetryBtn}
                    flex={1}
                    variant="primary"
                    size="large"
                    onPress={() => {
                      if (bleRecoveryGuide) {
                        showBleRecoveryGuide(bleRecoveryGuide.steps);
                      } else {
                        retrySetup();
                      }
                    }}
                  >
                    {intl.formatMessage({
                      id: bleRecoveryGuide
                        ? ETranslations.device_stage_reconnect__action
                        : ETranslations.global_retry,
                    })}
                  </Button>
                ) : null}
                <Button
                  testID={OnboardingTestIDs.finalizeSetupExitBtn}
                  variant="tertiary"
                  onPress={closePage}
                  minWidth="$20"
                >
                  {intl.formatMessage({ id: ETranslations.global_exit })}
                </Button>
              </XStack>
              {bleRepairSteps ? (
                <Button
                  testID="onboarding-finalize-ble-troubleshooting"
                  variant="tertiary"
                  onPress={() => showBleRecoveryGuide(bleRepairSteps)}
                >
                  {intl.formatMessage({
                    id: ETranslations.troubleshooting_bluetooth,
                  })}
                </Button>
              ) : null}
            </YStack>
          </YStack>
        ) : (
          <>
            <YStack
              flex={1}
              justifyContent="center"
              alignItems="center"
              gap="$8"
            >
              <YStack w={orbSize} h={orbSize} position="relative">
                <YStack
                  position="absolute"
                  inset={0}
                  transition="medium"
                  animateOnly={ANIMATE_ONLY_OPACITY}
                  opacity={isReady ? 0 : 1}
                >
                  {isOrbMounted ? (
                    <OrbShader
                      intensity={orbIntensity}
                      paused={isReady}
                      autoRotate
                      size={orbSize}
                    />
                  ) : null}
                </YStack>
                <YStack
                  position="absolute"
                  left="20%"
                  top="20%"
                  bottom="20%"
                  right="20%"
                  borderRadius={orbSize / 2}
                  bg="$brand10"
                  alignItems="center"
                  justifyContent="center"
                  transition="medium"
                  animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
                  opacity={isReady ? 1 : 0}
                  scale={isReady ? 1 : 0.7}
                >
                  <Icon name="CheckmarkSolid" size="$8" color="$bgApp" />
                </YStack>
              </YStack>
              {/* Title and offer share one gap slot. Offer spacing is inside
                  its height transition, so a hidden offer leaves the
                  title-to-button gap unchanged. Stay mounted after the DB
                  device is ready so focus/redemption refresh stays subscribed. */}
              <YStack w="100%" alignItems="center">
                <StepTextSwap text={stepText} />
                {isReadyActionVisible && primeGiftDevice ? (
                  <PrimeGiftOffer
                    device={primeGiftDevice}
                    source="onboarding"
                    onboardingRouteKey={route.key}
                    skipInitialRefresh
                  />
                ) : null}
              </YStack>
              {gtMd ? (
                <YStack
                  minHeight={48}
                  alignItems="center"
                  {...enterWalletTransitionProps}
                >
                  {termsNotice}
                  {enterWalletButton}
                </YStack>
              ) : null}
            </YStack>
            {!gtMd ? (
              <YStack pb="$5" {...enterWalletTransitionProps}>
                {termsNotice}
                {enterWalletButton}
              </YStack>
            ) : null}
          </>
        )}
      </YStack>
    </OnboardingPage>
  );
}

export function FinalizeWalletSetup({
  route,
  navigation,
}: IPageScreenProps<
  IOnboardingParamListV2,
  EOnboardingPagesV2.FinalizeWalletSetup
>) {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home,
      }}
    >
      <FinalizeWalletSetupPage route={route} navigation={navigation} />
    </AccountSelectorProviderMirror>
  );
}

export default FinalizeWalletSetup;
