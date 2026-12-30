import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { Keyboard } from 'react-native';

import {
  Button,
  Dialog,
  Divider,
  Form,
  Heading,
  Input,
  Unspaced,
} from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import { dismissKeyboardWithDelay } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EPasswordMode } from '@onekeyhq/shared/types/password';

import {
  PassCodeRegex,
  PasswordRegex,
  getPasswordKeyboardType,
} from '../utils';

import PassCodeInput, {
  AUTO_FOCUS_DELAY_MS,
  PIN_CELL_COUNT,
} from './PassCodeInput';

export interface IPasswordSetupForm {
  password: string;
  confirmPassword: string;
  passwordMode: EPasswordMode;
  passCode: string;
  confirmPassCode: string;
}
interface IPasswordSetupProps {
  loading: boolean;
  lockInputWhileLoading?: boolean;
  passwordMode: EPasswordMode;
  onSetupPassword: (data: IPasswordSetupForm) => void;
  biologyAuthSwitchContainer?: React.ReactNode;
  confirmBtnText?: string;
  pageMode?: boolean;
  onStepChange?: (step: 'create' | 'confirm') => void;
}
const useHandleEnterKey = platformEnv.isNative
  ? () => {}
  : (onSubmitCallback: () => void) => {
      const handleKeyPress = useCallback(
        (event: KeyboardEvent) => {
          if (event.key !== 'Enter' || event.isComposing) {
            return;
          }
          // A focused button or link already turns Enter into its own click.
          // Handling the key here as well ran the submit twice, which set the
          // password (or advanced the passcode step) twice for one key press.
          // Guard the DOM check itself: React Native has no HTMLElement global,
          // and evaluating `instanceof HTMLElement` there throws a ReferenceError
          // instead of returning false.
          const target = event.target;
          if (
            typeof HTMLElement !== 'undefined' &&
            target instanceof HTMLElement &&
            target.closest('button, a, [role="button"], [role="link"]')
          ) {
            return;
          }
          event.preventDefault();
          onSubmitCallback();
        },
        [onSubmitCallback],
      );

      useEffect(() => {
        globalThis.addEventListener('keypress', handleKeyPress);
        return () => {
          globalThis.removeEventListener('keypress', handleKeyPress);
        };
      }, [handleKeyPress]);
    };

const PasswordSetup = ({
  loading,
  lockInputWhileLoading,
  passwordMode,
  onSetupPassword,
  confirmBtnText,
  biologyAuthSwitchContainer,
  pageMode,
  onStepChange,
}: IPasswordSetupProps) => {
  const intl = useIntl();
  const [currentPasswordMode, setCurrentPasswordMode] = useState(passwordMode);
  const [passCodeConfirm, setPassCodeConfirm] = useState(false);
  const inputLocked = Boolean(lockInputWhileLoading && loading);
  const inputLockedRef = useRef(inputLocked);
  const inputLockVersionRef = useRef(0);
  if (inputLocked && !inputLockedRef.current) {
    inputLockVersionRef.current += 1;
  }
  inputLockedRef.current = inputLocked;
  useEffect(() => {
    setCurrentPasswordMode(passwordMode);
  }, [passwordMode]);
  const form = useForm<IPasswordSetupForm>({
    mode: 'onSubmit',
    reValidateMode: 'onSubmit',
    defaultValues: {
      password: '',
      passCode: '',
      confirmPassword: '',
      confirmPassCode: '',
      passwordMode: currentPasswordMode,
    },
  });
  const [secureEntry, setSecureEntry] = useState(true);
  const [secureReentry, setSecureReentry] = useState(true);
  const [passCodeConfirmClear, setPassCodeConfirmClear] = useState(false);
  const passCodeFirstStep = useMemo(
    () => currentPasswordMode === EPasswordMode.PASSCODE && !passCodeConfirm,
    [currentPasswordMode, passCodeConfirm],
  );
  const confirmBtnTextMemo = useMemo(() => {
    if (passCodeFirstStep) {
      return intl.formatMessage({ id: ETranslations.global_next });
    }
    return (
      confirmBtnText ??
      intl.formatMessage({ id: ETranslations.auth_set_passcode })
    );
  }, [confirmBtnText, intl, passCodeFirstStep]);
  const onPassCodeNext = useCallback(async () => {
    if (inputLockedRef.current) {
      return;
    }
    const inputLockVersion = inputLockVersionRef.current;
    setPassCodeConfirm(true);
    // Report the step before any awaits so a page-level heading switches in the
    // same frame as the in-form one, instead of trailing the Android keyboard
    // dismissal by 150ms.
    onStepChange?.('confirm');
    // Fix Android keyboard not appearing: dismiss keyboard before switching to confirm step,
    // then manually setFocus after a delay to ensure the keyboard pops up correctly.
    if (platformEnv.isNativeAndroid) {
      await dismissKeyboardWithDelay(150);
    }
    await timerUtils.wait(150);
    if (
      !inputLockedRef.current &&
      inputLockVersionRef.current === inputLockVersion
    ) {
      form.setFocus('confirmPassCode');
    }
  }, [form, onStepChange]);

  const clearPasscodeTimeOut = useCallback(() => {
    setPassCodeConfirmClear(false);
    const inputLockVersion = inputLockVersionRef.current;
    setTimeout(() => {
      if (
        inputLockedRef.current ||
        inputLockVersionRef.current !== inputLockVersion
      ) {
        return;
      }
      form.setValue('confirmPassCode', '');
      setPassCodeConfirmClear(true);
    }, 200);
  }, [form]);

  // The Enter shortcut and the primary button share this handler, and one key
  // press can reach both (keypress + the button's own activation). Keep a
  // synchronous lock so the gesture runs the submit once.
  const submitLockRef = useRef(false);
  const handleSubmit = useCallback(async () => {
    if (inputLockedRef.current || submitLockRef.current) {
      return;
    }
    submitLockRef.current = true;
    try {
      await form.handleSubmit(
        passCodeFirstStep ? onPassCodeNext : onSetupPassword,
      )();
    } finally {
      submitLockRef.current = false;
    }
  }, [form, passCodeFirstStep, onPassCodeNext, onSetupPassword]);

  useHandleEnterKey(handleSubmit);

  return (
    <>
      {!pageMode ? (
        <Dialog.Header>
          <Dialog.Title>
            <Heading size="$headingXl" py="$px">
              {intl.formatMessage({
                id:
                  currentPasswordMode === EPasswordMode.PASSCODE &&
                  passCodeConfirm
                    ? ETranslations.auth_confirm_passcode_form_label
                    : ETranslations.global_set_passcode,
              })}
            </Heading>
          </Dialog.Title>
        </Dialog.Header>
      ) : null}
      <Form form={form}>
        {currentPasswordMode === EPasswordMode.PASSWORD ? (
          <>
            <Form.Field
              {...(!pageMode && {
                label: intl.formatMessage({
                  id: ETranslations.auth_new_passcode_form_label,
                }),
              })}
              name="password"
              rules={{
                required: {
                  value: true,
                  message: intl.formatMessage({
                    id: ETranslations.auth_error_passcode_empty,
                  }),
                },
                minLength: {
                  value: 8,
                  message: intl.formatMessage(
                    { id: ETranslations.auth_error_passcode_too_short },
                    {
                      length: 8,
                    },
                  ),
                },
                maxLength: {
                  value: 128,
                  message: intl.formatMessage(
                    {
                      id: ETranslations.auth_error_passcode_too_long,
                    },
                    {
                      length: 128,
                    },
                  ),
                },
                validate: {
                  regexCheck: (v: string) =>
                    v.replace(PasswordRegex, '') === v
                      ? undefined
                      : intl.formatMessage({
                          id: ETranslations.global_hex_data_error,
                        }),
                },
                onChange: () => {
                  form.clearErrors();
                },
              }}
            >
              <Input
                size="large"
                {...(!pageMode && {
                  $gtMd: {
                    size: 'medium',
                  },
                })}
                placeholder={intl.formatMessage({
                  id: ETranslations.auth_new_passcode_form_placeholder,
                })}
                disabled={loading}
                editable={inputLocked ? false : undefined}
                autoFocus
                autoFocusDelayMs={AUTO_FOCUS_DELAY_MS}
                keyboardType={getPasswordKeyboardType(!secureEntry)}
                onChangeText={(text) => text.replace(PasswordRegex, '')}
                secureTextEntry={secureEntry}
                addOns={[
                  {
                    iconName: secureEntry ? 'EyeOutline' : 'EyeOffOutline',
                    onPress: () => {
                      setSecureEntry(!secureEntry);
                    },
                    testID: `password-eye-${secureEntry ? 'off' : 'on'}`,
                  },
                ]}
                testID="password"
              />
            </Form.Field>
            <Form.Field
              {...(!pageMode && {
                label: intl.formatMessage({
                  id: ETranslations.auth_confirm_passcode_form_label,
                }),
              })}
              name="confirmPassword"
              rules={{
                validate: {
                  equal: (v, values) => {
                    const state = form.getFieldState('password');
                    if (!state.error) {
                      return v !== values.password
                        ? intl.formatMessage({
                            id: ETranslations.auth_error_passcode_not_match,
                          })
                        : undefined;
                    }
                    return undefined;
                  },
                },
                onChange: () => {
                  form.clearErrors('confirmPassword');
                },
              }}
            >
              <Input
                size="large"
                {...(!pageMode && {
                  $gtMd: {
                    size: 'medium',
                  },
                })}
                placeholder={intl.formatMessage({
                  id: ETranslations.auth_confirm_passcode_form_placeholder,
                })}
                disabled={loading}
                editable={inputLocked ? false : undefined}
                keyboardType={getPasswordKeyboardType(!secureReentry)}
                onChangeText={(text) => text.replace(PasswordRegex, '')}
                secureTextEntry={secureReentry}
                addOns={[
                  {
                    iconName: secureReentry ? 'EyeOutline' : 'EyeOffOutline',
                    onPress: () => {
                      setSecureReentry(!secureReentry);
                    },
                    testID: `confirm-password-eye-${
                      secureReentry ? 'off' : 'on'
                    }`,
                  },
                ]}
                testID="confirm-password"
              />
            </Form.Field>
          </>
        ) : (
          <>
            <Form.Field
              name="passCode"
              display={passCodeFirstStep ? 'flex' : 'none'}
              errorMessageAlign="center"
              rules={{
                validate: {
                  required: (v) =>
                    v
                      ? undefined
                      : intl.formatMessage({
                          id: ETranslations.auth_error_passcode_empty,
                        }),
                  minLength: (v: string) =>
                    v.length >= PIN_CELL_COUNT
                      ? undefined
                      : intl.formatMessage(
                          { id: ETranslations.auth_error_passcode_too_short },
                          {
                            length: PIN_CELL_COUNT,
                          },
                        ),
                  regexCheck: (v: string) =>
                    v.replace(PassCodeRegex, '') === v
                      ? undefined
                      : intl.formatMessage({
                          id: ETranslations.global_hex_data_error,
                        }),
                },
                onChange: () => {
                  form.clearErrors();
                },
              }}
            >
              <PassCodeInput
                onPinCodeChange={(pin) => {
                  form.setValue('passCode', pin);
                  form.clearErrors('passCode');
                }}
                editable={!inputLocked}
                lockWhileDisabled={lockInputWhileLoading}
                disabledComplete={inputLocked}
                autoFocus
                onComplete={form.handleSubmit(onPassCodeNext)}
                autoFocusDelayMs={AUTO_FOCUS_DELAY_MS}
                testId="pass-code"
              />
            </Form.Field>
            <Form.Field
              display={passCodeFirstStep ? 'none' : 'flex'}
              name="confirmPassCode"
              errorMessageAlign="center"
              rules={{
                validate: {
                  equal: (v, values) => {
                    if (passCodeFirstStep) {
                      return undefined;
                    }
                    const state = form.getFieldState('passCode');
                    if (!state.error) {
                      if (v !== values.passCode) {
                        clearPasscodeTimeOut();
                      }
                      return v !== values.passCode
                        ? intl.formatMessage({
                            id: ETranslations.auth_error_passcode_not_match,
                          })
                        : undefined;
                    }
                    return undefined;
                  },
                },
                onChange: () => {
                  form.clearErrors('confirmPassCode');
                },
              }}
            >
              <PassCodeInput
                onPinCodeChange={(pin) => {
                  form.setValue('confirmPassCode', pin);
                  form.clearErrors('confirmPassCode');
                }}
                editable={!inputLocked}
                lockWhileDisabled={lockInputWhileLoading}
                disabledComplete={inputLocked}
                autoFocus={
                  platformEnv.isNativeAndroid ? false : passCodeConfirm
                }
                clearCodeAndFocus={passCodeConfirmClear}
                onComplete={form.handleSubmit(onSetupPassword)}
                autoFocusDelayMs={AUTO_FOCUS_DELAY_MS}
                testId="confirm-pass-code"
              />
              <Divider />
            </Form.Field>
          </>
        )}
        {!passCodeFirstStep ? (
          <Unspaced>{biologyAuthSwitchContainer}</Unspaced>
        ) : null}
        {currentPasswordMode === EPasswordMode.PASSWORD ? (
          <Button
            size="large"
            {...(!pageMode && {
              $gtMd: {
                size: 'medium',
              } as any,
            })}
            variant="primary"
            loading={loading}
            onPress={handleSubmit}
            testID="set-password"
          >
            {confirmBtnTextMemo}
          </Button>
        ) : null}
        {platformEnv.isNative &&
        (passCodeFirstStep ||
          currentPasswordMode === EPasswordMode.PASSWORD) ? (
          <Button
            testID="password-btn"
            size="small"
            variant="tertiary"
            disabled={inputLocked}
            onPress={async () => {
              if (inputLockedRef.current) {
                return;
              }
              form.reset();
              if (platformEnv.isNativeAndroid) {
                Keyboard.dismiss();
                await timerUtils.wait(380);
              }
              const newPasswordMode =
                currentPasswordMode === EPasswordMode.PASSWORD
                  ? EPasswordMode.PASSCODE
                  : EPasswordMode.PASSWORD;
              setCurrentPasswordMode(newPasswordMode);
              form.setValue('passwordMode', newPasswordMode);
            }}
          >
            {currentPasswordMode === EPasswordMode.PASSWORD
              ? intl.formatMessage({ id: ETranslations.auth_Numeric_Passcode })
              : intl.formatMessage({
                  id: ETranslations.auth_alphanumeric_passcode,
                })}
          </Button>
        ) : null}
      </Form>
    </>
  );
};

export default memo(PasswordSetup);
