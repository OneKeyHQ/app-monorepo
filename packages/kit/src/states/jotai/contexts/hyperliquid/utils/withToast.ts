import { type IToastProps, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  isLocalSignCancellation,
  toPlainErrorObject,
} from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  extractHyperLiquidErrorMessage,
  hyperLiquidErrorResolver,
} from '@onekeyhq/shared/src/utils/hyperLiquidErrorResolver';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';

import { ERROR_MESSAGES, ERROR_PATTERNS, TOAST_CONFIGS } from './config';
import { EActionType, EErrorType } from './types';

const ERROR_LOCALIZATION_TIMEOUT_MS = 300;

export interface IWithToastOptions<T = unknown> {
  asyncFn: () => Promise<T>;
  actionType?: EActionType;
  args?: any[];
  shouldShowSuccess?: (result: T) => boolean;
}

function identifyError(errorMessage: string): EErrorType | null {
  for (const [errorType, keywords] of Object.entries(ERROR_PATTERNS)) {
    // Require all keywords to match (reduces false positives), case-insensitive
    const lowerMessage = errorMessage.toLowerCase();
    if (
      keywords.every((keyword) => lowerMessage.includes(keyword.toLowerCase()))
    ) {
      return errorType as EErrorType;
    }
  }
  return null;
}

function extractRawErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    return String(error.message);
  }
  return 'Unknown error occurred';
}

function extractErrorMessage(error: unknown): string {
  const hyperLiquidMessage = extractHyperLiquidErrorMessage(error);
  if (hyperLiquidMessage) return hyperLiquidMessage;

  return extractRawErrorMessage(error);
}

// For a log that must not hold the error's text: the message can quote what
// it failed on, and an HTTP error also carries its request and response.
export function formatErrorKind(error: unknown): string {
  const { name, className, code } = toPlainErrorObject(error);
  return stringUtils.stableStringify({ name, className, code });
}
async function resolveErrorToastTitle(
  error: unknown,
  errorMessage: string,
): Promise<string> {
  const rawErrorMessage = extractRawErrorMessage(error);
  const errorType =
    identifyError(errorMessage) ?? identifyError(rawErrorMessage);

  if (errorType) {
    switch (errorType) {
      case EErrorType.INVALID_AGENT: {
        defaultLogger.perp.agentLifeCycle.trackReason({
          reason: 'runtime_invalid_agent_error',
        });
        // The order may belong to a previous account. Never authorize on error.
        void backgroundApiProxy.serviceHyperliquid
          .checkPerpsAccountStatus({ refreshAgentOnly: true })
          .catch(() => {
            defaultLogger.perp.agentLifeCycle.trackReason({
              reason: 'runtime_invalid_agent_recovery_failed',
            });
          });
        break;
      }
      default:
        break;
    }
    return ERROR_MESSAGES[errorType]();
  }

  const rawResolved =
    rawErrorMessage !== errorMessage
      ? await hyperLiquidErrorResolver.resolveAsync(rawErrorMessage)
      : undefined;
  if (rawResolved?.i18nKey) {
    return rawResolved.localizedMessage;
  }
  const resolved = await hyperLiquidErrorResolver.resolveAsync(errorMessage);
  return resolved.localizedMessage || errorMessage;
}

export async function withToast<T>(options: IWithToastOptions<T>): Promise<T> {
  const { asyncFn, actionType, args } = options;
  if (!actionType) {
    return asyncFn();
  }
  const config = TOAST_CONFIGS[actionType];
  let loadingToast: ReturnType<typeof Toast.loading>;
  let loadingTimer: ReturnType<typeof setTimeout> | undefined;
  const showResult = (status: 'success' | 'error', props: IToastProps) => {
    if (loadingToast?.settle(status, props, { showAtFront: true })) {
      return;
    }
    loadingToast?.close();
    Toast[status](props);
  };

  if (config?.loading) {
    const loadingText =
      typeof config.loading === 'function'
        ? config.loading(...(args || []))
        : config.loading;

    loadingTimer = setTimeout(() => {
      loadingToast = Toast.loading({ title: loadingText, duration: Infinity });
    }, 300);
  }

  try {
    const result = await asyncFn();

    if (loadingTimer) clearTimeout(loadingTimer);
    if (options.shouldShowSuccess?.(result) === false) {
      loadingToast?.close();
      return result;
    }

    const successTitle =
      typeof config.successTitle === 'function'
        ? config.successTitle(...(args || []))
        : config.successTitle;

    let successMessage: string | undefined;
    if (config.successMessage) {
      successMessage =
        typeof config.successMessage === 'function'
          ? config.successMessage(...(args || []))
          : config.successMessage;
    }

    showResult('success', { title: successTitle, message: successMessage });

    return result;
  } catch (error) {
    if (loadingTimer) clearTimeout(loadingTimer);
    void Promise.resolve()
      .then(async () => {
        // The signing UI handles cancellation. Keep the rejection for the caller.
        if (isLocalSignCancellation(error)) {
          loadingToast?.close();
          return;
        }
        const fallbackTitle = extractErrorMessage(error);
        // This loading card owns the error. The background proxy checks autoToast shortly after rejection.
        if (
          (actionType === EActionType.SET_ACCOUNT_MODE ||
            actionType === EActionType.WITHDRAW) &&
          (error as { autoToast?: boolean } | undefined)?.autoToast
        ) {
          errorToastUtils.toastIfErrorDisable(error);
        }
        const title = await resolveBeforeTimeout(
          resolveErrorToastTitle(error, fallbackTitle),
          ERROR_LOCALIZATION_TIMEOUT_MS,
        );
        showResult('error', { title: title ?? fallbackTitle });
      })
      .catch(() => {
        loadingToast?.close();
        defaultLogger.perp.agentLifeCycle.trackReason({
          reason: 'runtime_handle_error_failed',
        });
      });
    throw error;
  }
}
