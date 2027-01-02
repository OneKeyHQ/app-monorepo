import { defaultLogger } from '../logger/logger';

import { createFetchInterceptor } from './createFetchInterceptor';

/*
yarn jest packages/shared/src/request/createFetchInterceptor.test.ts
*/

jest.mock('../logger/logger', () => ({
  defaultLogger: {
    app: { network: { start: jest.fn(), end: jest.fn(), error: jest.fn() } },
  },
}));
jest.mock('../logger/scopes/app/scenes/networkFilter', () => ({
  isEnableLogNetwork: () => true,
}));
jest.mock('./requestHelper', () => ({
  __esModule: true,
  default: { checkIsOneKeyDomain: async () => false },
}));
jest.mock('./Interceptor', () => ({}));
jest.mock('../utils/systemTimeUtils', () => ({
  __esModule: true,
  default: { handleServerResponseDate: async () => undefined },
}));

const path = 'https://api.example/utility/v2/market/search';
const url = `${path}?query=text`;

describe('createFetchInterceptor', () => {
  const start = jest.spyOn(defaultLogger.app.network, 'start');
  const end = jest.spyOn(defaultLogger.app.network, 'end');
  const logError = jest.spyOn(defaultLogger.app.network, 'error');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('sends the query and logs the request without it', async () => {
    const send = jest.fn(async (..._args: unknown[]) => new Response('{}'));
    await createFetchInterceptor(send)(url, { method: 'GET' });
    expect(send.mock.calls[0][0]).toBe(url);
    expect(start).toHaveBeenCalledWith('fetch', 'GET', path, undefined);
    expect(end).toHaveBeenCalledWith(expect.objectContaining({ path }));
  });

  it('logs a failed request without the query', async () => {
    const send = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(createFetchInterceptor(send)(url)).rejects.toThrow();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ path }));
  });

  it('scrubs URL query and fragment from logged errorMessage while preserving the rethrown error', async () => {
    const fullUrl = `${path}?query=text#section`;
    const originalMessage = `Failed to fetch ${fullUrl}`;
    const send = async () => {
      throw new TypeError(originalMessage);
    };
    await expect(createFetchInterceptor(send)(fullUrl)).rejects.toMatchObject({
      name: 'TypeError',
      message: originalMessage,
    });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        path,
        errorMessage: `Failed to fetch ${path}`,
      }),
    );
  });
});
