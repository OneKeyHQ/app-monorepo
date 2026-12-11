import { redactErrorMessageForLocalLog } from '../../utils/redactErrorMessage';

// What a failure is allowed to leave in the log: its class, its server code
// and its prose with account- and address-shaped values removed. Never the
// error object itself: a request error carries the request config, and with
// it the OneKey ID token header. The subsidy scene takes raw errors and
// reduces them here, so a caller cannot log more than this by mistake.
export type ISubsidyLogError = {
  errorName?: string;
  errorCode?: number | string;
  errorMessage?: string;
};

export function buildSubsidyLogError(
  error: unknown,
  { omitMessage = false }: { omitMessage?: boolean } = {},
): ISubsidyLogError {
  if (error === undefined || error === null) {
    return {};
  }
  const e = error as {
    name?: unknown;
    className?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const pickString = (value: unknown) =>
    typeof value === 'string' && value ? value : undefined;
  return {
    errorName: pickString(e.className) ?? pickString(e.name),
    errorCode:
      typeof e.code === 'number' || typeof e.code === 'string'
        ? e.code
        : undefined,
    errorMessage: omitMessage
      ? undefined
      : redactErrorMessageForLocalLog(pickString(e.message)),
  };
}
