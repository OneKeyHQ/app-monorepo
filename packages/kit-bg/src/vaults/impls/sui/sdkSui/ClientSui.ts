import { GrpcWebFetchTransport, SuiGrpcClient } from '@mysten/sui/grpc';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { FETCH_LOG_LABEL_OPTION } from '@onekeyhq/shared/src/request/requestConst';

import type { SuiClientTypes } from '@mysten/sui/client';
import type { AxiosInstance } from 'axios';

export type IOneKeySuiClient = SuiGrpcClient;

const SUI_GRPC_PROXY_PATH_PREFIX = '/wallet/v1/proxy/sui/grpc';

function extractInputUrlString(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

function toRelativeProxyPath(
  input: RequestInfo | URL,
  expectedOrigin?: string,
  expectedPathPrefix = `${SUI_GRPC_PROXY_PATH_PREFIX}/`,
): string {
  const urlString = extractInputUrlString(input);
  let parsed: URL;
  if (urlString.startsWith('/') && !urlString.startsWith('//')) {
    parsed = new URL(urlString, 'https://sui-proxy.onekey.local');
  } else {
    try {
      parsed = new URL(urlString);
    } catch {
      throw new OneKeyLocalError('Invalid Sui Wallet proxy request URL');
    }
    if (expectedOrigin && parsed.origin !== expectedOrigin) {
      throw new OneKeyLocalError('Unexpected Sui Wallet proxy request origin');
    }
  }
  if (!parsed.pathname.startsWith(expectedPathPrefix)) {
    throw new OneKeyLocalError('Unexpected Sui Wallet proxy request path');
  }
  return `${parsed.pathname}${parsed.search}`;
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
  expectedScope?: { expectedOrigin?: string; expectedPathPrefix?: string },
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const requestHeaders: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      requestHeaders[key] = value;
    });

    const response = await axiosClient.request<string>({
      url: toRelativeProxyPath(
        input,
        expectedScope?.expectedOrigin,
        expectedScope?.expectedPathPrefix,
      ),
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
  const expectedOrigin = new URL(normalizedOrigin).origin;
  const proxyPrefix = `${SUI_GRPC_PROXY_PATH_PREFIX}/${networkId}`;
  const baseUrl = `${normalizedOrigin}${proxyPrefix}`;
  return new SuiGrpcClient({
    network,
    transport: new GrpcWebFetchTransport({
      baseUrl,
      format: 'text',
      fetch: createGrpcWebAxiosFetch(axiosClient, {
        expectedOrigin,
        expectedPathPrefix: `${proxyPrefix}/`,
      }),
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
  let parsedBase: URL | null = null;
  try {
    const parsed = new URL(rpcUrl);
    if (parsed.search || parsed.hash) {
      queryString = parsed.search;
      parsed.search = '';
      parsed.hash = '';
      baseUrl = parsed.toString();
    }
    parsedBase = new URL(baseUrl);
  } catch {
    // Keep original rpcUrl so GrpcWebFetchTransport surfaces invalid URLs.
  }

  const expectedBasePath = parsedBase
    ? parsedBase.pathname.replace(/\/+$/, '')
    : '';
  const compatibleFetch = createGrpcWebCompatibleFetch(fetchFn);
  const resolvedFetch: typeof fetch = async (input, init) => {
    const rawTarget = extractInputUrlString(input);
    if (!parsedBase) {
      throw new OneKeyLocalError('Invalid Sui custom RPC endpoint URL');
    }
    let parsedTarget: URL;
    try {
      parsedTarget = new URL(rawTarget);
    } catch {
      throw new OneKeyLocalError('Invalid Sui custom RPC request URL');
    }
    const pathMatches =
      expectedBasePath === '' ||
      parsedTarget.pathname === expectedBasePath ||
      parsedTarget.pathname.startsWith(`${expectedBasePath}/`);
    if (parsedTarget.origin !== parsedBase.origin || !pathMatches) {
      throw new OneKeyLocalError(
        'Unexpected Sui custom RPC request destination',
      );
    }
    const options = { ...init, [FETCH_LOG_LABEL_OPTION]: 'Sui custom RPC' };
    return compatibleFetch(
      queryString
        ? appendQueryString(parsedTarget.toString(), queryString)
        : parsedTarget.toString(),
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
