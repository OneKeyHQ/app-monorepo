import ServiceStaking from './ServiceStaking';

// LOANS-33: a window lists what holds a market's group before its press
describe('reading what holds an Earn funding group', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  it('returns the records of the group from the store', async () => {
    const records = [
      { scope: 'other-pair', funding: { status: 'unknown' as const } },
    ];
    const getGroupFunding = jest.fn(async () => records);
    const service = new ServiceStaking({ backgroundApi: {} });
    Reflect.set(service, 'earnFunding', { getGroupFunding });
    await expect(service.getEarnFundingGroup('group')).resolves.toBe(records);
    expect(getGroupFunding).toHaveBeenCalledWith('group');
  });
});
