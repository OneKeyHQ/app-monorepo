export const ADA_REMOTE_STACK_MAX_LENGTH = 1200;
export const ADA_LOCAL_STACK_MAX_LENGTH = 500;
export const ADA_ERROR_MESSAGE_MAX_LENGTH = 240;
export const ADA_UTXO_SHAPE_SAMPLE_LIMIT = 10;

export type IAdaRemoteErrorDiagnostics = {
  remoteErrorName?: string;
  remoteErrorCode?: string | number;
  remoteStack?: string;
};

export type IAdaUtxoShapeSummary = {
  lovelace: string;
  assetCount: number;
  hasDatumHash: boolean;
  outputIndexType: string;
};

export type IAdaComposeTxPlanFailedLog = {
  isMaxSend: boolean;
  isNativeTransfer: boolean;
  requestedAmount?: string;
  utxoCount: number;
  totalLovelace: string;
  minUtxoLovelace: string | null;
  maxUtxoLovelace: string | null;
  totalAssetKinds: number;
  datumHashUtxoCount: number;
  utxoShapes: IAdaUtxoShapeSummary[];
  elapsedMs: number;
  errorName?: string;
  errorCode?: string | number;
  errorMessage?: string;
  remoteStack?: string;
  localStack?: string;
};

export type IAdaDiagnosticUtxoLike = {
  amount?: { unit?: string; quantity?: string }[];
  datum_hash?: string | null;
  output_index?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Scrub Cardano addresses, extended keys, and long hex identifiers (tx hashes,
 * policy IDs, raw tx bytes) while keeping short asm.js frame names such as
 * `$1234` and `wasm2js_trap`.
 */
export function sanitizeAdaDiagnosticText(
  value: string,
  maxLength: number,
): string {
  const scrubbed = value
    .replace(/\b(?:addr|stake)(?:_test)?1[0-9a-z]{20,}/gi, '[addr]')
    .replace(/\b(?:xpub|xprv|acct_xvk|acct_xsk)[0-9a-z]{20,}/gi, '[key]')
    .replace(/\b[0-9a-f]{56,}\b/gi, '[hex]');

  if (scrubbed.length <= maxLength) {
    return scrubbed;
  }
  return `${scrubbed.slice(0, maxLength)}...(truncated)`;
}

function readRemotePayload(
  value: unknown,
): IAdaRemoteErrorDiagnostics | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const result: IAdaRemoteErrorDiagnostics = {};
  if (
    typeof value.remoteErrorName === 'string' &&
    value.remoteErrorName.length > 0
  ) {
    result.remoteErrorName = sanitizeAdaDiagnosticText(
      value.remoteErrorName,
      120,
    );
  }
  if (
    typeof value.remoteErrorCode === 'string' ||
    typeof value.remoteErrorCode === 'number'
  ) {
    result.remoteErrorCode =
      typeof value.remoteErrorCode === 'string'
        ? sanitizeAdaDiagnosticText(value.remoteErrorCode, 120)
        : value.remoteErrorCode;
  }
  if (typeof value.remoteStack === 'string' && value.remoteStack.length > 0) {
    result.remoteStack = sanitizeAdaDiagnosticText(
      value.remoteStack,
      ADA_REMOTE_STACK_MAX_LENGTH,
    );
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Extract sanitized remote error diagnostics from either a pre-captured
 * `error.payload` or the raw error fields returned across the WebEmbed bridge.
 */
export function extractAdaRemoteErrorDiagnostics(
  error: unknown,
): IAdaRemoteErrorDiagnostics | undefined {
  if (!isRecord(error)) {
    return undefined;
  }
  const fromPayload = readRemotePayload(error.payload);
  const result: IAdaRemoteErrorDiagnostics = { ...fromPayload };

  if (!result.remoteErrorName && typeof error.name === 'string' && error.name) {
    result.remoteErrorName = sanitizeAdaDiagnosticText(error.name, 120);
  }
  if (
    result.remoteErrorCode === undefined &&
    (typeof error.code === 'string' || typeof error.code === 'number')
  ) {
    result.remoteErrorCode =
      typeof error.code === 'string'
        ? sanitizeAdaDiagnosticText(error.code, 120)
        : error.code;
  }
  if (!result.remoteStack && typeof error.stack === 'string' && error.stack) {
    result.remoteStack = sanitizeAdaDiagnosticText(
      error.stack,
      ADA_REMOTE_STACK_MAX_LENGTH,
    );
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Preserve raw WKWebView error diagnostics on `error.payload` without altering
 * the original error instance, `name`, `code`, `message`, or `stack`.
 * Both JsBridgeBase.toPlainError and buildBackgroundThreadErrorResponse
 * forward `payload` intact.
 */
export function attachAdaRemoteErrorDiagnostics(error: unknown): unknown {
  try {
    if (!isRecord(error)) {
      return error;
    }
    const diagnostics = extractAdaRemoteErrorDiagnostics(error);
    if (!diagnostics) {
      return error;
    }
    const existingPayload = isRecord(error.payload) ? error.payload : undefined;
    Object.assign(error, {
      payload: {
        ...existingPayload,
        ...diagnostics,
      },
    });
  } catch {
    // Frozen/hostile error objects must pass through untouched.
  }
  return error;
}

function parseLovelaceBigInt(quantity: unknown): bigint {
  if (typeof quantity !== 'string' || !/^\d+$/.test(quantity)) {
    return 0n;
  }
  try {
    return BigInt(quantity);
  } catch {
    return 0n;
  }
}

export function summarizeAdaUtxosForDiagnostics(
  utxos: IAdaDiagnosticUtxoLike[],
) {
  let totalLovelace = 0n;
  let minUtxoLovelace: bigint | null = null;
  let maxUtxoLovelace: bigint | null = null;
  let datumHashUtxoCount = 0;
  const assetUnits = new Set<string>();
  const utxoShapes: IAdaUtxoShapeSummary[] = [];

  for (let i = 0; i < utxos.length; i += 1) {
    const utxo = utxos[i];
    const amounts = Array.isArray(utxo.amount) ? utxo.amount : [];
    let lovelace = 0n;
    let assetCount = 0;

    for (const item of amounts) {
      if (item?.unit === 'lovelace') {
        lovelace += parseLovelaceBigInt(item.quantity);
      } else if (typeof item?.unit === 'string' && item.unit.length > 0) {
        assetCount += 1;
        assetUnits.add(item.unit);
      }
    }

    totalLovelace += lovelace;
    if (minUtxoLovelace === null || lovelace < minUtxoLovelace) {
      minUtxoLovelace = lovelace;
    }
    if (maxUtxoLovelace === null || lovelace > maxUtxoLovelace) {
      maxUtxoLovelace = lovelace;
    }

    const hasDatumHash =
      utxo.datum_hash !== null && utxo.datum_hash !== undefined;
    if (hasDatumHash) {
      datumHashUtxoCount += 1;
    }

    if (utxoShapes.length < ADA_UTXO_SHAPE_SAMPLE_LIMIT) {
      utxoShapes.push({
        lovelace: lovelace.toString(),
        assetCount,
        hasDatumHash,
        outputIndexType: typeof utxo.output_index,
      });
    }
  }

  return {
    utxoCount: utxos.length,
    totalLovelace: totalLovelace.toString(),
    minUtxoLovelace:
      minUtxoLovelace !== null ? minUtxoLovelace.toString() : null,
    maxUtxoLovelace:
      maxUtxoLovelace !== null ? maxUtxoLovelace.toString() : null,
    totalAssetKinds: assetUnits.size,
    datumHashUtxoCount,
    utxoShapes,
  };
}

export function buildAdaComposeTxPlanFailureLog(params: {
  isMaxSend: boolean;
  isNativeTransfer: boolean;
  requestedAmount?: string;
  utxos: IAdaDiagnosticUtxoLike[];
  elapsedMs: number;
  error: unknown;
}): IAdaComposeTxPlanFailedLog {
  const {
    isMaxSend,
    isNativeTransfer,
    requestedAmount,
    utxos,
    elapsedMs,
    error,
  } = params;
  const errRecord = isRecord(error) ? error : undefined;
  const remotePayload = readRemotePayload(errRecord?.payload);

  const safeRequestedAmount =
    typeof requestedAmount === 'string' &&
    /^\d+(?:\.\d+)?$/.test(requestedAmount)
      ? requestedAmount
      : undefined;

  const rawErrorName =
    remotePayload?.remoteErrorName ??
    (typeof errRecord?.name === 'string' ? errRecord.name : undefined);
  const rawErrorCode =
    remotePayload?.remoteErrorCode ??
    (typeof errRecord?.code === 'string' || typeof errRecord?.code === 'number'
      ? errRecord.code
      : undefined);
  let rawErrorMessage: string | undefined;
  if (typeof errRecord?.message === 'string') {
    rawErrorMessage = errRecord.message;
  } else if (typeof error === 'string') {
    rawErrorMessage = error;
  }
  const rawLocalStack =
    typeof errRecord?.stack === 'string' ? errRecord.stack : undefined;

  return {
    isMaxSend,
    isNativeTransfer,
    requestedAmount: safeRequestedAmount,
    ...summarizeAdaUtxosForDiagnostics(utxos),
    elapsedMs: Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0,
    errorName: rawErrorName
      ? sanitizeAdaDiagnosticText(rawErrorName, 120)
      : undefined,
    errorCode:
      typeof rawErrorCode === 'string'
        ? sanitizeAdaDiagnosticText(rawErrorCode, 120)
        : rawErrorCode,
    errorMessage: rawErrorMessage
      ? sanitizeAdaDiagnosticText(rawErrorMessage, ADA_ERROR_MESSAGE_MAX_LENGTH)
      : undefined,
    remoteStack: remotePayload?.remoteStack,
    localStack: rawLocalStack
      ? sanitizeAdaDiagnosticText(rawLocalStack, ADA_LOCAL_STACK_MAX_LENGTH)
      : undefined,
  };
}
