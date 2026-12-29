/*
yarn jest packages/kit-bg/src/services/ServiceGas.subsidy.test.ts

OK-67058: subsidy record queries go through the OneKey ID client. Prime
rejects unknown, empty or repeated query keys with 90001, so only parameters
that carry a value may be sent, and a failed query must stay silent because
the subsidy center renders its own retry state.
*/
const mockGetOneKeyIdClient: jest.Mock<Promise<unknown>, unknown[]> = jest.fn();
const mockQueryRequestFailed: jest.Mock<void, [Record<string, unknown>]> =
  jest.fn();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    reward: {
      subsidy: {
        queryRequestFailed: (params: Record<string, unknown>) =>
          mockQueryRequestFailed(params),
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }

    getOneKeyIdClient = (...args: unknown[]): Promise<unknown> =>
      mockGetOneKeyIdClient(...args);
  },
}));

jest.mock('../states/jotai/atoms/settings', () => ({
  settingsPersistAtom: { get: jest.fn() },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: { getVault: jest.fn() },
}));

jest.mock('../vaults/impls/fil/utils', () => ({
  FIL_MIN_BASE_FEE: '100',
}));

// eslint-disable-next-line import/first
import {
  OneKeyErrorPrimeLoginInvalidToken,
  OneKeyServerApiError,
} from '@onekeyhq/shared/src/errors';
// eslint-disable-next-line import/first
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
// eslint-disable-next-line import/first
import { ESubsidyRecordKind } from '@onekeyhq/shared/types/subsidy';

// eslint-disable-next-line import/first
import ServiceGas from './ServiceGas';

function createService(
  get: jest.Mock,
  {
    signedInAs = 'user-a',
    changesWhileLoading = false,
  }: { signedInAs?: string; changesWhileLoading?: boolean } = {},
) {
  mockGetOneKeyIdClient.mockResolvedValue({ get });
  // What ServicePrime does: a snapshot can only be taken for the member that
  // is signed in, and it stops matching once the session changes.
  const servicePrime = {
    captureOneKeyIdAuthRequestConfig: jest.fn(
      async ({
        expectedOneKeyUserId,
        createStateChangedError,
      }: {
        expectedOneKeyUserId: string;
        createStateChangedError: () => Error;
      }) => {
        if (expectedOneKeyUserId !== signedInAs) {
          throw createStateChangedError();
        }
        return {
          snapshot: { expectedOneKeyUserId },
          requestConfig: {
            headers: { 'X-Onekey-Request-Token': `token-${signedInAs}` },
          },
        };
      },
    ),
    assertOneKeyIdAuthSnapshotUnchanged: jest.fn(
      async ({
        createStateChangedError,
      }: {
        createStateChangedError: () => Error;
      }) => {
        if (changesWhileLoading) {
          throw createStateChangedError();
        }
      },
    ),
  };
  const service = new ServiceGas({
    backgroundApi: { servicePrime },
  } as unknown as ConstructorParameters<typeof ServiceGas>[0]);
  return Object.assign(service, { servicePrime });
}

describe('ServiceGas subsidy record queries', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('queries history through the OneKey ID Prime client', async () => {
    const history = {
      contractVersion: 1,
      subjectScope: 'canonical',
      items: [],
      nextCursor: null,
      complete: true,
      sources: [],
    };
    const get = jest.fn(async () => ({ data: { code: 0, data: history } }));
    const service = createService(get);

    const result = await service.fetchSubsidyHistory({ limit: 50 });

    expect(mockGetOneKeyIdClient).toHaveBeenCalledWith(
      EServiceEndpointEnum.Prime,
    );
    expect(get).toHaveBeenCalledWith('/prime/v1/subsidy/history', {
      params: { limit: 50 },
    });
    expect(result).toBe(history);
  });

  it('drops parameters without a value instead of sending empty keys', async () => {
    const get = jest.fn(async () => ({ data: { code: 0, data: {} } }));
    const service = createService(get);

    await service.fetchSubsidyHistory({
      kind: ESubsidyRecordKind.TronEnergy,
      networkId: undefined,
      address: '',
      cursor: undefined,
    });

    expect(get).toHaveBeenCalledWith('/prime/v1/subsidy/history', {
      params: { kind: 'tron_energy' },
    });
  });

  it('jumps to a page by number', async () => {
    const get = jest.fn(async () => ({ data: { code: 0, data: {} } }));
    const service = createService(get);

    await service.fetchSubsidyHistory({ page: 3, limit: 20 });

    expect(get).toHaveBeenCalledWith('/prime/v1/subsidy/history', {
      params: { page: 3, limit: 20 },
    });
  });

  it('refuses page and cursor together before any request is sent', async () => {
    const get = jest.fn(async () => ({ data: { code: 0, data: {} } }));
    const service = createService(get);

    await expect(
      service.fetchSubsidyHistory({ page: 2, cursor: 'cursor-1' }),
    ).rejects.toMatchObject({ autoToast: false });
    expect(get).not.toHaveBeenCalled();
  });

  it('queries the summary without any parameter', async () => {
    const summary = { contractVersion: 1, subjectScope: 'canonical' };
    const get = jest.fn(async () => ({ data: { code: 0, data: summary } }));
    const service = createService(get);

    const result = await service.fetchSubsidySummary();

    expect(get).toHaveBeenCalledWith('/prime/v1/subsidy/summary', {
      params: {},
    });
    expect(result).toBe(summary);
  });

  it("sends a query for a named member with that member's session only", async () => {
    const history = { items: [] };
    const get = jest.fn(async () => ({ data: { code: 0, data: history } }));
    const service = createService(get, { signedInAs: 'user-a' });

    const result = await service.fetchSubsidyHistory({
      onekeyUserId: 'user-a',
      page: 2,
      limit: 6,
    });

    // The member id pins the session; it is never a query parameter.
    expect(get).toHaveBeenCalledWith('/prime/v1/subsidy/history', {
      headers: { 'X-Onekey-Request-Token': 'token-user-a' },
      params: { page: 2, limit: 6 },
    });
    expect(result).toBe(history);
  });

  it('sends nothing when another member is signed in', async () => {
    const get = jest.fn(async () => ({ data: { code: 0, data: {} } }));
    const service = createService(get, { signedInAs: 'user-b' });

    await expect(
      service.fetchSubsidySummary({ onekeyUserId: 'user-a' }),
    ).rejects.toMatchObject({ autoToast: false });
    expect(get).not.toHaveBeenCalled();
  });

  it('drops a response when the session changed while it was loading', async () => {
    const get = jest.fn(async () => ({
      data: { code: 0, data: { items: ['records of whoever is signed in'] } },
    }));
    const service = createService(get, {
      signedInAs: 'user-a',
      changesWhileLoading: true,
    });

    await expect(
      service.fetchSubsidyHistory({ onekeyUserId: 'user-a' }),
    ).rejects.toMatchObject({ autoToast: false });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('silences the global toast of a failed query and keeps the error', async () => {
    const serverError = new OneKeyServerApiError({
      autoToast: true,
      message: 'summary unavailable',
      code: 90_802,
    });
    const get = jest.fn(async () => {
      throw serverError;
    });
    const service = createService(get);

    await expect(service.fetchSubsidySummary()).rejects.toBe(serverError);
    expect(serverError.autoToast).toBe(false);
    expect(serverError.code).toBe(90_802);
    // The silenced toast leaves the log as the only trace.
    expect(mockQueryRequestFailed).toHaveBeenCalledTimes(1);
    expect(mockQueryRequestFailed).toHaveBeenCalledWith({
      query: 'summary',
      isPinnedToMember: false,
      paramKeys: [],
      isToastSilenced: true,
      error: serverError,
    });
  });

  it('logs a failed query by parameter name, never by value or member', async () => {
    const get = jest.fn(async () => {
      throw new OneKeyServerApiError({ message: 'unavailable', code: 90_802 });
    });
    const service = createService(get, { signedInAs: 'user-a' });

    await expect(
      service.fetchSubsidyHistory({
        onekeyUserId: 'user-a',
        cursor: 'opaque-cursor',
        limit: 20,
      }),
    ).rejects.toMatchObject({ code: 90_802 });
    const [{ error: _error, ...logged }] = mockQueryRequestFailed.mock.calls[0];
    expect(logged).toEqual({
      query: 'history',
      isPinnedToMember: true,
      paramKeys: expect.arrayContaining(['cursor', 'limit']),
      isToastSilenced: true,
    });
    const text = JSON.stringify(logged);
    expect(text).not.toContain('opaque-cursor');
    expect(text).not.toContain('user-a');
  });

  it('logs a query dropped because the session changed', async () => {
    const get = jest.fn(async () => ({ data: { code: 0, data: {} } }));
    const service = createService(get, {
      signedInAs: 'user-a',
      changesWhileLoading: true,
    });

    await expect(
      service.fetchSubsidySummary({ onekeyUserId: 'user-a' }),
    ).rejects.toMatchObject({ autoToast: false });
    expect(mockQueryRequestFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'summary',
        isPinnedToMember: true,
        isToastSilenced: true,
      }),
    );
  });

  it('leaves a rejected session error untouched', async () => {
    const sessionError = new OneKeyErrorPrimeLoginInvalidToken({
      message: 'login required',
    });
    const autoToastBefore = sessionError.autoToast;
    const get = jest.fn(async () => {
      throw sessionError;
    });
    const service = createService(get);

    await expect(service.fetchSubsidyHistory()).rejects.toBe(sessionError);
    expect(sessionError.autoToast).toBe(autoToastBefore);
  });
});
