import ServiceNotification from './ServiceNotification';

jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => ({
  __esModule: true,
  default: {},
  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT: 20,
}));

jest.mock('../../states/jotai/atoms', () => ({
  notificationsAtom: {
    get: jest.fn(async () => ({ maxAccountCount: 20 })),
    set: jest.fn(),
  },
  primePersistAtom: {
    get: jest.fn(async () => ({ primeSubscription: { isActive: false } })),
  },
  notificationsDevSettingsPersistAtom: {
    get: jest.fn(async () => ({})),
  },
  devSettingsPersistAtom: {
    get: jest.fn(async () => ({ enabled: false })),
  },
}));

type IPost = jest.Mock<
  Promise<{ data: { data: Record<string, unknown> } }>,
  [string, Record<string, unknown>?, unknown?]
>;

describe('ServiceNotification.patchServerNotificationSettings', () => {
  const previousIsInBackground = globalThis.$onekeyIsInBackground;
  let service: ServiceNotification;
  let post: IPost;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousIsInBackground;
  });

  beforeEach(() => {
    service = new ServiceNotification({ backgroundApi: {} });
    post = jest.fn();
    jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ post } as unknown as Awaited<
        ReturnType<ServiceNotification['getClient']>
      >);
  });

  function mockServer(config: Record<string, unknown>) {
    post.mockImplementation(async (url, body) => ({
      data: {
        data:
          url === '/notification/v1/config/query'
            ? { ...config, supportedNetworks: [] }
            : { ...body, pushEnabled: false },
      },
    }));
  }

  function calls(url: string) {
    return post.mock.calls.filter(([u]) => u === url);
  }

  it('sends partial writes once the server confirmed switchesVersion 2', async () => {
    mockServer({ switchesVersion: 2, pushEnabled: true });
    post.mockImplementation(async (url, body) => ({
      data: {
        data:
          url === '/notification/v1/config/query'
            ? { switchesVersion: 2, pushEnabled: true, supportedNetworks: [] }
            : { ...body, switchesVersion: 2, pushEnabled: false },
      },
    }));
    await service.patchServerNotificationSettings({ campaignsEnabled: false });
    await service.patchServerNotificationSettings({ referralEnabled: false });

    expect(calls('/notification/v1/config/query')).toHaveLength(1);
    expect(calls('/notification/v1/config/update')).toEqual([
      [
        '/notification/v1/config/update',
        { campaignsEnabled: false, partialUpdate: true },
        { signal: undefined },
      ],
      [
        '/notification/v1/config/update',
        { referralEnabled: false, partialUpdate: true },
        { signal: undefined },
      ],
    ]);
  });

  it('merges into the whole config when the server has no split switches', async () => {
    mockServer({
      pushEnabled: true,
      accountActivityPushEnabled: false,
      priceAlertsEnabled: true,
      perpsEnabled: true,
      announcementEnabled: true,
      dailyUpdateEnabled: true,
    });
    await service.patchServerNotificationSettings({
      perpsEnabled: false,
      campaignsEnabled: false,
    });
    const updates = calls('/notification/v1/config/update');
    expect(updates).toHaveLength(1);
    const body = updates[0][1];
    expect(body).toMatchObject({
      pushEnabled: true,
      accountActivityPushEnabled: false,
      perpsEnabled: false,
      dailyUpdateEnabled: true,
    });
    expect(body).not.toHaveProperty('partialUpdate');
    expect(body).not.toHaveProperty('campaignsEnabled');
  });

  it('skips the write when only split switches change on an older server', async () => {
    mockServer({ pushEnabled: true, dailyUpdateEnabled: true });
    await service.patchServerNotificationSettings({ campaignsEnabled: false });
    expect(calls('/notification/v1/config/update')).toHaveLength(0);
  });
});
