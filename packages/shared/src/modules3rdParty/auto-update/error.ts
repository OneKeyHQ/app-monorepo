import { Machine } from '../../appUpdate/formal/generated/UpdatePolicyDecisions';
import { OneKeyLocalError } from '../../errors';
import { UPDATE_ERROR_WIRE_PREFIX } from '../../errors/utils/electronIpcError';
import { ETranslations } from '../../locale';

export { UPDATE_ERROR_WIRE_PREFIX };

export enum EUpdateErrorCode {
  networkError = 'NETWORK_ERROR',
  timeout = 'TIMEOUT',
  httpError = 'HTTP_ERROR',
  packageMissing = 'PACKAGE_MISSING',
  storageError = 'STORAGE_ERROR',
  integrityFailed = 'INTEGRITY_FAILED',
  incompatible = 'INCOMPATIBLE',
  installFailed = 'INSTALL_FAILED',
  installLocation = 'INSTALL_LOCATION',
  cancelled = 'CANCELLED',
  unknown = 'UNKNOWN',
  invalidArgument = 'INVALID_ARGUMENT',
  securityRejected = 'SECURITY_REJECTED',
}

export type TUpdateErrorStep =
  | 'download'
  | 'downloadASC'
  | 'verifyASC'
  | 'verifyPackage'
  | 'install'
  | 'cleanup';

export interface IUpdateErrorDTO {
  code: EUpdateErrorCode;
  step: TUpdateErrorStep;
  httpStatus?: number;
}

const validCodes = new Set<string>(Object.values(EUpdateErrorCode));
const validSteps = new Set<string>([
  'download',
  'downloadASC',
  'verifyASC',
  'verifyPackage',
  'install',
  'cleanup',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeUpdateErrorDTO(
  value: unknown,
  step: TUpdateErrorStep,
): IUpdateErrorDTO {
  try {
    if (
      !isRecord(value) ||
      typeof value.code !== 'string' ||
      !validCodes.has(value.code)
    ) {
      return { code: EUpdateErrorCode.unknown, step };
    }
    if (typeof value.step !== 'string' || !validSteps.has(value.step)) {
      return { code: EUpdateErrorCode.unknown, step };
    }
    const code = value.code as EUpdateErrorCode;
    if (
      code === EUpdateErrorCode.httpError &&
      typeof value.httpStatus === 'number' &&
      Number.isInteger(value.httpStatus) &&
      value.httpStatus >= 100 &&
      value.httpStatus <= 599
    ) {
      return { code, step, httpStatus: value.httpStatus };
    }
    return { code, step };
  } catch {
    return { code: EUpdateErrorCode.unknown, step };
  }
}

export function decodeUpdateErrorWire(
  message: unknown,
  step: TUpdateErrorStep,
): IUpdateErrorDTO {
  if (
    typeof message !== 'string' ||
    !message.startsWith(UPDATE_ERROR_WIRE_PREFIX) ||
    message.length > 512
  ) {
    return { code: EUpdateErrorCode.unknown, step };
  }
  try {
    const payload: unknown = JSON.parse(
      message.slice(UPDATE_ERROR_WIRE_PREFIX.length),
    );
    if (!isRecord(payload) || payload.step !== step) {
      return { code: EUpdateErrorCode.unknown, step };
    }
    return normalizeUpdateErrorDTO(payload, step);
  } catch {
    return { code: EUpdateErrorCode.unknown, step };
  }
}

export function getUpdateError(
  error: unknown,
  step: TUpdateErrorStep,
): IUpdateErrorDTO {
  try {
    if (isRecord(error)) {
      const data = error.data;
      if (isRecord(data) && 'updateError' in data) {
        return normalizeUpdateErrorDTO(data.updateError, step);
      }
      const decoded = decodeUpdateErrorWire(error.message, step);
      if (decoded.code !== EUpdateErrorCode.unknown) return decoded;
      if (
        ['maxAttempts', 'deadline', 'urlDead'].includes(
          error.reason as string,
        ) &&
        error.downloadCause !== error
      ) {
        const cause = error.downloadCause;
        if (isRecord(cause)) {
          const causeData = cause.data;
          if (isRecord(causeData) && 'updateError' in causeData) {
            return normalizeUpdateErrorDTO(causeData.updateError, step);
          }
          return decodeUpdateErrorWire(cause.message, step);
        }
        return decodeUpdateErrorWire(cause, step);
      }
      return decoded;
    }
    return decodeUpdateErrorWire(error, step);
  } catch {
    return { code: EUpdateErrorCode.unknown, step };
  }
}

// Only normalize the open HTTP status domain. The policy assigns retry and renewal.
function httpFact(status?: number) {
  switch (status) {
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 408:
      return 'timeout';
    case 416:
      return 'range';
    case 429:
      return 'rate';
    case 501:
      return 'notImplemented';
    case 505:
      return 'unsupported';
    default:
      return status !== undefined &&
        Number.isInteger(status) &&
        status >= 500 &&
        status <= 599
        ? 'server'
        : 'ordinary';
  }
}

export function isRetryableUpdateError(dto: IUpdateErrorDTO): boolean {
  return Machine.rules.Retryable({
    code: dto.code,
    http: httpFact(dto.httpStatus),
  });
}

export function shouldRefreshUpdateUrl(dto: IUpdateErrorDTO): boolean {
  return Machine.rules.Expired({
    code: dto.code,
    http: httpFact(dto.httpStatus),
  });
}

export function getUpdateErrorI18nKey(
  dto: IUpdateErrorDTO,
): ETranslations | undefined {
  switch (dto.code) {
    case EUpdateErrorCode.cancelled:
      return undefined;
    case EUpdateErrorCode.networkError:
      return ETranslations.update_network_exception_check_connection;
    case EUpdateErrorCode.timeout:
      return ETranslations.update_download_timed_out_check_connection;
    case EUpdateErrorCode.httpError:
      return ETranslations.update_server_not_responding_try_later;
    case EUpdateErrorCode.packageMissing:
      return ETranslations.update_update_incomplete_package_missing_desc;
    case EUpdateErrorCode.integrityFailed:
      return dto.step === 'verifyASC'
        ? ETranslations.update_signature_verification_failed_alert_text
        : ETranslations.update_installation_not_safe_alert_text;
    case EUpdateErrorCode.securityRejected:
      return ETranslations.update_installation_not_safe_alert_text;
    default:
      return ETranslations.global_update_failed;
  }
}

export function createUpdateError(dto: IUpdateErrorDTO): OneKeyLocalError {
  const safe = normalizeUpdateErrorDTO(dto, dto.step);
  return new OneKeyLocalError({
    message: `${UPDATE_ERROR_WIRE_PREFIX}${JSON.stringify(safe)}`,
    data: { updateError: safe },
  });
}

export async function runUpdateOperation<T>(
  step: TUpdateErrorStep,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw createUpdateError(getUpdateError(error, step));
  }
}
