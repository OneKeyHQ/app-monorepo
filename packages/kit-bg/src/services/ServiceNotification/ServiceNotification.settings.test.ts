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
}));

type IPost = jest.Mock<
  Promise<{ data: { data: Record<string, unknown> } }>,
  [string, Record<string, unknown>?, unknown?]
>;

describe('ServiceNotification.updateServerNotificationSettings', () => {
  const previousIsInBackground = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousIsInBackground;
  });

  it('sends only the changed switches as a partial update', async () => {
    const service = new ServiceNotification({ backgroundApi: {} });
    const post: IPost = jest.fn(async (_url, body) => ({
      data: { data: { ...body, pushEnabled: false } },
    }));
    jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ post } as unknown as Awaited<
        ReturnType<ServiceNotification['getClient']>
      >);

    await service.updateServerNotificationSettings({ campaignsEnabled: false });
    await service.updateServerNotificationSettings({ referralEnabled: false });

    // Both writes reach the server; neither cancels the other.
    expect(post.mock.calls).toEqual([
      [
        '/notification/v1/config/update',
        { campaignsEnabled: false, partialUpdate: true },
      ],
      [
        '/notification/v1/config/update',
        { referralEnabled: false, partialUpdate: true },
      ],
    ]);
  });
});
