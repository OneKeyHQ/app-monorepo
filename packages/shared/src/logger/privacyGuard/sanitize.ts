import { toPlainErrorObject } from '../../errors/utils/errorUtils';

import { findWalletAddresses } from './detectAddresses';
import {
  containsGroupedKey,
  containsRecoveryPhrase,
  findKeys,
  findPhraseWords,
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

// A shorter text holds nothing below, unless it has a part of a URL that can
// hold a password.
const MIN_TEXT = 20;
const URL_PART = /:\/\/|[=%]/;
// A text that can be one part of a phrase split over several values: a few
// words, maybe numbered. 24 words have up to 215 characters.
const WORDS_ONLY = /^[\s\d.):#-]*[A-Za-z][A-Za-z\s]*$/;
const MAX_WORDS_TEXT = 300;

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
  // The texts are counted in the order they are read. `words` has every word
  // that can be part of a split phrase, with the number of its text, and
  // `phraseTexts` the numbers of the texts to mask because they are such parts.
  textCount: number;
  words: { word: string; text: number }[];
  phraseTexts: ReadonlySet<number>;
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
  // Keys first: of two kinds at one place, the first is shown.
  const spans = KEY_LENGTH_RUN.test(text) ? findKeys(text, context) : [];
  spans.push(...findUrlCredentials(text));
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
  if (text.length < MIN_TEXT && !URL_PART.test(text)) {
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

function addWords(text: string, state: IState) {
  if (text.length <= MAX_WORDS_TEXT && WORDS_ONLY.test(text)) {
    for (const word of text.match(/[A-Za-z]+/g) ?? []) {
      state.words.push({ word, text: state.textCount });
    }
  } else if (!/^[\d\s]*$/.test(text)) {
    // Any other text ends a run of words.
    state.words.push({ word: '', text: -1 });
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
  const findingCount = state.findings.length;
  const result: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (state.nodes > MAX_NODES) {
      result.push(OMITTED);
      break;
    }
    result.push(sanitizeValue(value[index], field, `${path}[${index}]`, state));
  }
  // A list of the words of one phrase is one finding.
  const phraseMask = mask(ELogPrivacyKind.recoveryPhrase);
  if (
    state.phraseTexts.size &&
    result.length > 1 &&
    result.every((item) => item === phraseMask)
  ) {
    state.findings.length = findingCount;
    state.findings.push({ field: path, kind: ELogPrivacyKind.recoveryPhrase });
    return phraseMask;
  }
  return result;
}

function sanitizeRecord(
  value: Record<string, unknown>,
  field: string | undefined,
  path: string,
  state: IState,
): Record<string, unknown> {
  const entries: [string, unknown][] = [];
  for (const key of Object.keys(value)) {
    if (state.nodes > MAX_NODES) {
      entries.push(['omitted', OMITTED]);
      break;
    }
    const safeKey = sanitizeText(key, field, `${path || 'log'} (a key)`, state);
    const itemPath = path ? `${path}.${safeKey}` : safeKey;
    entries.push([
      safeKey === key ? key : `${safeKey} ${entries.length + 1}`,
      sanitizeValue(value[key], key, itemPath, state),
    ]);
  }
  return Object.fromEntries(entries);
}

// An error is logged in two forms: the fields `stringifyFunc` and the console
// print, and its JSON inside another object. Both are checked. A local log gets
// an error again, which gives the same two forms.
function sanitizeError(
  error: Error,
  field: string | undefined,
  path: string,
  state: IState,
): unknown {
  const { stack, ...printed } = toPlainErrorObject(error) as Record<
    string,
    unknown
  >;
  const { cause, errors, toJSON } = error as {
    cause?: unknown;
    errors?: unknown;
    toJSON?: unknown;
  };
  const fields = sanitizeRecord(
    { ...printed, cause, errors },
    field,
    path,
    state,
  );
  // Its first line repeats the message.
  fields.stack =
    typeof stack === 'string'
      ? sanitizeText(stack, 'stack', `${path}.stack`, state)
      : undefined;
  const ownJson: unknown =
    typeof toJSON === 'function' ? toJSON.call(error) : error;
  const json =
    ownJson === error
      ? sanitizeRecord(
          error as unknown as Record<string, unknown>,
          field,
          path,
          state,
        )
      : sanitizeValue(ownJson, field, path, state);
  if (state.destination === 'server') {
    return json;
  }
  const copy = Object.create(Error.prototype) as object;
  const add = (values: object, enumerable: boolean) => {
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined && !Object.hasOwn(copy, key)) {
        Object.defineProperty(copy, key, {
          value: value as unknown,
          enumerable,
        });
      }
    }
  };
  if (ownJson === error) {
    add(json as object, true);
  } else {
    add({ toJSON: () => json }, false);
  }
  add(fields, false);
  return copy;
}

// The JSON of a Map or Set has no entries. Only the console shows them.
function sanitizeCollection(
  value: Map<unknown, unknown> | Set<unknown>,
  field: string | undefined,
  path: string,
  state: IState,
): unknown {
  if (state.destination === 'server') {
    return {};
  }
  const entries: unknown[][] = [];
  for (const entry of value as Iterable<unknown>) {
    if (state.nodes > MAX_NODES) {
      break;
    }
    const itemPath = `${path}[${entries.length}]`;
    const safeItems: unknown[] = [];
    for (const item of value instanceof Map ? (entry as unknown[]) : [entry]) {
      safeItems.push(sanitizeValue(item, field, itemPath, state));
    }
    entries.push(safeItems);
  }
  return value instanceof Map
    ? new Map(entries as [unknown, unknown][])
    : new Set(entries.map(([item]) => item));
}

// The result is always a copy. The original can read differently the next time:
// a getter or toJSON gives another value, or the caller changes the object
// before the request is written.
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
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (value instanceof Error) {
    return sanitizeError(value, field, path, state);
  }
  if (value instanceof Map || value instanceof Set) {
    return sanitizeCollection(value, field, path, state);
  }
  const { toJSON } = value as { toJSON?: unknown };
  if (typeof toJSON === 'function') {
    const json: unknown = toJSON.call(value);
    if (json !== value) {
      return sanitizeValue(json, field, path, state);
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
    state.textCount += 1;
    const findingCount = state.findings.length;
    const safe = sanitizeText(value, field, path, state);
    if (state.phraseTexts.has(state.textCount)) {
      state.findings.length = findingCount;
      state.findings.push({
        field: path,
        kind: ELogPrivacyKind.recoveryPhrase,
      });
      return mask(ELogPrivacyKind.recoveryPhrase);
    }
    // Text over the limit is left out, so its words are not read either.
    addWords(safe === OMITTED ? OMITTED : value, state);
    return safe;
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

// The texts that together hold a phrase: ['abandon', …], [{ index, word }, …].
function findPhraseTexts({ words }: IState): Set<number> {
  const found = new Set<number>();
  for (const index of findPhraseWords(words.map(({ word }) => word))) {
    if (words[index].text >= 0) {
      found.add(words[index].text);
    }
  }
  return found;
}

/**
 * Returns a copy of `payload` with every private value masked, and what was
 * found. Log the copy only. The input is never changed.
 */
export function sanitizeLogPayload<T extends unknown[] | object>(
  payload: T,
  {
    destination,
    event,
  }: { destination: ILogPrivacyDestination; event: string },
): { payload: T; findings: ILogPrivacyFinding[] } {
  const run = (phraseTexts: ReadonlySet<number>) => {
    const state: IState = {
      destination,
      event,
      findings: [],
      nodes: 0,
      textLength: 0,
      ancestors: [],
      textCount: 0,
      words: [],
      phraseTexts,
    };
    return { safe: sanitizeValue(payload, undefined, '', state), state };
  };
  let { safe, state } = run(new Set());
  const phraseTexts = findPhraseTexts(state);
  if (phraseTexts.size) {
    ({ safe, state } = run(phraseTexts));
    if (findPhraseTexts(state).size) {
      // A getter gave other texts the second time.
      safe = mask(ELogPrivacyKind.recoveryPhrase);
    }
  }
  if (typeof safe !== 'object' || safe === null) {
    // The payload as a whole was masked. Its type stays the same.
    safe = Array.isArray(payload) ? [safe] : { redacted: safe };
  }
  return { payload: safe as T, findings: state.findings };
}
