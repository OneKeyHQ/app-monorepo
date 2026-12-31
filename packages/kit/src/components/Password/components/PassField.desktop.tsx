// The desktop's own passcode field, where a password is asked for. What it does is what the shared one does (PasswordVerify.tsx:
// Touch ID, wrong passcodes, the wait after too many), and a change there belongs here too; what it looks like is in
// components/src/desktop/PasscodeField.tsx.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Ref } from 'react';

import { useIntl } from 'react-intl';

import { Dialog, Icon, onVisibilityStateChange } from '@onekeyhq/components';
import { DialogFoot } from '@onekeyhq/components/src/desktop/AppDialog';
import {
  PasscodeField,
  shake,
} from '@onekeyhq/components/src/desktop/PasscodeField';
import type { IPasscodeState } from '@onekeyhq/components/src/desktop/PasscodeField';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useBiometricAuthInfo } from '@onekeyhq/kit/src/hooks/useBiometricAuthInfo';
import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import { inAppStateLockDialogProps } from '@onekeyhq/kit/src/views/Setting/hooks';
import { usePasswordPersistManualLockStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getRequestedNativeStorageRecovery } from '@onekeyhq/shared/src/storage/nativeStorageRecovery';
import {
  EPasswordMode,
  EPasswordVerifyStatus,
} from '@onekeyhq/shared/types/password';

import { useClearInputValueAfterVerified } from '../hooks/useClearInputValueAfterVerified';

import type { AuthenticationType } from 'expo-local-authentication';

type IBiometricCheckResult = 'unchanged' | 'changed' | 'unavailable';

interface IPassFieldProps {
  authType: AuthenticationType[];
  isEnable: boolean;
  disableInput?: boolean;
  passwordMode: EPasswordMode;
  onPasswordChange: (e: any) => void;
  onBiologyAuth: () => void | Promise<void>;
  onInputPasswordAuth: (data: IPasswordVerifyForm) => void;
  onShowSecureStorageDetails?: () => void;
  status: {
    value: EPasswordVerifyStatus;
    message?: string;
  };
  alertText?: string;
  confirmBtnDisabled?: boolean;
  pageMode?: boolean;
  // True only while this verify UI is the app-state lock screen. The
  // lock-screen dialog props target a portal container that only the lock
  // screen hosts, so a prompt rendered anywhere else must not use them — it
  // would have nowhere to render.
  inAppStateLock?: boolean;
  className?: string;
  // Whose it is. A dialog's title asks for the passcode, so the field only says what goes into it; its button is at the dialog's
  // foot, in place of the arrow in the field; and it leaves as it is once it was right, without a tick.
  variant: 'lock' | 'dialog';
  // What was typed before the field was there, for a place that is there before it.
  early?: {
    typed: () => string;
    take: () => { typed: string; isSent: boolean };
  };
  // A wrong passcode, for what is around the field. The field answers by itself.
  onRefuse?: (input: Element) => void;
}

interface IPasswordVerifyForm {
  password: string;
  passCode: string;
}

// Under this a check is not worth a word: a spinner that comes and goes in 50ms is only a flicker.
const LATE = 150;

export function PassField({
  pageMode,
  inAppStateLock,
  isEnable,
  alertText,
  confirmBtnDisabled,
  disableInput,
  status,
  passwordMode,
  onBiologyAuth,
  onPasswordChange,
  onInputPasswordAuth,
  onShowSecureStorageDetails,
  className,
  variant,
  early,
  onRefuse,
}: IPassFieldProps) {
  const intl = useIntl();
  const isInDialog = variant === 'dialog';
  const form = useForm<IPasswordVerifyForm>({
    mode: 'onSubmit',
    reValidateMode: 'onSubmit',
    defaultValues: { password: early?.typed() ?? '', passCode: '' },
  });

  const isEnableRef = useRef(isEnable);
  if (isEnableRef.current !== isEnable) {
    isEnableRef.current = isEnable;
  }

  const statusRef = useRef(status.value);
  statusRef.current = status.value;

  const disableInputRef = useRef(disableInput);
  if (disableInputRef.current !== disableInput) {
    disableInputRef.current = disableInput;
  }
  const inputRef = useRef<HTMLInputElement>(null);
  const isSentRef = useRef(false);
  // At once: it is there to be typed into, and with Touch ID too, as Return on it empty asks for that again.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const { typed, isSent } = early?.take() ?? { typed: '', isSent: false };
    if (typed) form.setValue('password', typed);
    isSentRef.current = Boolean(isSent && typed);
    if (getRequestedNativeStorageRecovery() || disableInputRef.current) return;
    input.focus();
    input.setSelectionRange(typed.length, typed.length);
  }, [form, early]);
  const lastTime = useRef(0);
  const biometricCheckRef = useRef<IBiometricCheckResult | undefined>(
    undefined,
  );
  const biometricCheckPromiseRef =
    useRef<Promise<IBiometricCheckResult> | null>(null);
  const biometricCheckGenerationRef = useRef(0);
  const biometricAuthPromiseRef = useRef<Promise<void> | null>(null);
  const [biometricCheckResult, setBiometricCheckResult] =
    useState<IBiometricCheckResult>();
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (status.value === EPasswordVerifyStatus.VERIFIED) {
      biometricCheckGenerationRef.current += 1;
      biometricCheckRef.current = undefined;
      biometricCheckPromiseRef.current = null;
      biometricAuthPromiseRef.current = null;
      setBiometricCheckResult(undefined);
    }
  }, [status.value]);
  const passwordInput = form.watch(
    passwordMode === EPasswordMode.PASSWORD ? 'password' : 'passCode',
  );
  const [{ manualLocking }] = usePasswordPersistManualLockStateAtom();
  const { title: authTitle, icon: authIcon } = useBiometricAuthInfo();

  const formContainerRef = useClearInputValueAfterVerified(status.value);

  useEffect(() => {
    const fieldName =
      passwordMode === EPasswordMode.PASSWORD ? 'password' : 'passCode';
    if (
      status.value === EPasswordVerifyStatus.ERROR ||
      status.value === EPasswordVerifyStatus.RETRY
    ) {
      // A retry shows its message as the field hint; only an error marks the
      // field as invalid.
      if (status.value === EPasswordVerifyStatus.ERROR) {
        form.setError(fieldName, { message: status.message });
      } else {
        form.clearErrors(fieldName);
      }
      if (passwordMode === EPasswordMode.PASSCODE) {
        // Form.Field passes the form value to PassCodeInput, which makes it a
        // controlled input, so clearing its own state alone keeps the digits.
        form.setValue('passCode', '');
      }
      if (!disableInputRef.current) {
        setTimeout(() => {
          if (getRequestedNativeStorageRecovery()) return;
          form.setFocus(fieldName);
          // What is typed next takes its place, instead of being added to the wrong one.
          if (status.message) inputRef.current?.select();
        }, 0);
      }
    } else {
      form.clearErrors(fieldName);
    }
  }, [form, passwordMode, status]);

  const checkAuthChanged = useCallback((): Promise<IBiometricCheckResult> => {
    if (getRequestedNativeStorageRecovery())
      return Promise.resolve('unavailable');
    if (
      biometricCheckRef.current === 'changed' ||
      biometricCheckRef.current === 'unavailable'
    ) {
      return Promise.resolve(biometricCheckRef.current);
    }
    if (biometricCheckPromiseRef.current)
      return biometricCheckPromiseRef.current;
    const generation = biometricCheckGenerationRef.current;
    const checking = (async (): Promise<IBiometricCheckResult> => {
      try {
        const changed =
          await backgroundApiProxy.servicePassword.checkBiometricAuthChanged();
        if (
          getRequestedNativeStorageRecovery() ||
          generation !== biometricCheckGenerationRef.current
        )
          return 'unavailable';
        defaultLogger.setting.page.biologyAuthDebug('checkAuthChanged:result', {
          platform: platformEnv.symbol,
          changed,
        });
        if (changed) {
          // Latch before persistent settings work, so other entry points cannot race it.
          biometricCheckRef.current = 'changed';
          if (mountedRef.current) setBiometricCheckResult('changed');
          setTimeout(() => {
            if (!mountedRef.current || getRequestedNativeStorageRecovery())
              return;
            Dialog.confirm({
              icon: 'ErrorOutline',
              tone: 'warning',
              // Keep child confirmations above the password prompt.
              overlayLevel: inAppStateLock ? 'lock' : 'secure',
              ...(inAppStateLock ? inAppStateLockDialogProps : undefined),
              title: intl.formatMessage(
                {
                  id: ETranslations.global_biometric_disabled,
                },
                {
                  authentication: authTitle,
                },
              ),
              description: intl.formatMessage(
                {
                  id: ETranslations.global_biometric_disabled_desc,
                },
                {
                  authentication: authTitle,
                },
              ),
              onConfirmText: intl.formatMessage({
                id: ETranslations.global_i_got_it,
              }),
            });
          }, 50);
          return 'changed';
        }
        biometricCheckRef.current = 'unchanged';
        if (mountedRef.current) setBiometricCheckResult('unchanged');
        return 'unchanged';
      } catch {
        if (
          getRequestedNativeStorageRecovery() ||
          generation !== biometricCheckGenerationRef.current
        )
          return 'unavailable';
        defaultLogger.setting.page.biologyAuthDebug(
          'checkAuthChanged:unavailable',
          { platform: platformEnv.symbol },
        );
        if (biometricCheckRef.current !== 'changed')
          biometricCheckRef.current = 'unavailable';
        if (mountedRef.current) setBiometricCheckResult('unavailable');
        return biometricCheckRef.current;
      }
    })();
    const tracked = checking.finally(() => {
      if (biometricCheckPromiseRef.current === tracked)
        biometricCheckPromiseRef.current = null;
    });
    biometricCheckPromiseRef.current = tracked;
    return tracked;
  }, [authTitle, inAppStateLock, intl]);

  const guardedBiologyAuth = useCallback((): Promise<void> => {
    if (getRequestedNativeStorageRecovery()) return Promise.resolve();
    if (biometricAuthPromiseRef.current) return biometricAuthPromiseRef.current;
    const field =
      passwordMode === EPasswordMode.PASSWORD ? 'password' : 'passCode';
    const inputBeforeCheck = form.getValues(field);
    const statusBeforeCheck = statusRef.current;
    const generation = biometricCheckGenerationRef.current;
    const attempting = (async () => {
      const result =
        platformEnv.isNativeIOS || platformEnv.isDesktopMac
          ? await checkAuthChanged()
          : 'unchanged';
      if (
        !getRequestedNativeStorageRecovery() &&
        result === 'unchanged' &&
        generation === biometricCheckGenerationRef.current &&
        mountedRef.current &&
        isEnableRef.current &&
        form.getValues(field) === inputBeforeCheck &&
        statusRef.current !== EPasswordVerifyStatus.VERIFYING &&
        (statusRef.current !== EPasswordVerifyStatus.VERIFIED ||
          (pageMode && statusBeforeCheck === EPasswordVerifyStatus.VERIFIED))
      )
        await onBiologyAuth();
    })();
    const tracked = attempting.finally(() => {
      if (biometricAuthPromiseRef.current === tracked)
        biometricAuthPromiseRef.current = null;
    });
    biometricAuthPromiseRef.current = tracked;
    return tracked;
  }, [checkAuthChanged, onBiologyAuth, form, passwordMode, pageMode]);

  useLayoutEffect(() => {
    void (async () => {
      // Skip auto-trigger in MV3 sidepanel: WebAuthn modal can deadlock when
      // bound to Google Password Manager, and sidepanel lacks the popup
      // focus-loss escape that lets users recover. See PR #11125.
      if (
        !getRequestedNativeStorageRecovery() &&
        !platformEnv.isExtensionUiSidePanel &&
        isEnable &&
        !passwordInput &&
        status.value === EPasswordVerifyStatus.DEFAULT &&
        !manualLocking
      ) {
        void guardedBiologyAuth();
      }
    })();

    if (platformEnv.isNativeIOS || platformEnv.isDesktopMac) {
      const handleVisibilityStateChange = (visible: boolean) => {
        if (visible && isEnableRef.current) {
          void checkAuthChanged();
        }
      };
      const removeSubscription = onVisibilityStateChange(
        handleVisibilityStateChange,
      );
      return removeSubscription;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEnable, manualLocking]);

  // Perform biology verification upon returning to the backend after a 1-second interval.
  // Same sidepanel carve-out as the mount-time effect above.
  const onActive = useCallback(() => {
    if (getRequestedNativeStorageRecovery()) return;
    const now = Date.now();
    if (now - lastTime.current > 1000) {
      lastTime.current = now;
      if (
        !platformEnv.isExtensionUiSidePanel &&
        isEnable &&
        !passwordInput &&
        status.value === EPasswordVerifyStatus.DEFAULT &&
        !manualLocking
      ) {
        void guardedBiologyAuth();
      }
    }
  }, [
    isEnable,
    passwordInput,
    status.value,
    manualLocking,
    guardedBiologyAuth,
  ]);

  useHandleAppStateActive(
    isEnable && !platformEnv.isDesktopWin ? onActive : undefined,
  );

  const showBiologyAuthAction =
    isEnable &&
    biometricCheckResult !== 'changed' &&
    biometricCheckResult !== 'unavailable';

  const submitPassword = useCallback(async () => {
    if (!form.getValues('password')) {
      // An empty submit is not an attempt. As in the shared one, Enter on the empty
      // field runs the biometric action shown in its place instead, also
      // during a passcode cooldown, when that action stays available. On
      // phones the return key mostly just closes the keyboard, so it doesn't.
      if (showBiologyAuthAction && !platformEnv.isNative) {
        await guardedBiologyAuth();
      }
      return;
    }
    if (confirmBtnDisabled) {
      return;
    }
    await form.handleSubmit(onInputPasswordAuth)();
  }, [
    confirmBtnDisabled,
    form,
    guardedBiologyAuth,
    onInputPasswordAuth,
    showBiologyAuthAction,
  ]);

  useEffect(() => {
    if (!isSentRef.current) return;
    isSentRef.current = false;
    void submitPassword();
  }, [submitPassword]);

  const count = passwordInput?.length ?? 0;
  const isVerifying = status.value === EPasswordVerifyStatus.VERIFYING;
  // With nothing typed it is the finger that is being waited for.
  const isAsking = isVerifying && !count;
  const isChecking = isVerifying && !isAsking;
  const isVerified = status.value === EPasswordVerifyStatus.VERIFIED;
  const isError = status.value === EPasswordVerifyStatus.ERROR;
  const isWrong = isError || status.value === EPasswordVerifyStatus.RETRY;
  // Closing the system's own prompt is not a mistake.
  const isRefused = isWrong && Boolean(status.message);
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    if (!isChecking) return undefined;
    const timer = setTimeout(() => setIsLate(true), LATE);
    return () => {
      clearTimeout(timer);
      setIsLate(false);
    };
  }, [isChecking]);
  const { ref: registerRef, ...registered } = form.register('password', {
    onChange: onPasswordChange,
  });
  const said =
    (isWrong ? status.message : undefined) ||
    (isEnable && biometricCheckResult === 'unavailable'
      ? intl.formatMessage(
          { id: ETranslations.auth_biometric_failed },
          { biometric: authTitle },
        )
      : undefined);

  // In a dialog, which is as high as what is said, that stays while the same passcode is checked again: it would get shorter and
  // taller in a moment. And every refusal is a new one, to be read out again, even in the same words.
  const [last, setLast] = useState({ said, status, count: 0 });
  if (
    !isVerifying &&
    (said !== last.said || (isRefused && status !== last.status))
  ) {
    setLast({ said, status, count: last.count + 1 });
  }
  const saidInDialog = isChecking ? last.said : said;

  useEffect(() => {
    const input = inputRef.current;
    if (!isRefused || !input) return;
    shake(input);
    onRefuse?.(input);
  }, [isRefused, status, onRefuse]);

  let state: IPasscodeState | undefined;
  if (isVerified && !isInDialog) state = 'done';
  else if (isChecking && isLate) state = 'checking';
  else if (isAsking) state = 'asking';
  else if (showBiologyAuthAction && !count) state = 'finger';
  else if (count) state = 'typed';
  // A dialog leaves at once when it was right, which says so, and as it was: a tick would only be a flash.
  const [held, setHeld] = useState(state);
  if (!isVerified && state !== held) setHeld(state);

  return (
    <form
      ref={formContainerRef as unknown as Ref<HTMLFormElement>}
      onSubmit={(event) => {
        event.preventDefault();
        void submitPassword();
      }}
    >
      <PasscodeField
        {...registered}
        ref={(input) => {
          registerRef(input);
          inputRef.current = input;
        }}
        className={className}
        readOnly={isVerifying || isVerified}
        aria-invalid={isError || undefined}
        data-testid="password-input"
        label={
          isInDialog
            ? 'Passcode'
            : intl.formatMessage({
                id: ETranslations.auth_enter_your_passcode,
              })
        }
        state={isVerified && isInDialog ? held : state}
        dots={isVerified ? count : 0}
        finger={
          isEnable
            ? {
                label: authTitle,
                // Windows Hello has a face of its own.
                icon: platformEnv.isDesktopMac ? undefined : (
                  <Icon name={authIcon} size="$4" color="$iconSubdued" />
                ),
                onClick: () => void guardedBiologyAuth(),
              }
            : undefined
        }
        send={
          isInDialog
            ? undefined
            : {
                label: intl.formatMessage({ id: ETranslations.global_unlock }),
                disabled: confirmBtnDisabled,
              }
        }
        said={
          isInDialog && saidInDialog ? (
            <span key={last.count}>{saidInDialog}</span>
          ) : (
            said
          )
        }
        until={alertText}
        action={
          onShowSecureStorageDetails ? (
            // A plain button of the desktop's own: it has the DOM's test id.
            // oxlint-disable-next-line onekey/require-testid
            <Button
              data-testid="unlock-secure-storage-details"
              variant="link"
              size="xs"
              onClick={onShowSecureStorageDetails}
            >
              {intl.formatMessage({ id: ETranslations.global_details })}
            </Button>
          ) : undefined
        }
      />
      {isInDialog ? (
        // Not a submit button: while it is off, Return on the empty field would not reach the form, which asks for the finger.
        // It keeps its color while the passcode is checked, and a second press is nothing.
        <DialogFoot>
          {/* oxlint-disable-next-line onekey/require-testid */}
          <Button
            data-testid="verifying-password"
            disabled={!count || confirmBtnDisabled}
            aria-busy={isVerifying || undefined}
            onClick={() => void submitPassword()}
          >
            {intl.formatMessage({ id: ETranslations.global_confirm })}
          </Button>
        </DialogFoot>
      ) : null}
    </form>
  );
}
