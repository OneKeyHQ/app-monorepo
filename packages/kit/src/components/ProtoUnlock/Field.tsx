// PROTO(unlock) — the passcode field of the lock screen, dev-only. Everything it does is today's
// (Password/components/PasswordVerify.tsx, copied: Touch ID, wrong passcodes, the wait after too many); only what it looks
// like is new: shadcn's input group. What it has to say goes on a line of its own under it, so nothing moves.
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
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@onekeyhq/components/src/desktop/ui/input-group';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import { usePasswordPersistManualLockStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getRequestedNativeStorageRecovery } from '@onekeyhq/shared/src/storage/nativeStorageRecovery';
import {
  EPasswordMode,
  EPasswordVerifyStatus,
} from '@onekeyhq/shared/types/password';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useBiometricAuthInfo } from '../../hooks/useBiometricAuthInfo';
import { useHandleAppStateActive } from '../../hooks/useHandleAppStateActive';
import { inAppStateLockDialogProps } from '../../views/Setting/hooks';
import { useClearInputValueAfterVerified } from '../Password/hooks/useClearInputValueAfterVerified';

import { takeEarly, typedEarly } from './Boot';
import { unlock, useUnlock } from './store';

import type { IView } from './store';
import type { AuthenticationType } from 'expo-local-authentication';

type IBiometricCheckResult = 'unchanged' | 'changed' | 'unavailable';

const SHAKE = ['0', '-7px', '6px', '-4px', '2px', '0'];

export interface IFieldProps {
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
}

export interface IPasswordVerifyForm {
  password: string;
  passCode: string;
}

// Under this a check is not worth a word: a spinner that comes and goes in 50ms is only a flicker.
const LATE = 150;
const FILLED = new Set<IView | undefined>([
  'typing',
  'checking',
  'wrong',
  'warned',
  'paused',
  'passed',
]);

export function Field({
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
}: IFieldProps) {
  const intl = useIntl();
  const form = useForm<IPasswordVerifyForm>({
    mode: 'onSubmit',
    reValidateMode: 'onSubmit',
    defaultValues: { password: typedEarly(), passCode: '' },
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
  const groupRef = useRef<HTMLDivElement>(null);
  const isSentRef = useRef(false);
  // At once: it is there to be typed into, and with Touch ID too, as Return on it empty asks for that again.
  useLayoutEffect(() => {
    const input = groupRef.current?.querySelector('input');
    if (!input) return;
    const { typed, isSent } = takeEarly();
    if (typed) form.setValue('password', typed);
    isSentRef.current = Boolean(isSent && typed);
    if (getRequestedNativeStorageRecovery() || disableInputRef.current) return;
    input.focus();
    input.setSelectionRange(typed.length, typed.length);
  }, [form]);
  const [secureEntry, setSecureEntry] = useState(true);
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
          if (status.message)
            groupRef.current?.querySelector('input')?.select();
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
      // An empty submit is not an attempt. Like 1Password, Enter on the empty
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

  // How it looks. The panel can hold a state still (view); what it does is only ever the real one.
  const { view } = useUnlock();
  const isAt = (at: EPasswordVerifyStatus, ...views: IView[]) =>
    view ? views.includes(view) : status.value === at;
  const count = view
    ? Number(FILLED.has(view)) * 8
    : (passwordInput?.length ?? 0);
  const isVerifying = isAt(
    EPasswordVerifyStatus.VERIFYING,
    'finger',
    'checking',
  );
  // With nothing typed it is the finger that is being waited for.
  const isAsking = isVerifying && !count;
  const isChecking = isVerifying && !isAsking;
  const isVerified = isAt(EPasswordVerifyStatus.VERIFIED, 'passed');
  const isError = isAt(EPasswordVerifyStatus.ERROR, 'warned', 'paused');
  const isWrong = isError || isAt(EPasswordVerifyStatus.RETRY, 'wrong');
  // Closing the system's own prompt is not a mistake.
  const isRefused = isWrong && Boolean(view ?? status.message);
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    if (!isChecking) return undefined;
    const timer = setTimeout(() => setIsLate(true), view ? 0 : LATE);
    return () => {
      clearTimeout(timer);
      setIsLate(false);
    };
  }, [isChecking, view]);
  // Filled in only to be looked at: it is not in the form, so it can't be sent.
  useLayoutEffect(() => {
    const input = groupRef.current?.querySelector('input');
    if (!input || !view) return undefined;
    form.setValue('password', '');
    input.value = FILLED.has(view) ? 'passcode' : '';
    if (view !== 'start' && view !== 'slow') input.focus();
    if (view === 'wrong' || view === 'warned') input.select();
    return () => {
      input.value = '';
      requestAnimationFrame(() => input.focus());
    };
  }, [form, view]);
  const { ref: registerRef, ...registered } = form.register('password', {
    onChange: onPasswordChange,
  });
  const label = intl.formatMessage({
    id: ETranslations.auth_enter_your_passcode,
  });
  const shown: Partial<Record<IView, string>> = {
    wrong: intl.formatMessage({ id: ETranslations.auth_passcode_retry__msg }),
    warned: intl.formatMessage(
      { id: ETranslations.auth_passcode_reset_warning__msg },
      { count: 3 },
    ),
  };
  shown.paused = shown.warned;
  const said = view
    ? shown[view]
    : (isWrong ? status.message : undefined) ||
      (isEnable && biometricCheckResult === 'unavailable'
        ? intl.formatMessage(
            { id: ETranslations.auth_biometric_failed },
            { biometric: authTitle },
          )
        : undefined);
  // How long to wait does not hide how many are left.
  const wait =
    view === 'paused'
      ? intl.formatMessage(
          { id: ETranslations.auth_passcode_cooldown },
          { cooldowntime: '5' },
        )
      : !view && alertText;

  // Chromium puts the caret at the start when the type changes, and what is typed next would go there. It does so at the next layout,
  // so that is asked for first.
  const caretRef = useRef<[number | null, number | null]>(undefined);
  useLayoutEffect(() => {
    const input = groupRef.current?.querySelector('input');
    if (!input || !caretRef.current) return;
    input.getBoundingClientRect();
    input.setSelectionRange(...caretRef.current);
    caretRef.current = undefined;
  }, [secureEntry]);

  // A Mac says no to a password by shaking its head.
  useEffect(() => {
    if (
      !isRefused ||
      globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    groupRef.current?.animate(
      { translate: SHAKE },
      { duration: 320, easing: 'ease-out' },
    );
    // The mark goes with the field.
    groupRef.current
      ?.closest('.unl')
      ?.querySelector('.unl-mark')
      ?.animate(
        { transform: SHAKE.map((x) => `translateX(${x})`) },
        { duration: 320, easing: 'ease-out' },
      );
  }, [isRefused, status, view]);

  let hint = label;
  if (isVerified && count) hint = '•'.repeat(count);
  else if (isAsking || isVerified) hint = authTitle;

  let end = null;
  if (isVerified) {
    end = <Glyph name="check" className="unl-done" />;
  } else if (isChecking && isLate) {
    end = <Spinner />;
  } else if (isAsking || (showBiologyAuthAction && !count)) {
    end = (
      <InputGroupButton
        size="icon-xs"
        aria-label={authTitle}
        onClick={() => void guardedBiologyAuth()}
      >
        {platformEnv.isDesktopMac ? (
          <Glyph name="fingerprint" className="unl-touch" />
        ) : (
          // Windows Hello has a face of its own.
          <span className="unl-touch">
            <Icon name={authIcon} size="$4" color="$iconSubdued" />
          </span>
        )}
      </InputGroupButton>
    );
  } else if (count) {
    end = (
      <>
        <InputGroupButton
          size="icon-xs"
          aria-label={secureEntry ? 'Show passcode' : 'Hide passcode'}
          onClick={() => {
            const input = groupRef.current?.querySelector('input');
            caretRef.current = [
              input?.selectionStart ?? null,
              input?.selectionEnd ?? null,
            ];
            setSecureEntry(!secureEntry);
          }}
        >
          <Glyph name={secureEntry ? 'eye' : 'eyeOff'} />
        </InputGroupButton>
        <InputGroupButton
          size="icon-xs"
          type="submit"
          aria-label={intl.formatMessage({ id: ETranslations.global_unlock })}
          disabled={view ? view === 'paused' : confirmBtnDisabled}
          data-testid="verifying-password"
        >
          <Glyph name="arrowRight" />
        </InputGroupButton>
      </>
    );
  }

  return (
    <form
      ref={formContainerRef as unknown as Ref<HTMLFormElement>}
      className="unl-field"
      data-wrong={isWrong ? '' : undefined}
      data-asking={isAsking ? '' : undefined}
      data-dots={isVerified && count ? '' : undefined}
      onKeyDownCapture={(event) => {
        if (!view || event.metaKey || event.ctrlKey || event.key === 'Tab')
          return;
        // Anyone who types wants the real one.
        if (event.key === 'Enter') event.preventDefault();
        unlock.set({ view: undefined });
        const input = groupRef.current?.querySelector('input');
        if (input) input.value = '';
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!view) void submitPassword();
      }}
    >
      <InputGroup ref={groupRef}>
        <InputGroupInput
          {...registered}
          ref={registerRef}
          type={secureEntry ? 'password' : 'text'}
          autoComplete="current-password"
          spellCheck={false}
          aria-label={label}
          placeholder={hint}
          aria-invalid={isError || undefined}
          aria-describedby="unl-said"
          readOnly={isVerifying || isVerified}
          data-testid="password-input"
        />
        <InputGroupAddon
          align="inline-end"
          onMouseDown={(event) => {
            // Pressed on the way to typing on: the caret stays where it is. By key, the button keeps the focus.
            event.preventDefault();
            groupRef.current?.querySelector('input')?.focus();
          }}
        >
          {end}
        </InputGroupAddon>
      </InputGroup>
      <p
        id="unl-said"
        className="unl-said"
        role="status"
        data-error={isError ? '' : undefined}
      >
        {said}
        {wait ? <span className="unl-until">{wait}</span> : null}
        {onShowSecureStorageDetails ? (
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
        ) : null}
      </p>
    </form>
  );
}
