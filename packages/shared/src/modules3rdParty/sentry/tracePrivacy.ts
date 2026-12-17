import type { BrowserOptions } from '@sentry/browser';

type ISpan = Parameters<NonNullable<BrowserOptions['beforeSendSpan']>>[0];

const URL_PAYLOAD_SPLIT = /[?#]|%23|%3f|query(?:=|%3d|%253d)/iu;
const LOOKS_LIKE_URL_OR_ROUTE =
  /(?:^|[\s"'(])(?:[a-z][a-z\d+.-]*:\/\/|\/[^\s?#]*(?:[?#]|%23|%3f)|#\/)|query(?:=|%3d|%253d)/iu;
const URL_FIELD_KEY =
  /^(?:(?:http|url|navigation)\.)?(?:url|full|href|referer|referrer|location|from|to)$|^http\.request\.header\.referer$/iu;
const SENSITIVE_FIELD_KEY =
  /^(?:(?:user|client|http|url|network(?:\.peer)?)\.)?(?:ip|ip_address|client_ip|user_ip|query|query_string|fragment|search)$|^(?:user|client|network\.peer)\.address$|^(?:http|url)\.hash$|^http\.request\.header\.(?:x-forwarded-for|x-real-ip|forwarded|cf-connecting-ip|true-client-ip|x-client-ip)$/iu;
const IP_HEADER_KEY =
  /^(?:x-forwarded-for|x-real-ip|forwarded|cf-connecting-ip|true-client-ip|x-client-ip)$/iu;
const MAX_SCRUB_DEPTH = 4;

// Both the root transaction and its child spans can carry the full URL.
// Keep page names for diagnostics, never the fragment or query payload.
function page(value: string) {
  return value.split(URL_PAYLOAD_SPLIT, 1)[0];
}

function sanitizeUrlText(value: string) {
  return LOOKS_LIKE_URL_OR_ROUTE.test(value) ? page(value) : value;
}

function scrubValue(value: unknown, forceUrl: boolean, depth: number): unknown {
  if (typeof value === 'string') {
    return forceUrl ? page(value) : sanitizeUrlText(value);
  }
  if (depth >= MAX_SCRUB_DEPTH || !value || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item, forceUrl, depth + 1));
  }
  return scrubFields(value as Record<string, unknown>, depth + 1);
}

function scrubFields<T extends Record<string, unknown>>(
  fields: T,
  depth = 0,
): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!SENSITIVE_FIELD_KEY.test(key)) {
      result[key] = scrubValue(value, URL_FIELD_KEY.test(key), depth);
    }
  }
  return result as T;
}

export function sanitizeSpan(span: ISpan): ISpan {
  return {
    ...span,
    description: span.description && sanitizeUrlText(span.description),
    data: scrubFields(span.data ?? {}),
  };
}

export interface ITraceFields {
  user?: Record<string, unknown>;
  request?: {
    url?: string;
    query_string?: unknown;
    headers?: Record<string, string>;
  };
  transaction?: string;
  tags?: Record<string, unknown>;
  contexts?: { trace?: { data?: Record<string, unknown> } };
  spans?: ISpan[];
}

export function scrubTraceFields(event: ITraceFields) {
  if (event.user) {
    const user = { ...event.user };
    delete user.ip_address;
    delete user.ip;
    event.user = user;
  }
  if (event.transaction) event.transaction = sanitizeUrlText(event.transaction);
  if (event.request) {
    const request = { ...event.request };
    delete request.query_string;
    if (request.url) request.url = page(request.url);
    if (request.headers) {
      request.headers = { ...request.headers };
      for (const key of Object.keys(request.headers)) {
        if (IP_HEADER_KEY.test(key)) delete request.headers[key];
        else if (/^referer$/iu.test(key))
          request.headers[key] = page(request.headers[key]);
      }
    }
    event.request = request;
  }
  if (event.tags) event.tags = scrubFields(event.tags);
  const trace = event.contexts?.trace;
  if (trace?.data) {
    event.contexts = {
      ...event.contexts,
      trace: { ...trace, data: scrubFields(trace.data) },
    };
  }
  if (event.spans) event.spans = event.spans.map(sanitizeSpan);
}

export function scrubExtensionBreadcrumb<
  T extends {
    data?: Record<string, unknown>;
    message?: string;
  },
>(breadcrumb: T): T {
  return {
    ...breadcrumb,
    ...(breadcrumb.data && { data: scrubFields(breadcrumb.data) }),
    ...(breadcrumb.message && {
      message: sanitizeUrlText(breadcrumb.message),
    }),
  };
}
