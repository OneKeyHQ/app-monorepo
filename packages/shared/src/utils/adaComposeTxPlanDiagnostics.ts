const REMOTE_STACK_MAX = 1200;
const LOCAL_STACK_MAX = 500;
const ERROR_MESSAGE_MAX = 240;
const UTXO_SHAPE_LIMIT = 10;

export type IAdaRemoteErrorDiagnostics = {
  remoteErrorName?: string;
  remoteErrorCode?: string | number;
  remoteStack?: string;
};

export type IAdaUtxoShapeSummary = {
  lovelace: string;
  assetCount: number;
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

export function summarizeAdaUtxosForDiagnostics(
  utxos: IAdaDiagnosticUtxoLike[],
) {
  let totalLovelace = 0n;
  let minUtxoLovelace: bigint | null = null;
  let maxUtxoLovelace: bigint | null = null;
  const assetUnits = new Set<string>();
  const utxoShapes: IAdaUtxoShapeSummary[] = [];

  for (const utxo of utxos) {
    let lovelace = 0n;
    let assetCount = 0;
    for (const item of Array.isArray(utxo.amount) ? utxo.amount : []) {
      if (item?.unit === 'lovelace') {
        if (typeof item.quantity === 'string' && /^\d+$/.test(item.quantity)) {
          lovelace += BigInt(item.quantity);
        }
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
    if (utxoShapes.length < UTXO_SHAPE_LIMIT) {
      utxoShapes.push({
        lovelace: lovelace.toString(),
        assetCount,
        outputIndexType: typeof utxo.output_index,
      });
    }
  }

  return {
    utxoCount: utxos.length,
    totalLovelace: totalLovelace.toString(),
    minUtxoLovelace: minUtxoLovelace?.toString() ?? null,
    maxUtxoLovelace: maxUtxoLovelace?.toString() ?? null,
    totalAssetKinds: assetUnits.size,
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
  const { error, elapsedMs, requestedAmount } = params;
  const errRecord = isRecord(error) ? error : undefined;
  const diagnostics = extractAdaRemoteErrorDiagnostics(error);
  const hasPayloadRemoteStack =
    isRecord(errRecord?.payload) &&
    typeof errRecord.payload.remoteStack === 'string' &&
    errRecord.payload.remoteStack.length > 0;

  return {
    isMaxSend: params.isMaxSend,
    isNativeTransfer: params.isNativeTransfer,
    requestedAmount:
      typeof requestedAmount === 'string' &&
      /^\d+(?:\.\d+)?$/.test(requestedAmount)
        ? requestedAmount
        : undefined,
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
