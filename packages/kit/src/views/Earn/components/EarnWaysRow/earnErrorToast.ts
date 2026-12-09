import { Toast } from '@onekeyhq/components';
import { OneKeyError } from '@onekeyhq/shared/src/errors';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';

// A OneKey error keeps its class name or the server's request id, also after
// it crosses from the background. Anything else is a bug or a library error
// whose raw message means nothing to the user.
function isOneKeyError(error: object): error is IOneKeyError {
  const err = error as IOneKeyError;
  return (
    error instanceof OneKeyError ||
    Boolean(err.className) ||
    Boolean(err.requestId)
  );
}

/**
 * Shows the failure of an action the user started through the global error
 * toast, which adds Support and Copy for a server error with a request id.
 * Generic callers get 5xx errors with autoToast off; the action owns its
 * failure, so it is forced on here. Any other error, and one that toast
 * would drop for having no message, gets a plain toast with `fallbackTitle`.
 */
export function showEarnErrorToast(error: unknown, fallbackTitle: string) {
  if (
    errorToastUtils.isUserCancelStyleError(error) ||
    errorToastUtils.wasAutoToastShown(error)
  )
    return;
  if (
    !error ||
    typeof error !== 'object' ||
    !isOneKeyError(error) ||
    typeof error.message !== 'string' ||
    !error.message.trim()
  ) {
    Toast.error({ title: fallbackTitle });
    return;
  }
  error.autoToast = true;
  errorToastUtils.showToastOfError(error);
}
