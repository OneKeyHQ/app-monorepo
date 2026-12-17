import type { BrowserOptions } from '@sentry/browser';

type ISpan = Parameters<NonNullable<BrowserOptions['beforeSendSpan']>>[0];

// Both the root transaction and its child spans can carry the full URL.
// Keep page names for diagnostics, never the fragment or query payload.
function page(value: string) {
  return value.split(/[?#]|%23|%3f|query(?:=|%3d|%253d)/iu, 1)[0];
}

function scrubFields<T extends Record<string, unknown>>(fields: T) {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (
      !/^(?:(?:user|client|http|url)\.)?(?:ip|ip_address|address|query|query_string|fragment|hash|search)$/iu.test(
        key,
      )
    ) {
      result[key] = typeof value === 'string' ? page(value) : value;
    }
  }
  return result as T;
}

export function sanitizeSpan(span: ISpan): ISpan {
  return {
    ...span,
    description: span.description && page(span.description),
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
  if (event.transaction) event.transaction = page(event.transaction);
  if (event.request) {
    const request = { ...event.request };
    delete request.query_string;
    if (request.url) request.url = page(request.url);
    if (request.headers) {
      request.headers = { ...request.headers };
      for (const key of Object.keys(request.headers)) {
        if (/^(?:x-forwarded-for|x-real-ip|forwarded)$/iu.test(key))
          delete request.headers[key];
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
    ...(breadcrumb.message && { message: page(breadcrumb.message) }),
  };
}
