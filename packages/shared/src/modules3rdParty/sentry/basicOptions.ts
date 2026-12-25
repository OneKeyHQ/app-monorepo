import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import wordLists from 'bip39/src/wordlists/english.json';

import { PRIME_PURCHASE_COMPLETE_PATH } from '@onekeyhq/shared/src/consts/primeRouteConsts';
import { PROTOCOLS_SUPPORTED_TO_OPEN } from '@onekeyhq/shared/src/consts/urlProtocolConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import { checkPrivateKey } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

import { EOneKeyErrorClassNames } from '../../errors/types/errorTypes';
import {
  DESKTOP_API_UNTRUSTED_SENDER_MESSAGE,
  getDesktopIpcCallContext,
} from '../../errors/utils/electronIpcError';

import type { BrowserOptions, Stacktrace } from '@sentry/browser';

export { navigationIntegration } from './navigationIntegration';

// cspell:ignore Sanitizable

const lazyLoadWordSet = memoizee(() => new Set(wordLists));

// Minimum consecutive mnemonic words to trigger redaction (12-word mnemonic could partially leak)
const MIN_MNEMONIC_SEQUENCE_LENGTH = 3;

const redactMnemonicSequences = (text: string): string => {
  const wordSet = lazyLoadWordSet();
  const parts = text.split(/([\s,]+)/);
  let mnemonicPartIndexes: number[] = [];
  const flushMnemonicSequence = () => {
    if (mnemonicPartIndexes.length >= MIN_MNEMONIC_SEQUENCE_LENGTH) {
      for (const index of mnemonicPartIndexes) {
        parts[index] = parts[index].replace(/[A-Za-z]+/, '****');
      }
    }
    mnemonicPartIndexes = [];
  };
  for (let index = 0; index <= parts.length; index += 1) {
    const part = parts[index];
    if (part && !/^[\s,]+$/.test(part)) {
      if (/^[A-Za-z]+$/.test(part) && wordSet.has(part.toLowerCase())) {
        mnemonicPartIndexes.push(index);
      } else {
        flushMnemonicSequence();
      }
    }
  }
  flushMnemonicSequence();
  return parts.join('');
};

const checkAndRedactMnemonicWords = (words: string[]): string[] => {
  if (!Array.isArray(words) || words.length === 0) {
    return words;
  }
  return redactMnemonicSequences(words.join(' ')).split(' ');
};

// Maximum word length before redacting (long strings may contain sensitive data)
const MAX_WORD_LENGTH = 20;

const SENSITIVE_INLINE_PATTERNS: [RegExp, string][] = [
  [/(\bbearer\s+)[A-Za-z0-9._~+/-]+=*/giu, '$1****'],
  [
    /(["']?(?:password|passwd|passphrase|secret|token|authorization|cookie|session(?:id)?|api[-_]?key|private[-_]?key|mnemonic|seed(?:[-_ ]?phrase)?|recovery(?:[-_ ]?phrase)?|credential)["']?\s*[=:]\s*)[[{][\s\S]*/giu,
    '$1****',
  ],
  [
    /(["']?(?:password|passwd|passphrase|secret|token|authorization|cookie|session(?:id)?|api[-_]?key|private[-_]?key|mnemonic|seed(?:[-_ ]?phrase)?|recovery(?:[-_ ]?phrase)?|credential)["']?\s*[=:]\s*)"[^"]*"/giu,
    '$1"****"',
  ],
  [
    /(["']?(?:password|passwd|passphrase|secret|token|authorization|cookie|session(?:id)?|api[-_]?key|private[-_]?key|mnemonic|seed(?:[-_ ]?phrase)?|recovery(?:[-_ ]?phrase)?|credential)["']?\s*[=:]\s*)'[^']*'/giu,
    "$1'****'",
  ],
  [
    /(["']?(?:password|passwd|passphrase|secret|token|authorization|cookie|session(?:id)?|api[-_]?key|private[-_]?key|mnemonic|seed(?:[-_ ]?phrase)?|recovery(?:[-_ ]?phrase)?|credential)["']?\s*[=:]\s*)[^"'\s,;}]+/giu,
    '$1****',
  ],
  [/\b(?:https?|wss?):\/\/[^\s]+/giu, '****'],
  [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, '****'],
  [/\b0x[0-9a-f]{40,64}\b/giu, '****'],
  [/\b[0-9a-f]{64}\b/giu, '****'],
  [/\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/gu, '****'],
  [/\b[xyz](?:prv|pub)[1-9A-HJ-NP-Za-km-z]{107,108}\b/giu, '****'],
  [/\b(?:[a-z0-9]{1,20}1)[a-z0-9]{20,90}\b/giu, '****'],
  [/\b[1-9A-HJ-NP-Za-km-z]{32,128}\b/gu, '****'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/gu, '****'],
];

// Sanitize a single text string (check for private keys, long words, and mnemonics)
const sanitizeText = (text: string): string => {
  if (typeof text !== 'string' || !text) {
    return text;
  }
  let result = redactMnemonicSequences(text);
  for (const [pattern, replacement] of SENSITIVE_INLINE_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  const words = result.split(' ');
  // Check for private keys and long words
  for (let i = 0; i < words.length; i += 1) {
    if (checkPrivateKey(words[i])) {
      words[i] = '****';
    } else if (words[i].length > MAX_WORD_LENGTH) {
      // Redact words longer than MAX_WORD_LENGTH (may contain sensitive data like tokens, keys, etc.)
      words[i] = '***';
    }
  }
  // Check for mnemonic sequences
  return words.join(' ');
};

export interface ISentrySanitizableStackFrame {
  vars?: Record<string, unknown>;
  context_line?: string;
  pre_context?: string[];
  post_context?: string[];
}

export type ISentrySanitizableStacktrace = Stacktrace & {
  frames?: ISentrySanitizableStackFrame[];
};

export interface ISentrySanitizableEvent {
  exception?: {
    values?: {
      type?: string;
      value?: string;
      stacktrace?: ISentrySanitizableStacktrace;
    }[];
  };
  breadcrumbs?: {
    type?: string;
    category?: string;
    level?: string;
    message?: string;
    data?: Record<string, unknown>;
  }[];
}

export const sanitizeNavigationBreadcrumbsForLocalLog = (
  breadcrumbs?: ISentrySanitizableEvent['breadcrumbs'],
) =>
  (breadcrumbs ?? [])
    .filter((breadcrumb) => breadcrumb.category === 'navigation')
    .slice(-20)
    .map((breadcrumb) => ({
      category: 'navigation',
      ...(breadcrumb.message
        ? { message: sanitizeText(breadcrumb.message) }
        : {}),
      ...(typeof breadcrumb.data?.from === 'string'
        ? { from: sanitizeText(breadcrumb.data.from) }
        : {}),
      ...(typeof breadcrumb.data?.to === 'string'
        ? { to: sanitizeText(breadcrumb.data.to) }
        : {}),
    }));

// Web routes whose query carries user identifiers, e.g. the RevenueCat hosted
// checkout redirect appends ?app_user_id=<OneKey ID>.
const QUERY_REDACTED_NAVIGATION_PATHS = new Set([PRIME_PURCHASE_COMPLETE_PATH]);

function redactSensitiveNavigationUrl(url: unknown): unknown {
  if (typeof url !== 'string') {
    return url;
  }
  const [urlWithoutQuery] = url.split(/[?#]/);
  const path = urlWithoutQuery
    .replace(/^[a-z][a-z\d+.-]*:\/\/[^/]+/i, '')
    .replace(/\/+$/, '');
  return QUERY_REDACTED_NAVIGATION_PATHS.has(path) ? urlWithoutQuery : url;
}

export const sanitizeSensitiveNavigationBreadcrumb = <
  T extends { category?: string; data?: Record<string, unknown> },
>(
  breadcrumb: T,
): T => {
  if (breadcrumb.category !== 'navigation' || !breadcrumb.data) {
    return breadcrumb;
  }
  return {
    ...breadcrumb,
    data: {
      ...breadcrumb.data,
      from: redactSensitiveNavigationUrl(breadcrumb.data.from),
      to: redactSensitiveNavigationUrl(breadcrumb.data.to),
    },
  };
};

// Request breadcrumbs keep the request URL, and other breadcrumbs can keep the
// address of a web page, such as a page opened in the desktop Discovery
// browser. Its query can hold what the user typed into a search field (a
// pasted recovery phrase or private key), a wallet address and xpub or a
// transaction ID, its path can hold an address or an ID, and finer rules for
// single parameters kept missing another encoding or scheme. As in the request
// log, such a URL keeps only its scheme, host and port, and on the OneKey API
// the first three parts of its path. The app's own pages (app:///, file:,
// extension pages, relative routes and route names) stay as they are. A query
// or fragment kept in a field of its own beside the URL, as Node's fetch in the
// desktop main process records them, is dropped from every breadcrumb.
const REQUEST_BREADCRUMB_CATEGORIES = new Set(['xhr', 'fetch', 'electron.net']);
const BREADCRUMB_URL_FIELDS = ['url', 'from', 'to'] as const;
const BREADCRUMB_URL_PART_FIELDS = new Set(['http.query', 'http.fragment']);
// The schemes of a page a Discovery tab or webview can be at (blob: and about:
// among them), so a scheme added to PROTOCOLS_SUPPORTED_TO_OPEN is covered too.
const WEB_PAGE_URL_PROTOCOLS = new Set<string>([
  'http:',
  'https:',
  ...PROTOCOLS_SUPPORTED_TO_OPEN,
]);

const isWebPageUrl = (value: string) => {
  const protocol = uriUtils.safeParseURL(value)?.protocol;
  return protocol !== undefined && WEB_PAGE_URL_PROTOCOLS.has(protocol);
};

export const sanitizeBreadcrumbUrls = <
  T extends {
    type?: string;
    category?: string;
    data?: Record<string, unknown>;
  },
>(
  breadcrumb: T,
): T => {
  const { data } = breadcrumb;
  if (!data) {
    return breadcrumb;
  }
  const isRequest =
    breadcrumb.type === 'http' ||
    REQUEST_BREADCRUMB_CATEGORIES.has(breadcrumb.category ?? '');
  let sanitizedData: Record<string, unknown> | undefined;
  for (const field of BREADCRUMB_URL_FIELDS) {
    const value = data[field];
    if (
      typeof value === 'string' &&
      ((isRequest && field === 'url') || isWebPageUrl(value))
    ) {
      const sanitizedValue = uriUtils.sanitizeUrlForRequestLog(value);
      if (sanitizedValue !== value) {
        sanitizedData = { ...(sanitizedData ?? data), [field]: sanitizedValue };
      }
    }
  }
  if (Object.keys(data).some((key) => BREADCRUMB_URL_PART_FIELDS.has(key))) {
    sanitizedData = Object.fromEntries(
      Object.entries(sanitizedData ?? data).filter(
        ([key]) => !BREADCRUMB_URL_PART_FIELDS.has(key),
      ),
    );
  }
  return sanitizedData ? { ...breadcrumb, data: sanitizedData } : breadcrumb;
};

// A token selector's lookup by contract address sends 32-byte hex as the
// contract address of this request, and such text may be a private key.
export const TOKEN_DETAIL_REQUEST_PATH = '/swap/v1/token/detail';
const HEX_64_CONTRACT_ADDRESS_PARAM =
  /((?:^|[?&])contractAddress=)(?:0x)?[0-9a-f]{64}(?=[&#]|$)/giu;

export const sanitizeSensitiveHttpBreadcrumb = <
  T extends { category?: string; data?: Record<string, unknown> },
>(
  breadcrumb: T,
): T => {
  const { data } = breadcrumb;
  if (
    typeof data?.url !== 'string' ||
    !data.url.includes(TOKEN_DETAIL_REQUEST_PATH)
  ) {
    return breadcrumb;
  }
  // The query is part of the URL, or a field of its own beside it.
  return {
    ...breadcrumb,
    data: Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key,
        typeof value === 'string'
          ? value.replace(HEX_64_CONTRACT_ADDRESS_PARAM, '$1****')
          : value,
      ]),
    ),
  };
};

export type ISentrySanitizationErrorHandler = (
  errorMessage: string,
  stacktrace?: ISentrySanitizableStacktrace,
) => void;

// Sanitize stacktrace frames (local variables may contain sensitive data)
const sanitizeStacktrace = (
  stacktrace?: ISentrySanitizableStacktrace,
): void => {
  if (!stacktrace?.frames) {
    return;
  }
  for (const frame of stacktrace.frames) {
    // Sanitize local variables captured in stack frames
    if (frame.vars) {
      for (const key of Object.keys(frame.vars)) {
        const value = frame.vars[key];
        if (typeof value === 'string') {
          frame.vars[key] = sanitizeText(value);
        } else if (typeof value === 'object' && value !== null) {
          // For objects, convert to string and sanitize
          try {
            const jsonStr = JSON.stringify(value);
            const sanitized = sanitizeText(jsonStr);
            if (sanitized !== jsonStr) {
              frame.vars[key] = '[REDACTED]';
            }
          } catch {
            // Keep original if can't stringify
          }
        }
      }
    }
    // Sanitize context lines if present
    if (frame.context_line) {
      frame.context_line = sanitizeText(frame.context_line);
    }
    if (Array.isArray(frame.pre_context)) {
      frame.pre_context = frame.pre_context.map(sanitizeText);
    }
    if (Array.isArray(frame.post_context)) {
      frame.post_context = frame.post_context.map(sanitizeText);
    }
  }
};

export const SENTRY_IPC = 'sentry-ipc://';

export const buildSentryReleaseName = () =>
  `${process.env.VERSION ?? ''} (${process.env.BUILD_NUMBER ?? ''})`;

const FILTERED_ERROR_TYPES = new Set([
  'AxiosError',
  'HTTPClientError',
  'SniRequestCancelledError',
  EOneKeyErrorClassNames.OneKeyError,
  EOneKeyErrorClassNames.OneKeyLocalError,
  EOneKeyErrorClassNames.OneKeyHardwareError,
  EOneKeyErrorClassNames.OneKeyAppError,
  EOneKeyErrorClassNames.OneKeyServerApiError,
  EOneKeyErrorClassNames.OneKeyErrorNotImplemented,
  EOneKeyErrorClassNames.OneKeyErrorAirGapStandardWalletRequiredWhenCreateHiddenWallet,
  EOneKeyErrorClassNames.OneKeyErrorAirGapAccountNotFound,
  EOneKeyErrorClassNames.OneKeyErrorScanQrCodeCancel,
  EOneKeyErrorClassNames.VaultKeyringNotDefinedError,
  EOneKeyErrorClassNames.PasswordPromptDialogCancel,
  EOneKeyErrorClassNames.PrimeLoginDialogCancelError,
  EOneKeyErrorClassNames.FirmwareUpdateExit,
  EOneKeyErrorClassNames.FirmwareUpdateTasksClear,
]);

const USER_REJECTED_REQUEST = 'User rejected the request.';
const PURCHASE_CANCELLED = 'Purchase was cancelled.';
const TRAY_IPC_REJECTION =
  /^DESKTOP_API_CALL not available in tray renderer: [A-Za-z][A-Za-z0-9_]*\.[A-Za-z][A-Za-z0-9_]*$/;
const EXTENSION_VIEW_TRANSITION_CANCELLATIONS = new Set([
  'AbortError: Transition was skipped',
  'AbortError: Transition was skipped. New ViewTransition started',
  'InvalidStateError: Transition was aborted because of invalid state',
  'InvalidStateError: Transition was aborted because of invalid state. Document hidden',
]);

function isExpectedCancellation(error: {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  errorCode?: unknown;
  data?: unknown;
}): boolean {
  const { name, message, code, errorCode, data } = error;
  if (
    name === 'HardwareError' &&
    errorCode === HardwareErrorCode.PollingStop &&
    message === 'Polling stop'
  ) {
    return true;
  }
  if (message === PURCHASE_CANCELLED) return true;
  if (
    name === 'ImageCropPickerError' &&
    (code === 'E_PICKER_CANCELLED' ||
      (code === undefined && message === 'User cancelled image selection'))
  ) {
    return true;
  }
  if (
    data &&
    typeof data === 'object' &&
    'revenueCat' in data &&
    data.revenueCat === true &&
    'userCancelled' in data &&
    data.userCancelled === true
  ) {
    return true;
  }
  if (code === 4001) {
    return (
      message === USER_REJECTED_REQUEST ||
      message === 'User Reject' ||
      message === 'Reject Session'
    );
  }
  if (code === 5000) {
    return (
      message === 'User rejected.' ||
      message === 'User rejected. User rejected the request.'
    );
  }
  if (
    message === 'Proposal expired' &&
    (code === 0 || (code === undefined && name === 'Error'))
  ) {
    return true;
  }
  return (
    code === undefined &&
    ((message === USER_REJECTED_REQUEST &&
      (name === 'Error' ||
        name === 'BackgroundThreadError' ||
        name === 'UserRejectedRequestError')) ||
      (message === 'User Reject' && name === 'BackgroundThreadError') ||
      (name === 'Error' &&
        (message === 'User canceled' || message === 'User cancelled')))
  );
}

function shouldDropExpectedCancellation(
  event: ISentrySanitizableEvent,
  originalException: unknown,
): boolean {
  if (originalException && typeof originalException === 'object') {
    const original = originalException as Parameters<
      typeof isExpectedCancellation
    >[0];
    if (isExpectedCancellation(original)) return true;
    // Keep a real error even if its cause was a cancellation.
    if (
      original.code !== undefined ||
      original.errorCode !== undefined ||
      typeof original.message === 'string'
    ) {
      return false;
    }
  }
  const primary = event.exception?.values?.at(-1);
  return isExpectedCancellation({
    name: primary?.type,
    message: primary?.value,
  });
}

const isFilteredOriginalException = (originalException: unknown): boolean => {
  let current: unknown = originalException;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current !== 'object') {
      break;
    }
    const candidate = current as {
      className?: unknown;
      name?: unknown;
      code?: unknown;
      cause?: unknown;
    };
    if (
      (typeof candidate.className === 'string' &&
        FILTERED_ERROR_TYPES.has(candidate.className)) ||
      (typeof candidate.name === 'string' &&
        FILTERED_ERROR_TYPES.has(candidate.name)) ||
      candidate.code === 'SNI_CANCELLED'
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
};

const FILTER_ERROR_VALUES = new Set([
  'AbortError: AbortError',
  'cancel timeout',
]);

const isFilterErrorAndSkipSentry = (error?: {
  type?: string | undefined;
  value?: string | undefined;
}) => {
  if (!error) {
    return false;
  }
  if (error.type && FILTERED_ERROR_TYPES.has(error.type)) {
    return true;
  }
  if (
    error.type === 'CanceledError' &&
    error.value === 'Home token request superseded'
  ) {
    return true;
  }

  // Desktop-specific error filters (grouped to avoid redundant platform checks)
  if (platformEnv.isDesktop && error.value) {
    // Filter CustomElementRegistry error
    if (
      error.value.includes(
        `Failed to execute 'define' on 'CustomElementRegistry'`,
      )
    ) {
      return true;
    }
    // Filter Electron webview connection closed error (network interruption during webview loading)
    // Check shorter string first for better performance
    if (
      error.value.includes('ERR_CONNECTION_CLOSED') &&
      error.value.includes('GUEST_VIEW_MANAGER_CALL')
    ) {
      return true;
    }
  }

  if (
    error.type === 'Error' &&
    error.value &&
    FILTER_ERROR_VALUES.has(error.value)
  ) {
    return true;
  }

  return false;
};

export const sanitizeSentryEvent = <T extends ISentrySanitizableEvent>(
  event: T,
  onError: ISentrySanitizationErrorHandler,
  hint?: { originalException?: unknown },
): T | null => {
  const expectedCancellation = shouldDropExpectedCancellation(
    event,
    hint?.originalException,
  );
  // WebEmbed forwards errors to its host in onError.
  if (expectedCancellation && platformEnv.isWebEmbed) return null;

  // Sentry prepends causes and keeps the primary exception last.
  const primary = event.exception?.values?.at(-1);
  const expectedTrayRejection =
    platformEnv.isDesktop &&
    primary?.type === 'Error' &&
    typeof primary.value === 'string' &&
    TRAY_IPC_REJECTION.test(primary.value);
  const expectedExtensionTransitionCancellation =
    platformEnv.isExtension &&
    primary?.type === 'Error' &&
    typeof primary.value === 'string' &&
    EXTENSION_VIEW_TRANSITION_CANCELLATIONS.has(primary.value);
  const shouldSkipSentry =
    expectedCancellation ||
    expectedTrayRejection ||
    expectedExtensionTransitionCancellation ||
    isFilteredOriginalException(hint?.originalException);
  if (Array.isArray(event.exception?.values)) {
    for (let index = 0; index < event.exception.values.length; index += 1) {
      const exceptionValue = event.exception.values[index];
      const { type: originalType, value: originalValue } = exceptionValue;
      try {
        sanitizeStacktrace(exceptionValue.stacktrace);
        // Sanitize error message
        if (exceptionValue.value) {
          const newErrorText = sanitizeText(exceptionValue.value);
          // Save error message locally
          onError(newErrorText, exceptionValue.stacktrace);
          exceptionValue.value = newErrorText;
        }
        // WebEmbed forwards exceptions to the host through onError; do not also
        // send them directly to Sentry from the embedded runtime.
        // TODO: Remove the WebEmbed Sentry runtime dependency. Replace it with
        // a small global error/unhandled rejection bridge that sanitizes and
        // forwards errors through postMessage, then remove the WebEmbed Sentry
        // entry and its vendor-transpilation allowlist.
        if (platformEnv.isWebEmbed) {
          return null;
        }
        // Sanitize stacktrace (local variables, context lines)
        if (
          isFilterErrorAndSkipSentry({
            type: originalType,
            value: originalValue,
          })
        ) {
          return null;
        }
      } catch {
        // Do nothing
      }
    }
  }
  if (shouldSkipSentry) {
    return null;
  }
  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs
      // Filter out duplicate error messages and Lightning invoice decode URLs
      .filter(
        (e) =>
          e.category !== 'sentry.event' &&
          e.level !== 'error' &&
          !/\/invoices\/decode\//i.test(
            `${String(e.data?.url ?? '')} ${e.message ?? ''}`,
          ),
      )
      .map(sanitizeBreadcrumbUrls);
  }
  return event;
};

const MAS_IPC_REPORT_INTERVAL_MS = 60_000;
const MAX_MAS_IPC_REPORT_KEYS = 128;

export const buildBasicOptions = ({
  onError,
}: {
  onError: ISentrySanitizationErrorHandler;
}) => {
  const lastMasIpcReport = new Map<string, number>();
  return {
    enabled: true,
    sendDefaultPii: false,
    maxBreadcrumbs: 100,
    // Performance tracing/profiling disabled: in the long-lived renderer the
    // browser/idle-span tracing leaks unboundedly (heap snapshots show ~300K
    // retained SentryNonRecordingSpan pinning React fibers; renderer RSS climbs
    // ~240MB/h with no plateau). Error reporting + breadcrumbs are unaffected.
    // The tracing integrations are also removed from buildIntegrations below;
    // zeroing the sample rate alone does NOT stop span creation.
    tracesSampleRate: 0,
    profilesSampleRate: 0,
    beforeSend: (event, hint) => {
      const primary = event.exception?.values?.at(-1);
      const isMasGateRejection =
        platformEnv.isMas &&
        primary?.type === 'UnwrappedIpcError' &&
        primary.value === DESKTOP_API_UNTRUSTED_SENDER_MESSAGE;
      const sanitized = sanitizeSentryEvent(event, onError, hint);
      if (!sanitized || !isMasGateRejection) return sanitized;

      // Keep the first rejection per method so main-window regressions are visible.
      const call = getDesktopIpcCallContext(hint?.originalException);
      const key = call ? `${call.ipcModule}.${call.ipcMethod}` : '';
      const now = Date.now();
      const last = lastMasIpcReport.get(key);
      if (last !== undefined && now - last < MAS_IPC_REPORT_INTERVAL_MS) {
        return null;
      }
      if (lastMasIpcReport.size >= MAX_MAS_IPC_REPORT_KEYS) {
        for (const [oldKey, time] of lastMasIpcReport) {
          if (now - time >= MAS_IPC_REPORT_INTERVAL_MS) {
            lastMasIpcReport.delete(oldKey);
          }
        }
        if (lastMasIpcReport.size >= MAX_MAS_IPC_REPORT_KEYS) return sanitized;
      }
      lastMasIpcReport.set(key, now);
      return sanitized;
    },
    beforeBreadcrumb: (breadcrumb) =>
      sanitizeSensitiveHttpBreadcrumb(breadcrumb),
  } satisfies BrowserOptions;
};

type ISentryTransportBuilder = Pick<
  typeof import('@sentry/react'),
  'makeBrowserOfflineTransport' | 'makeFetchTransport'
>;

type ISentryIntegrationsBuilder = Pick<
  typeof import('@sentry/react'),
  'breadcrumbsIntegration'
>;

export const buildSentryOptions = (Sentry: ISentryTransportBuilder) => ({
  transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport),
});

export const buildIntegrations = (Sentry: ISentryIntegrationsBuilder) => [
  // Performance-tracing integrations intentionally removed — they create a span
  // per navigation/interaction that leaks in the long-lived renderer (see the
  // tracesSampleRate note above). Only error reporting + breadcrumbs remain.
  Sentry.breadcrumbsIntegration({
    console: false,
    dom: true,
    fetch: true,
    history: true,
    xhr: true,
  }),
];

// Export for testing purposes (sanitization functions)
export const testUtils = {
  checkPrivateKey,
  checkAndRedactMnemonicWords,
  sanitizeText,
  sanitizeStacktrace,
  isFilterErrorAndSkipSentry,
};
