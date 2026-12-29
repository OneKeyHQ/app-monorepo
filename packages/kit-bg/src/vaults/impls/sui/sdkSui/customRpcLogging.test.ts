import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { createFetchInterceptor } from '@onekeyhq/shared/src/request/createFetchInterceptor';

import { createSuiGrpcCustomRpcClient } from './ClientSui';

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { network: { start: jest.fn(), end: jest.fn(), error: jest.fn() } },
  },
}));
jest.mock(
  '@onekeyhq/shared/src/logger/scopes/app/scenes/networkFilter',
  () => ({
    isEnableLogNetwork: () => true,
  }),
);
jest.mock('@onekeyhq/shared/src/request/requestHelper', () => ({
  __esModule: true,
  default: { checkIsOneKeyDomain: async () => false },
}));
jest.mock('@onekeyhq/shared/src/request/Interceptor', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/systemTimeUtils', () => ({
  __esModule: true,
  default: { handleServerResponseDate: async () => undefined },
}));

const start = jest.spyOn(defaultLogger.app.network, 'start');
const end = jest.spyOn(defaultLogger.app.network, 'end');
const logError = jest.spyOn(defaultLogger.app.network, 'error');
const send = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
const interceptedFetch = createFetchInterceptor(send);
const baseUrl = 'https://sui.example/private-path?api-key=test-credential';
const methodUrl =
  'https://sui.example/private-path/sui.rpc.v2.LedgerService/GetServiceInfo?api-key=test-credential';

beforeEach(() => {
  jest.clearAllMocks();
});

it('keeps the authenticated RPC URL on the wire and out of network diagnostics', async () => {
  const client = createSuiGrpcCustomRpcClient({
    network: 'mainnet',
    rpcUrl: baseUrl,
    fetchFn: interceptedFetch,
  });
  // A successful empty GetServiceInfo protobuf followed by gRPC status OK.
  const trailers = Buffer.from('grpc-status: 0\r\n');
  const bytes = Uint8Array.from([
    0,
    0,
    0,
    0,
    0,
    128,
    0,
    0,
    0,
    trailers.length,
    ...trailers,
  ]);
  send.mockResolvedValueOnce(
    new Response(bytes, {
      headers: { 'content-type': 'application/grpc-web+proto' },
    }),
  );
  await client.ledgerService.getServiceInfo({});
  expect(send).toHaveBeenCalledWith(
    methodUrl,
    expect.objectContaining({ method: 'POST' }),
  );
  expect(start).toHaveBeenCalledWith(
    'fetch',
    'POST',
    '',
    undefined,
    'Sui custom RPC',
  );
  expect(end).toHaveBeenCalledWith(
    expect.objectContaining({ label: 'Sui custom RPC', statusCode: 200 }),
  );

  send.mockRejectedValueOnce(new TypeError(`Fetch failed for ${methodUrl}`));
  await expect(
    client.ledgerService.getServiceInfo({}).response,
  ).rejects.toThrow();
  expect(logError).toHaveBeenCalledWith(
    expect.objectContaining({ label: 'Sui custom RPC' }),
  );
  const output = JSON.stringify([
    start.mock.calls,
    end.mock.calls,
    logError.mock.calls,
  ]);
  expect(output).not.toContain('test-credential');
  expect(output).not.toContain('private-path');
});

it('preserves existing diagnostics for ordinary requests', async () => {
  const url = 'https://ordinary.example/path?locale=en';
  const error = new TypeError('ordinary network error');
  send.mockRejectedValueOnce(error);
  await expect(interceptedFetch(url)).rejects.toBe(error);
  // The log scene cuts the URL.
  expect(logError).toHaveBeenCalledWith(
    expect.objectContaining({
      path: url,
      label: undefined,
      errorMessage: 'TypeError',
    }),
  );
});
