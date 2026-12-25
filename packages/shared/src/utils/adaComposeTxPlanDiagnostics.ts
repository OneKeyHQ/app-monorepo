const REMOTE_STACK_MAX = 1200;
const LOCAL_STACK_MAX = 500;
const ERROR_MESSAGE_MAX = 240;

export type IAdaAmountBucket =
  | '0'
  | '<1_ada'
  | '1_to_10_ada'
  | '10_to_100_ada'
  | '>=100_ada';

export type IAdaRemoteErrorDiagnostics = {
  remoteErrorName?: string;
  remoteErrorCode?: string | number;
  remoteStack?: string;
};

export type IAdaComposeTxPlanFailedLog = {
  isMaxSend: boolean;
  useSdkSetMax: boolean;
  isNativeTransfer: boolean;
  totalLovelaceBucket: IAdaAmountBucket;
  utxoCount: number;
  nativeAssetUtxoCount: number;
  distinctAssetCount: number;
  hasNonNumericOutputIndex: boolean;
  hasInvalidLovelaceQuantity: boolean;
  elapsedMs: number;
  errorName?: string;
  errorCode?: string | number;
  errorMessage?: string;
  remoteStack?: string;
  localStack?: string;
};

export type IAdaDiagnosticUtxoLike = {
  amount?: { unit?: string; quantity?: string }[];
  output_index?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Scrub Shelley/Byron addresses, extended keys, and >=56-char hex while keeping
// short asm.js frame names (`$1234`, `wasm2js_trap`).
export function sanitizeAdaDiagnosticText(
  value: string,
  maxLength: number,
): string {
  const scrubbed = value
    .replace(/\b(?:addr|stake)(?:_test)?1[0-9a-z]{20,}/gi, '[addr]')
    .replace(/\b(?:Ae2|DdzFF)[1-9A-HJ-NP-Za-km-z]{30,}\b/g, '[addr]')
    .replace(/\b(?:xpub|xprv|acct_xvk|acct_xsk)[0-9a-z]{20,}/gi, '[key]')
    .replace(/\b[0-9a-f]{56,}\b/gi, '[hex]');
  return scrubbed.length <= maxLength
    ? scrubbed
    : `${scrubbed.slice(0, maxLength)}...(truncated)`;
}

function sanitizeText(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.length > 0
    ? sanitizeAdaDiagnosticText(value, maxLength)
    : undefined;
}

function pickDiagnostics(
  source: Record<string, unknown> | undefined,
  nameKey: string,
  codeKey: string,
  stackKey: string,
): IAdaRemoteErrorDiagnostics {
  if (!source) return {};
  const remoteErrorName = sanitizeText(source[nameKey], 120);
  const rawCode = source[codeKey];
  const remoteErrorCode =
    typeof rawCode === 'number' ? rawCode : sanitizeText(rawCode, 120);
  const remoteStack = sanitizeText(source[stackKey], REMOTE_STACK_MAX);
  return {
    ...(remoteErrorName ? { remoteErrorName } : undefined),
    ...(remoteErrorCode !== undefined ? { remoteErrorCode } : undefined),
    ...(remoteStack ? { remoteStack } : undefined),
  };
}

export function extractAdaRemoteErrorDiagnostics(
  error: unknown,
): IAdaRemoteErrorDiagnostics | undefined {
  if (!isRecord(error)) return undefined;
  const payload = isRecord(error.payload) ? error.payload : undefined;
  const result: IAdaRemoteErrorDiagnostics = {
    ...pickDiagnostics(error, 'name', 'code', 'stack'),
    ...pickDiagnostics(
      payload,
      'remoteErrorName',
      'remoteErrorCode',
      'remoteStack',
    ),
  };
  return Object.keys(result).length > 0 ? result : undefined;
}

export function attachAdaRemoteErrorDiagnostics(error: unknown): unknown {
  try {
    const diagnostics = extractAdaRemoteErrorDiagnostics(error);
    if (!isRecord(error) || !diagnostics) return error;
    const existingPayload = isRecord(error.payload) ? error.payload : undefined;
    Object.assign(error, { payload: { ...existingPayload, ...diagnostics } });
  } catch {
    // Frozen/hostile error objects must pass through untouched.
  }
  return error;
}

function bucketLovelaceAmount(totalLovelace: bigint): IAdaAmountBucket {
  if (totalLovelace <= 0n) return '0';
  if (totalLovelace < 1_000_000n) return '<1_ada';
  if (totalLovelace < 10_000_000n) return '1_to_10_ada';
  if (totalLovelace < 100_000_000n) return '10_to_100_ada';
  return '>=100_ada';
}

export function summarizeAdaUtxosForDiagnostics(
  utxos: IAdaDiagnosticUtxoLike[],
) {
  let totalLovelace = 0n;
  let nativeAssetUtxoCount = 0;
  let hasNonNumericOutputIndex = false;
  let hasInvalidLovelaceQuantity = false;
  const assetUnits = new Set<string>();

  for (const utxo of utxos) {
    if (typeof utxo.output_index !== 'number') {
      hasNonNumericOutputIndex = true;
    }
    let hasNativeAsset = false;
    for (const item of Array.isArray(utxo.amount) ? utxo.amount : []) {
      if (item?.unit === 'lovelace') {
        if (typeof item.quantity === 'string' && /^\d+$/.test(item.quantity)) {
          totalLovelace += BigInt(item.quantity);
        } else {
          hasInvalidLovelaceQuantity = true;
        }
      } else if (typeof item?.unit === 'string' && item.unit.length > 0) {
        hasNativeAsset = true;
        assetUnits.add(item.unit);
      }
    }
    if (hasNativeAsset) {
      nativeAssetUtxoCount += 1;
    }
  }

  return {
    totalLovelaceBucket: bucketLovelaceAmount(totalLovelace),
    utxoCount: utxos.length,
    nativeAssetUtxoCount,
    distinctAssetCount: assetUnits.size,
    hasNonNumericOutputIndex,
    hasInvalidLovelaceQuantity,
  };
}

export function buildAdaComposeTxPlanFailureLog(params: {
  isMaxSend: boolean;
  useSdkSetMax: boolean;
  isNativeTransfer: boolean;
  utxos: IAdaDiagnosticUtxoLike[];
  elapsedMs: number;
  error: unknown;
}): IAdaComposeTxPlanFailedLog {
  const { error, elapsedMs } = params;
  const errRecord = isRecord(error) ? error : undefined;
  const diagnostics = extractAdaRemoteErrorDiagnostics(error);
  const hasPayloadRemoteStack =
    isRecord(errRecord?.payload) &&
    typeof errRecord.payload.remoteStack === 'string' &&
    errRecord.payload.remoteStack.length > 0;

  return {
    isMaxSend: params.isMaxSend,
    useSdkSetMax: params.useSdkSetMax,
    isNativeTransfer: params.isNativeTransfer,
    ...summarizeAdaUtxosForDiagnostics(params.utxos),
    elapsedMs: Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0,
    errorName: diagnostics?.remoteErrorName,
    errorCode: diagnostics?.remoteErrorCode,
    errorMessage: sanitizeText(
      typeof error === 'string' ? error : errRecord?.message,
      ERROR_MESSAGE_MAX,
    ),
    remoteStack: hasPayloadRemoteStack ? diagnostics?.remoteStack : undefined,
    localStack: sanitizeText(errRecord?.stack, LOCAL_STACK_MAX),
  };
}
