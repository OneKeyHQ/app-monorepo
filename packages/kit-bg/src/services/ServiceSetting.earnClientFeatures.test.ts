jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

const mockWorkflowDiagnostic = jest.fn();

jest.mock('@onekeyhq/shared/src/logger/logger', () => {
  function createLoggerProxy(): unknown {
    return new Proxy(jest.fn(), {
      get: (_target, prop) =>
        prop === 'workflowDiagnostic'
          ? mockWorkflowDiagnostic
          : createLoggerProxy(),
    });
  }
  return { defaultLogger: createLoggerProxy() };
});

jest.mock('../states/jotai/atoms/prime', () => ({
  primePersistAtom: { get: jest.fn() },
}));

jest.mock('../states/jotai/atoms/settings', () => ({
  inscriptionProtectionControlPersistAtom: { get: jest.fn(), set: jest.fn() },
  settingsPersistAtom: { get: jest.fn(), set: jest.fn() },
  settingsFiatPaySiteWhitelistPersistAtom: {},
  settingsLastActivityAtom: {},
}));

jest.mock('../states/jotai/atoms', () => ({
  currencyPersistAtom: {},
  desktopBluetoothAtom: {},
}));

jest.mock('../states/jotai/atoms/devSettings', () => ({
  devSettingsPersistAtom: { get: jest.fn(), set: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: jest.fn(),
    getRawDataClient: jest.fn(),
  },
}));

jest.mock('../endpoints', () => ({
  getEndpointInfo: jest.fn(),
}));

const ServiceSetting = require('./ServiceSetting')
  .default as typeof import('./ServiceSetting').default;

const KEY = 'EARN_CLIENT_FEATURES';
const ALL_OFF = {
  portfolioEarnings: false,
  sponsorEligibility: false,
  apyHistoryRange: false,
  withdrawWaysPreview: false,
};

function settingResponse(value?: string) {
  return {
    data: { data: value === undefined ? [] : [{ key: KEY, value }] },
  };
}

function createService() {
  const get = jest.fn();
  const service = new ServiceSetting({
    backgroundApi: {
      simpleDb: { appStatus: {} },
      serviceAccount: { getAccount: jest.fn() },
    },
  });
  jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);
  return { get, service };
}

describe('ServiceSetting earn client features', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reads the EARN_CLIENT_FEATURES setting and turns on only flags that are true', async () => {
    const { get, service } = createService();
    get.mockResolvedValue(
      settingResponse(
        JSON.stringify({
          portfolioEarnings: true,
          sponsorEligibility: 'true',
          apyHistoryRange: 1,
          withdrawWaysPreview: false,
          somethingNew: true,
        }),
      ),
    );

    await expect(service.getEarnClientFeatures()).resolves.toEqual({
      ...ALL_OFF,
      portfolioEarnings: true,
    });
    expect(get).toHaveBeenCalledWith('/utility/v1/setting', {
      params: { key: KEY },
    });
  });

  it('turns on every flag the server sets to true', async () => {
    const { get, service } = createService();
    get.mockResolvedValue(
      settingResponse(
        JSON.stringify({
          portfolioEarnings: true,
          sponsorEligibility: true,
          apyHistoryRange: true,
          withdrawWaysPreview: true,
        }),
      ),
    );

    await expect(service.getEarnClientFeatures()).resolves.toEqual({
      portfolioEarnings: true,
      sponsorEligibility: true,
      apyHistoryRange: true,
      withdrawWaysPreview: true,
    });
  });

  it.each([
    ['a missing key', undefined],
    ['an empty value', ''],
    ['an invalid JSON value', '{portfolioEarnings:true'],
    ['a JSON array', '["portfolioEarnings"]'],
    ['JSON null', 'null'],
    ['a JSON boolean', 'true'],
    ['a JSON string', '"portfolioEarnings"'],
    ['a wrapped value', '{"value":{"portfolioEarnings":true}}'],
  ])('keeps every feature off for %s', async (_label, value) => {
    const { get, service } = createService();
    get.mockResolvedValue(settingResponse(value));

    await expect(service.getEarnClientFeatures()).resolves.toEqual(ALL_OFF);
  });

  it('answers all off when the request fails and asks again on the next call', async () => {
    const { get, service } = createService();
    get
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce(settingResponse('{"portfolioEarnings":true}'));

    await expect(service.getEarnClientFeatures()).resolves.toEqual(ALL_OFF);
    await expect(service.getEarnClientFeatures()).resolves.toEqual({
      ...ALL_OFF,
      portfolioEarnings: true,
    });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('answers all off when the response has no data list', async () => {
    const { get, service } = createService();
    get.mockResolvedValueOnce({ data: {} });

    await expect(service.getEarnClientFeatures()).resolves.toEqual(ALL_OFF);
  });

  it('reuses a read for five minutes, then reads again', async () => {
    // memoizee arms the expiry from a real nextTick once the read resolves
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    const { get, service } = createService();
    get
      .mockResolvedValueOnce(settingResponse('{"portfolioEarnings":true}'))
      .mockResolvedValueOnce(settingResponse('{"portfolioEarnings":false}'));

    await expect(service.getEarnClientFeatures()).resolves.toEqual({
      ...ALL_OFF,
      portfolioEarnings: true,
    });
    await expect(service.getEarnClientFeatures()).resolves.toEqual({
      ...ALL_OFF,
      portfolioEarnings: true,
    });
    expect(get).toHaveBeenCalledTimes(1);

    await new Promise<void>((resolve) => {
      process.nextTick(resolve);
    });
    jest.advanceTimersByTime(5 * 60 * 1000 + 1);

    await expect(service.getEarnClientFeatures()).resolves.toEqual(ALL_OFF);
    expect(get).toHaveBeenCalledTimes(2);
  });
  it('logs sanitized workflowDiagnostic reasons for malformed payloads without leaking raw value', async () => {
    const secretInvalidJson = '{portfolioEarnings:true,secret:"do-not-log"';
    const { get: getInvalidJson, service: s1 } = createService();
    getInvalidJson.mockResolvedValue(settingResponse(secretInvalidJson));
    await expect(s1.getEarnClientFeatures()).resolves.toEqual(ALL_OFF);
    expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
      {
        flow: 'earn',
        step: 'parseEarnClientFeatures',
        reason: 'invalidJson',
      },
      expect.any(SyntaxError),
    );

    mockWorkflowDiagnostic.mockClear();
    const { get: getInvalidShape, service: s2 } = createService();
    getInvalidShape.mockResolvedValue(settingResponse('["secret-entry"]'));
    await expect(s2.getEarnClientFeatures()).resolves.toEqual(ALL_OFF);
    expect(mockWorkflowDiagnostic).toHaveBeenCalledWith({
      flow: 'earn',
      step: 'parseEarnClientFeatures',
      reason: 'invalidShape:array',
    });
    expect(JSON.stringify(mockWorkflowDiagnostic.mock.calls)).not.toContain(
      'do-not-log',
    );
    expect(JSON.stringify(mockWorkflowDiagnostic.mock.calls)).not.toContain(
      'secret-entry',
    );
  });
});
