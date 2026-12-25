import { errorCodes } from '@onekeyfe/cross-inpage-provider-errors';
import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { HardwareErrorCode as ThirdPartyHwErrorCode } from '@onekeyfe/hwk-adapter-core';
import { isObject, isString, isUndefined, omitBy } from 'lodash';

import type { ETranslationsMock } from '@onekeyhq/shared/src/locale';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';

import appGlobals from '../../appGlobals';
import { appLocale } from '../../locale/appLocale';
import platformEnv from '../../platformEnv';
import { EOneKeyErrorClassNames } from '../types/errorTypes';

import type {
  IOneKeyError,
  IOneKeyHardwareErrorPayload,
} from '../types/errorTypes';
import type { MessageDescriptor } from 'react-intl';

/**
 * Converts an error object into a plain object with specific properties.
 *
 * @param {Object} error - The error object to convert. It may have properties such as name, message, stack (js native Error), code, data (Web3RpcError), className, info, key (OneKeyError).
 * @returns {Object} A plain object with properties: name, message, code, data, className, info, key, stack. If the platform is Android hermes engine, the stack property will be a specific error message.
 */
export function toPlainErrorObject(error: unknown | IOneKeyError | undefined) {
  if (!error) {
    return {
      name: 'UnknownEmptyError',
      message: 'Unknown empty error',
    };
  }
  const e = error as IOneKeyError;
  return omitBy(
    {
      // ****** also update JsBridgeBase.toPlainError
      name: e.name,
      constructorName: e.constructorName,
      className: e.className,
      $isHardwareError: e.$isHardwareError,
      key: e.key,
      code: e.code,
      message: e.message,
      autoToast: e.autoToast,
      requestId: e.requestId,
      httpStatusCode: e.httpStatusCode,
      data: e.data,
      info: e.info,
      payload: e.payload,
      // Crash in native hermes engine (error.stack serialize fail, only if Web3Errors object)
      stack: platformEnv.isNative
        ? 'Access error.stack failed in native hermes engine: unable to serialize, circular reference is too complex to analyze'
        : e.stack,
      reconnect: e.reconnect,
      // TODO Crash in Android hermes engine (error.stack serialize fail, only if Web3Errors object)
      // 'Access error.stack failed in Android hermes engine: unable to serialize, circular reference is too complex to analyze'
    },
    isUndefined,
  );
}

type IOneKeyIdFailureServerLogData = Record<string, unknown> & {
  $$oneKeyIdFailureServerLogged?: boolean;
};

function getOneKeyIdFailureServerLogData(
  error: unknown,
): IOneKeyIdFailureServerLogData | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const data = (error as IOneKeyError).data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return undefined;
  }
  return data as IOneKeyIdFailureServerLogData;
}

export function markOneKeyIdFailureServerLogged(error: unknown): void {
  if (!error || typeof error !== 'object') {
    return;
  }
  try {
    const oneKeyError = error as IOneKeyError;
    const data = getOneKeyIdFailureServerLogData(error);
    if (oneKeyError.data !== undefined && !data) {
      return;
    }
    oneKeyError.data = {
      ...data,
      $$oneKeyIdFailureServerLogged: true,
    };
  } catch {
    // Some third-party errors are frozen. Same-runtime callers keep a WeakSet fallback.
  }
}

export function wasOneKeyIdFailureServerLogged(error: unknown): boolean {
  const data = getOneKeyIdFailureServerLogData(error);
  return data?.$$oneKeyIdFailureServerLogged === true;
}

// 生成 jsdoc 文档, 包含一个 example
export function safeConsoleLogError(error: Error | unknown) {
  if (platformEnv.isNativeAndroid) {
    // sometimes error.stack cause Android hermes engine crash
    delete (error as Error).stack;
  }
  console.error(error);
}

export function interceptConsoleErrorWithExtraInfo() {
  // @ts-ignore
  if (console.error.$isIntercepted) {
    return;
  }
  const oldConsoleError = console.error;
  // @ts-ignore
  console.logErrorOriginal = oldConsoleError;
  console.error = function (...errors: IOneKeyError[]) {
    const extraInfoErrors = errors
      .filter((e) => e?.constructorName)
      .map((error) => ({
        name: error?.name,
        code: error?.code,
        className: error?.className,
        constructorName: error?.constructorName,
        key: error?.key,
      }));
    if (extraInfoErrors?.length) {
      oldConsoleError(
        '********* ERROR EXTRA INFO *********',
        ...extraInfoErrors,
      );
    }
    oldConsoleError(...errors);
  };
  // @ts-ignore
  console.error.$isIntercepted = true;
}

export const errorsIntlFormatter: {
  formatMessage?: (
    descriptor: MessageDescriptor,
    values?: Record<string, any>,
  ) => string | undefined;
} = {
  formatMessage: undefined,
};

export function getDeviceErrorPayloadMessage(
  payload: IOneKeyHardwareErrorPayload,
) {
  return payload.error || payload.message || '';
}

export function normalizeErrorProps(
  props?: IOneKeyError | string,
  config?: {
    defaultMessage?: string | ETranslations;
    defaultKey?: ETranslations | ETranslationsMock;
    defaultAutoToast?: boolean;
    alwaysAppendDefaultMessage?: boolean;
  },
): IOneKeyError {
  // props.message
  let msg: string | undefined = isString(props) ? props : props?.message;

  // i18n message
  const key =
    (isString(props) ? undefined : props?.key) ||
    config?.defaultKey ||
    undefined;

  if (key === ETranslations.auth_error_passcode_incorrect) {
    // console.log('IncorrectPasswordI18nKey before', key, msg);
  }

  if (!msg && key && appLocale.intl.formatMessage && !platformEnv.isJest) {
    msg = appLocale.intl.formatMessage(
      { id: key },
      (props as IOneKeyError)?.info,
    );
    if (key === ETranslations.auth_error_passcode_incorrect) {
      // console.log('IncorrectPasswordI18nKey', key, msg);
    }
    if (msg === key) {
      msg = [config?.defaultMessage, key].filter(Boolean).join(' ');
    }
  }

  // device error message
  if (!msg && isObject(props) && props.payload) {
    msg = getDeviceErrorPayloadMessage(props.payload);
  }

  // fallback to default message
  if (!msg && config?.defaultMessage) {
    msg = config?.defaultMessage;
  }

  msg = msg || '';

  if (config?.alwaysAppendDefaultMessage) {
    if (config?.defaultMessage) {
      msg = `${msg} > ${config?.defaultMessage}`;
    }
  }

  return {
    ...(isString(props) ? {} : props),
    message: msg,
    key,
    autoToast: (props as IOneKeyError)?.autoToast ?? config?.defaultAutoToast,
    requestId: (props as IOneKeyError)?.requestId,
  };
}

function autoPrintErrorIgnore(error: unknown | undefined) {
  const e = error as IOneKeyError | undefined;
  if (e) {
    // disable autoLogger Error in DEV
    e.$$autoPrintErrorIgnore = true;
  }
}

function isErrorByClassName({
  error,
  className,
}: {
  error: unknown;
  className: EOneKeyErrorClassNames | EOneKeyErrorClassNames[];
}): boolean {
  const classNames: EOneKeyErrorClassNames[] = (
    [] as EOneKeyErrorClassNames[]
  ).concat(className);
  const errorClassName = (error as IOneKeyError)?.className;
  return Boolean(errorClassName && classNames.includes(errorClassName));
}

function getCurrentCallStackV1() {
  try {
    // eslint-disable-next-line no-restricted-syntax, onekey/no-raw-error -- intentional: capturing raw stack trace
    throw new Error();
  } catch (e) {
    autoPrintErrorIgnore(e);
    return (e as IOneKeyError)?.stack;
  }
}

function getCurrentCallStack() {
  // eslint-disable-next-line no-restricted-syntax, onekey/no-raw-error -- intentional: capturing raw stack trace
  const e = new Error();
  const stack = e.stack;
  return stack;
}

function logCurrentCallStack(name?: string) {
  if (process.env.NODE_ENV !== 'production') {
    if (
      console &&
      console.groupCollapsed &&
      console.groupEnd &&
      console.trace
    ) {
      console.groupCollapsed(`[${name || ''}] logCurrentCallStack ↓↓↓ `);
      console.trace();
      console.log(getCurrentCallStack());
      console.log(getCurrentCallStackV1());
      console.groupEnd();
    }
  }
}

/**
 * Detects an axios request cancellation, including cancel errors that crossed
 * the main <-> background RPC boundary. Those are rebuilt as plain Errors on
 * the receiving runtime, so `instanceof CanceledError` / `axios.isCancel`
 * miss them; only the serialized `name` / `code` survive.
 */
export function isRequestCanceledError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const e = error as { name?: string; code?: string; __CANCEL__?: boolean };
  return (
    e.__CANCEL__ === true ||
    e.name === 'CanceledError' ||
    e.code === 'ERR_CANCELED'
  );
}

// Names an error by its class, its code and the key of its text, never by its
// message.
export function getErrorLabel(error: unknown): string {
  const { className, name, code, key } = (error ?? {}) as Partial<IOneKeyError>;
  return (
    [className || name, code, key]
      .map((part) => String(part ?? ''))
      .filter((part) => /^[\w.-]{1,80}$/.test(part))
      .join(':') || typeof error
  );
}

// WalletConnect's own code for "User rejected."
const WALLET_CONNECT_USER_REJECTED_CODE = 5000;

// An external wallet declined to sign (EIP-1193's userRejectedRequest or
// WalletConnect's rejection): it sent nothing.
export function isExternalWalletRejection(error: unknown): boolean {
  const code = (error as IOneKeyError | undefined)?.code;
  return (
    code === errorCodes.provider.userRejectedRequest ||
    code === WALLET_CONNECT_USER_REJECTED_CODE
  );
}

function isDeviceSignCancellationCode(code: unknown) {
  return (
    code === HardwareErrorCode.ActionCancelled ||
    code === ThirdPartyHwErrorCode.UserRejected
  );
}

// The user closed the password prompt or cancelled on the hardware device.
// Mirrors deviceErrorUtils.isHardwareErrorByCode, which imports this module.
export function isLocalSignCancellation(error: unknown): boolean {
  const e = error as IOneKeyError | undefined;
  if (!e || typeof e !== 'object') return false;
  if (
    e.className === EOneKeyErrorClassNames.PasswordPromptDialogCancel ||
    e.className === EOneKeyErrorClassNames.HardwareUserCancelFromOutside
  )
    return true;
  const isHardwareError =
    e.$isHardwareError === true ||
    e.className === EOneKeyErrorClassNames.OneKeyHardwareError ||
    e.className === EOneKeyErrorClassNames.UnknownHardwareError;
  return (
    isHardwareError &&
    (isDeviceSignCancellationCode(e.code) ||
      isDeviceSignCancellationCode(e.payload?.code))
  );
}

// The user turned the signature down in a wallet: nothing was sent, and no
// error should be shown for it.
export function isWalletSignRejection(error: unknown): boolean {
  return isExternalWalletRejection(error) || isLocalSignCancellation(error);
}

const errorUtils = {
  autoPrintErrorIgnore,
  isRequestCanceledError,
  getErrorLabel,
  isExternalWalletRejection,
  isLocalSignCancellation,
  isWalletSignRejection,
  normalizeErrorProps,
  safeConsoleLogError,
  toPlainErrorObject,
  interceptConsoleErrorWithExtraInfo,
  errorsIntlFormatter,
  getDeviceErrorPayloadMessage,
  isErrorByClassName,
  getCurrentCallStackV1,
  getCurrentCallStack,
  logCurrentCallStack,
};

appGlobals.$$errorUtils = errorUtils;

export default errorUtils;
