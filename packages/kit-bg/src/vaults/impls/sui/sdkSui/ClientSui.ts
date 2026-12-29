import { GrpcWebFetchTransport, SuiGrpcClient } from '@mysten/sui/grpc';

import { FETCH_LOG_LABEL_OPTION } from '@onekeyhq/shared/src/request/requestConst';

import type { SuiClientTypes } from '@mysten/sui/client';
import type { AxiosInstance } from 'axios';

export type IOneKeySuiClient = SuiGrpcClient;

const SUI_GRPC_PROXY_PATH_PREFIX = '/wallet/v1/proxy/sui/grpc';

function toRelativeProxyPath(input: RequestInfo | URL): string {
  let urlString: string;
  if (typeof input === 'string') {
    urlString = input;
  } else if (input instanceof URL) {
    urlString = input.href;
  } else {
    urlString = input.url;
  }
  try {
    const parsed = new URL(urlString);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return urlString;
  }
}

function toAsciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i);
  }
  return bytes;
}

function buildHeadersFromAxios(rawHeaders?: Record<string, unknown>): Headers {
  const headers = new Headers();
  if (!rawHeaders) {
    return headers;
  }
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (Array.isArray(value)) {
      value.forEach((item) => headers.append(key, String(item)));
    } else if (value !== undefined && value !== null) {
      headers.set(key, String(value));
    }
  }
  return headers;
}

function createGrpcWebResponse({
  status,
  statusText,
  headers,
  type = 'default',
  bytes,
}: {
  status: number;
  statusText: string;
  headers: Headers;
  type?: ResponseType;
  bytes: Uint8Array;
}): Response {
  return {
    get status() {
      return status;
    },
    get statusText() {
      return statusText;
    },
    get headers() {
      return headers;
    },
    get type() {
      return type;
    },
    body: {
      [Symbol.asyncIterator]: async function* () {
        if (bytes.byteLength > 0) {
          yield bytes;
        }
      },
    },
  } as unknown as Response;
}

/**
 * Adapts OneKey's Wallet raw-data axios client as a fetch implementation for
 * GrpcWebFetchTransport (`format: 'text'`). Routing through axios preserves
 * OneKey's X-Onekey-* request headers, IP-Table / SNI fallback, dev proxy,
 * and React Native compatibility without ReadableStream response bodies.
 */
export function createGrpcWebAxiosFetch(
  axiosClient: AxiosInstance,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const requestHeaders: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      requestHeaders[key] = value;
    });

    const response = await axiosClient.request<string>({
      url: toRelativeProxyPath(input),
      method: init?.method ?? 'POST',
      headers: requestHeaders,
      data: init?.body ?? '',
      responseType: 'text',
      transformRequest: [(data: unknown) => data],
      transformResponse: [(data: unknown) => data],
      validateStatus: () => true,
      ...(init?.signal ? { signal: init.signal } : {}),
    });

    const responseText = typeof response.data === 'string' ? response.data : '';
    return createGrpcWebResponse({
      status: response.status,
      statusText: response.statusText ?? '',
      headers: buildHeadersFromAxios(
        response.headers as Record<string, unknown> | undefined,
      ),
      bytes: toAsciiBytes(responseText),
    });
  }) as typeof fetch;
}

export function createOneKeySuiProxyClient({
  network,
  walletOrigin,
  networkId,
  axiosClient,
}: {
  network: SuiClientTypes.Network;
  walletOrigin: string;
  networkId: string;
  axiosClient: AxiosInstance;
}): SuiGrpcClient {
  const normalizedOrigin = walletOrigin.replace(/\/+$/, '');
  const baseUrl = `${normalizedOrigin}${SUI_GRPC_PROXY_PATH_PREFIX}/${networkId}`;
  return new SuiGrpcClient({
    network,
    transport: new GrpcWebFetchTransport({
      baseUrl,
      format: 'text',
      fetch: createGrpcWebAxiosFetch(axiosClient),
    }),
  });
}

/**
 * Wraps fetch so GrpcWebFetchTransport works on React Native (iOS/Android),
 * where fetch responses lack a ReadableStream `response.body`. Resolves
 * `globalThis.fetch` dynamically per call so runtime fetch interceptors
 * installed after module evaluation are always honored.
 */
export function createGrpcWebCompatibleFetch(
  baseFetch?: typeof fetch,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const fetchImpl = baseFetch ?? globalThis.fetch;
    const sanitizedInit: RequestInit | undefined =
      init && init.signal === null ? { ...init, signal: undefined } : init;

    const response = await fetchImpl(input, sanitizedInit);
    if (response.body && typeof response.body.getReader === 'function') {
      return response;
    }

    return createGrpcWebResponse({
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
      type: response.type,
      bytes: new Uint8Array(await response.arrayBuffer()),
    });
  }) as typeof fetch;
}

function appendQueryString(
  input: RequestInfo | URL,
  queryString: string,
): string {
  if (typeof input === 'string') {
    return `${input}${queryString}`;
  }
  if (input instanceof URL) {
    return `${input.href}${queryString}`;
  }
  return `${input.url}${queryString}`;
}

export function createSuiGrpcCustomRpcClient({
  network,
  rpcUrl,
  fetchFn,
}: {
  network: SuiClientTypes.Network;
  rpcUrl: string;
  fetchFn?: typeof fetch;
}): SuiGrpcClient {
  let baseUrl = rpcUrl;
  let queryString = '';
  try {
    const parsed = new URL(rpcUrl);
    if (parsed.search || parsed.hash) {
      queryString = parsed.search;
      parsed.search = '';
      parsed.hash = '';
      baseUrl = parsed.toString();
    }
  } catch {
    // Keep original rpcUrl so GrpcWebFetchTransport surfaces invalid URLs.
  }

  const compatibleFetch = createGrpcWebCompatibleFetch(fetchFn);
  const resolvedFetch: typeof fetch = (input, init) => {
    const options = { ...init, [FETCH_LOG_LABEL_OPTION]: 'Sui custom RPC' };
    return compatibleFetch(
      queryString ? appendQueryString(input, queryString) : input,
      options,
    );
  };

  return new SuiGrpcClient({
    network,
    transport: new GrpcWebFetchTransport({
      baseUrl,
      fetch: resolvedFetch,
    }),
  });
}
