import { toPlainErrorObject } from '../../errors/utils/errorUtils';

import { findWalletAddresses } from './detectAddresses';
import {
  containsGroupedKey,
  containsRecoveryPhrase,
  findKeys,
  findUrlCredentials,
  getTextVariants,
} from './detectSecrets';
import { ELogPrivacyKind } from './types';

import type {
  ILogPrivacyDestination,
  ILogTextContext,
  ISensitiveSpan,
} from './types';

// What one log call may cost. What lies past a limit is left out of the log,
// never logged unchecked.
const MAX_DEPTH = 10;
const MAX_NODES = 3000;
const MAX_TOTAL_TEXT = 100_000;
const MAX_TEXT = 8000;
// Left out before the cut in a longer text, so that the part of a key or phrase
// that lies across the cut is not logged. A phrase has up to 220 characters.
const CUT_MARGIN = 1000;
const OMITTED = '[omitted: too large to check]';

// A shorter text holds nothing below, unless it is a URL with a user name. The
// shortest match is `?pwd=` and 16 characters.
const MIN_TEXT = 20;
// A list of single words can be a recovery phrase.
const MAX_WORD_ITEM = 80;

export type ILogPrivacyFinding = {
  // The path of the field: `order.error.message`.
  field: string;
  kind: ELogPrivacyKind;
};

type IState = {
  destination: ILogPrivacyDestination;
  event: string;
  findings: ILogPrivacyFinding[];
  nodes: number;
  textLength: number;
  ancestors: object[];
  wordItems: string[];
};

function mask(kind: ELogPrivacyKind): string {
  return `[redacted ${kind}]`;
}

function applySpans(text: string, spans: ISensitiveSpan[]): string {
  let result = '';
  let position = 0;
  for (const span of spans.toSorted((a, b) => a.start - b.start)) {
    if (span.start >= position) {
      result += text.slice(position, span.start) + mask(span.kind);
      position = span.end;
    } else if (span.end > position) {
      position = span.end;
    }
  }
  return result + text.slice(position);
}

// Ordinary text has no run of letters and digits this long.
const KEY_LENGTH_RUN = /[0-9A-Za-z]{50}/;

function findSpans(text: string, context: ILogTextContext): ISensitiveSpan[] {
  const spans = findUrlCredentials(text);
  if (KEY_LENGTH_RUN.test(text)) {
    spans.push(...findKeys(text, context));
  }
  if (context.destination === 'server') {
    spans.push(...findWalletAddresses(text, context));
  }
  return spans;
}

function sanitizeText(
  text: string,
  field: string | undefined,
  path: string,
  state: IState,
): string {
  if (text.length < MIN_TEXT && !text.includes('://')) {
    return text;
  }
  state.textLength += Math.min(text.length, MAX_TEXT);
  if (state.textLength > MAX_TOTAL_TEXT) {
    return OMITTED;
  }
  const isCut = text.length > MAX_TEXT;
  const checked = isCut ? text.slice(0, MAX_TEXT) : text;
  const context = { destination: state.destination, event: state.event, field };
  const maskAll = (kind: ELogPrivacyKind) => {
    state.findings.push({ field: path, kind });
    return mask(kind);
  };

  if (containsRecoveryPhrase(checked)) {
    return maskAll(ELogPrivacyKind.recoveryPhrase);
  }
  const spans = findSpans(checked, context);
  const masked = spans.length ? applySpans(checked, spans) : checked;
  if (containsGroupedKey(masked)) {
    return maskAll(ELogPrivacyKind.hexKey);
  }
  // Found only in another spelling of the text, so there is no exact part to
  // mask.
  for (const variant of getTextVariants(masked)) {
    if (containsRecoveryPhrase(variant)) {
      return maskAll(ELogPrivacyKind.recoveryPhrase);
    }
    const [span] = findSpans(variant, context);
    if (span) {
      return maskAll(span.kind);
    }
    if (containsGroupedKey(variant)) {
      return maskAll(ELogPrivacyKind.hexKey);
    }
  }
  for (const kind of new Set(spans.map((span) => span.kind))) {
    state.findings.push({ field: path, kind });
  }
  return isCut
    ? `${masked.slice(0, masked.length - CUT_MARGIN)}…[cut]`
    : masked;
}

function addWordItem(text: string, state: IState) {
  if (text.length <= MAX_WORD_ITEM && /^[\sA-Za-z]+$/.test(text)) {
    state.wordItems.push(text);
  } else if (!/^[\d\s]*$/.test(text)) {
    // Any other text ends a run of words. `x` is on no word list.
    state.wordItems.push('x');
  }
}

function isByteArray(value: unknown[]): boolean {
  return (
    (value.length === 32 || value.length === 64) &&
    value.every(
      (item) =>
        typeof item === 'number' &&
        Number.isInteger(item) &&
        item >= 0 &&
        item <= 255,
    )
  );
}

function sanitizeBytes(length: number, path: string, state: IState): string {
  if (length === 32 || length === 64) {
    state.findings.push({ field: path, kind: ELogPrivacyKind.bytes });
    return mask(ELogPrivacyKind.bytes);
  }
  return `[${length} bytes]`;
}

function sanitizeArray(
  value: unknown[],
  field: string | undefined,
  path: string,
  state: IState,
): unknown {
  if (isByteArray(value)) {
    return sanitizeBytes(value.length, path, state);
  }
  let result: unknown[] | undefined;
  for (let index = 0; index < value.length; index += 1) {
    if (state.nodes > MAX_NODES) {
      result = (result ?? value).slice(0, index);
      result.push(OMITTED);
      break;
    }
    const item = value[index];
    const next = sanitizeValue(item, field, `${path}[${index}]`, state);
    if (next !== item) {
      result ??= value.slice();
      result[index] = next;
    }
  }
  return result ?? value;
}

function sanitizeRecord(
  value: Record<string, unknown>,
  field: string | undefined,
  path: string,
  state: IState,
): unknown {
  const keys = Object.keys(value);
  const entries: [string, unknown][] = [];
  let isChanged = false;
  for (const key of keys) {
    if (state.nodes > MAX_NODES) {
      entries.push(['omitted', OMITTED]);
      isChanged = true;
      break;
    }
    const safeKey = sanitizeText(key, field, `${path || 'log'} (a key)`, state);
    const itemPath = path ? `${path}.${safeKey}` : safeKey;
    const item = value[key];
    const next = sanitizeValue(item, key, itemPath, state);
    isChanged ||= next !== item || safeKey !== key;
    entries.push([
      safeKey === key ? key : `${safeKey} ${entries.length + 1}`,
      next,
    ]);
  }
  return isChanged ? Object.fromEntries(entries) : value;
}

// An error is read twice, in the two forms it is logged in: the fields
// `stringifyFunc` prints, and the JSON of an error inside another object.
function sanitizeError(
  error: Error,
  field: string | undefined,
  path: string,
  state: IState,
): unknown {
  const { stack, ...fields } = toPlainErrorObject(error) as Record<
    string,
    unknown
  >;
  const { cause, errors, toJSON } = error as {
    cause?: unknown;
    errors?: unknown;
    toJSON?: unknown;
  };
  const printed = {
    ...fields,
    ...(cause === undefined ? undefined : { cause }),
    ...(errors === undefined ? undefined : { errors }),
  };
  const json: unknown =
    typeof toJSON === 'function'
      ? toJSON.call(error)
      : Object.fromEntries(Object.entries(error));

  const safePrinted = sanitizeRecord(printed, field, path, state);
  const safeJson =
    json === error ? json : sanitizeValue(json, field, path, state);
  // The first line of the stack repeats the message.
  const isStackSafe =
    typeof stack !== 'string' ||
    sanitizeText(stack, 'stack', `${path}.stack`, state) === stack;
  if (safePrinted === printed && safeJson === json && isStackSafe) {
    return error;
  }
  // A request body holds the JSON form only. Masking must not add to it.
  return state.destination === 'server' ? safeJson : safePrinted;
}

function sanitizeObject(
  value: object,
  field: string | undefined,
  path: string,
  state: IState,
): unknown {
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return sanitizeBytes(value.byteLength, path, state);
  }
  if (Array.isArray(value)) {
    return sanitizeArray(value, field, path, state);
  }
  if (value instanceof Date || value instanceof RegExp) {
    return value;
  }
  if (value instanceof Error) {
    return sanitizeError(value, field, path, state);
  }
  if (value instanceof Map || value instanceof Set) {
    const items = Array.from(value as Iterable<unknown>);
    const safe = sanitizeArray(items, field, path, state);
    return safe === items ? value : safe;
  }
  const { toJSON } = value as { toJSON?: unknown };
  if (typeof toJSON === 'function') {
    const json: unknown = toJSON.call(value);
    if (json !== value) {
      const safe = sanitizeValue(json, field, path, state);
      return safe === json ? value : safe;
    }
  }
  return sanitizeRecord(value as Record<string, unknown>, field, path, state);
}

function sanitizeValue(
  value: unknown,
  field: string | undefined,
  path: string,
  state: IState,
): unknown {
  state.nodes += 1;
  if (typeof value === 'string') {
    addWordItem(value, state);
    return sanitizeText(value, field, path, state);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  if (state.ancestors.includes(value)) {
    return '[circular]';
  }
  if (state.ancestors.length >= MAX_DEPTH) {
    return OMITTED;
  }
  state.ancestors.push(value);
  try {
    return sanitizeObject(value, field, path, state);
  } catch {
    // A getter, a proxy or toJSON threw.
    return '[omitted: unreadable]';
  } finally {
    state.ancestors.pop();
  }
}

// ---------------------------------------------------------------------------
// A phrase split over several values: ['abandon', …], [{ index, word }, …]
// ---------------------------------------------------------------------------

function holdsPhraseAcrossItems(value: unknown, state: IState): boolean {
  const ownState: IState = {
    ...state,
    findings: [],
    nodes: 0,
    textLength: 0,
    ancestors: [],
    wordItems: [],
  };
  sanitizeValue(value, undefined, '', ownState);
  return containsRecoveryPhrase(ownState.wordItems.join(' '));
}

// Masks the smallest list or object that holds the phrase.
function maskPhraseItems(value: unknown, path: string, state: IState): unknown {
  if (
    typeof value !== 'object' ||
    value === null ||
    !holdsPhraseAcrossItems(value, state)
  ) {
    return value;
  }
  const entries = Object.entries(value);
  const safeEntries = entries.map(([key, item]): [string, unknown] => [
    key,
    maskPhraseItems(item, path ? `${path}.${key}` : key, state),
  ]);
  if (safeEntries.some(([, item], index) => item !== entries[index][1])) {
    return Array.isArray(value)
      ? safeEntries.map(([, item]) => item)
      : Object.fromEntries(safeEntries);
  }
  state.findings.push({ field: path, kind: ELogPrivacyKind.recoveryPhrase });
  return mask(ELogPrivacyKind.recoveryPhrase);
}

/**
 * Returns `payload` with every private value masked, and what was found. The
 * same object comes back when there is nothing to mask. The input is never
 * changed.
 */
export function sanitizeLogPayload<T extends unknown[] | object>(
  payload: T,
  {
    destination,
    event,
  }: { destination: ILogPrivacyDestination; event: string },
): { payload: T; findings: ILogPrivacyFinding[] } {
  const state: IState = {
    destination,
    event,
    findings: [],
    nodes: 0,
    textLength: 0,
    ancestors: [],
    wordItems: [],
  };
  let safe = sanitizeValue(payload, undefined, '', state);
  if (containsRecoveryPhrase(state.wordItems.join(' '))) {
    safe = maskPhraseItems(safe, '', state);
  }
  if (typeof safe !== 'object' || safe === null) {
    // The payload as a whole was masked. Its type stays the same.
    safe = Array.isArray(payload) ? [safe] : { redacted: safe };
  }
  return { payload: safe as T, findings: state.findings };
}
