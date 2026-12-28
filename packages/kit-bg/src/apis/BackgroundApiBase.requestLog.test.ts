import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { loggerConfig } from '@onekeyhq/shared/src/logger/loggerConfig';
import loggerUtils from '@onekeyhq/shared/src/logger/utils';

import BackgroundApiBase from './BackgroundApiBase';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

jest.mock('./TravelModeDappRequestIngress', () => ({
  travelModeDappRequestIngress: {
    run: <T>({ operation }: { operation: () => Promise<T> }) => operation(),
  },
}));

const params = { pubkey: 'REQUEST-KEY', plaintext: 'REQUEST-TEXT' };
const request: IJsBridgeMessagePayload = {
  id: 7_301_244_668_102_113,
  origin: 'https://site.example',
  scope: IInjectedProviderNames.nostr,
  data: { id: 'REQUEST-ID', jsonrpc: '2.0', method: 'encrypt', params },
};
const described = {
  id: 7_301_244_668_102_113,
  origin: 'https://site.example',
  scope: 'nostr',
  method: 'encrypt',
};
const size = JSON.stringify(params).length;

describe('log entries of a site request', () => {
  let persist: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    loggerConfig.updateRuntimeConfig({
      enabled: {},
      colorfulLog: false,
      highlightDurationGt: '100',
    });
    jest.spyOn(loggerConfig, 'shouldLog').mockReturnValue(true);
    persist = jest.spyOn(loggerUtils, 'consoleFunc').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function send(
    payload: IJsBridgeMessagePayload,
    handleMethods: () => Promise<unknown>,
  ) {
    const backgroundApi = Object.create(
      BackgroundApiBase.prototype,
    ) as BackgroundApiBase;
    Object.defineProperty(backgroundApi, 'getProviderApi', {
      value: async () => ({ handleMethods }),
    });
    return backgroundApi.handleProviderMethods(payload);
  }

  // The entries as an exported log shows them.
  function getEntries() {
    jest.runOnlyPendingTimers();
    return persist.mock.calls.map(([line]: string[]) => {
      expect(line).not.toMatch(/REQUEST-|REPLY-|ERROR-/);
      const [, name, content] =
        /discovery => dapp => (\w+) : +(.*)$/.exec(line) ?? [];
      return [name, ...(JSON.parse(content) as unknown[])];
    });
  }

  it('says when a request came in and that it worked', async () => {
    await expect(
      send(request, async () => {
        defaultLogger.discovery.dapp.dappRequest({ request });
        jest.setSystemTime(Date.now() + 1500);
        return 'REPLY-TEXT';
      }),
    ).resolves.toEqual({
      id: 'REQUEST-ID',
      jsonrpc: '2.0',
      result: 'REPLY-TEXT',
    });

    expect(getEntries()).toEqual([
      ['dappRequest', described],
      [
        'dappRequestFinished',
        { ...described, size, durationMs: 1500, success: true },
      ],
    ]);
  });

  it('names the error of a request that failed', async () => {
    const error = web3Errors.provider.custom({
      code: 4001,
      message: 'ERROR-TEXT',
      data: 'ERROR-DATA',
    });
    await expect(
      send(request, async () => {
        defaultLogger.discovery.dapp.dappOpenModal({
          request,
          screens: ['DAppConnectionModal', 'NostrSignEventModal'],
          params: { ...params, networkId: 'nostr--0' },
        });
        throw error;
      }),
    ).rejects.toBe(error);

    expect(getEntries()).toEqual([
      [
        'dappOpenModal',
        {
          ...described,
          screens: ['DAppConnectionModal', 'NostrSignEventModal'],
          networkId: 'nostr--0',
        },
      ],
      [
        'dappRequestFinished',
        {
          ...described,
          size,
          durationMs: 0,
          success: false,
          error: 'Error:4001',
        },
      ],
    ]);
  });

  it('names the error of a call that is not supported', async () => {
    const error = web3Errors.rpc.methodNotSupported('ERROR-TEXT');
    await expect(
      send(request, async () => {
        defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
        throw error;
      }),
    ).rejects.toBe(error);

    expect(getEntries()).toEqual([
      ['dappRequestNotSupport', described],
      [
        'dappRequestFinished',
        {
          ...described,
          size,
          durationMs: 0,
          success: false,
          error: 'Error:-32004',
        },
      ],
    ]);
  });

  it('finds a request that was logged as a copy', async () => {
    await send(request, async () => {
      defaultLogger.discovery.dapp.dappRequest({
        request: { ...request, data: { method: 'encrypt' } },
      });
    });
    expect(getEntries().map(([name]) => name)).toEqual([
      'dappRequest',
      'dappRequestFinished',
    ]);
  });

  it('writes the end of a WalletConnect request, which has no ID', async () => {
    const { id, ...walletConnectRequest } = request;
    await send(walletConnectRequest, async () => undefined);
    expect(id).toBeDefined();
    expect(getEntries()).toEqual([
      [
        'dappRequestFinished',
        {
          origin: 'https://site.example',
          scope: 'nostr',
          method: 'encrypt',
          size,
          durationMs: 0,
          success: true,
        },
      ],
    ]);
  });

  it('answers a request when its entry cannot be written', async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const payload = {
      ...request,
      data: { ...(request.data as object), params: circular },
    };
    const error = web3Errors.rpc.internal('ERROR-TEXT');
    const handle = jest
      .fn<Promise<unknown>, []>()
      .mockResolvedValueOnce('REPLY-TEXT')
      .mockRejectedValueOnce(error);
    const failures = jest.spyOn(console, 'error').mockImplementation();
    const run = () =>
      send(payload, async () => {
        defaultLogger.discovery.dapp.dappRequest({ request: payload });
        return handle();
      });

    await expect(run()).resolves.toMatchObject({ result: 'REPLY-TEXT' });
    await expect(run()).rejects.toBe(error);

    expect(failures.mock.calls).toEqual([
      [expect.any(TypeError)],
      [expect.any(TypeError)],
    ]);
    expect(getEntries().map(([name]) => name)).toEqual([
      'dappRequest',
      'dappRequest',
    ]);
  });

  it('writes nothing for a request without an entry', async () => {
    await send(request, async () => 'REPLY-TEXT');
    await expect(
      send(request, async () => {
        throw web3Errors.rpc.internal('ERROR-TEXT');
      }),
    ).rejects.toThrow('ERROR-TEXT');
    expect(getEntries()).toEqual([]);
  });
});
