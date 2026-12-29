import {
  readEarnOffersRouteParam,
  readManageRouteParams,
} from './manageRouteParams';

type IParams = Parameters<typeof readManageRouteParams>[0];

// What a hand-edited URL can put in the params, past their types
const fromUrl = (params: Record<string, unknown>) =>
  params as unknown as IParams;

describe('manage window route params (P0R-13)', () => {
  it('keeps a callback the app passed', () => {
    const onStakeWithdrawSuccess = jest.fn();
    expect(
      readManageRouteParams({ onStakeWithdrawSuccess }).onStakeWithdrawSuccess,
    ).toBe(onStakeWithdrawSuccess);
  });

  it.each([['text'], [['a', 'b']]])(
    'drops a callback a URL sent as %p',
    (onStakeWithdrawSuccess) => {
      expect(
        readManageRouteParams(fromUrl({ onStakeWithdrawSuccess }))
          .onStakeWithdrawSuccess,
      ).toBeUndefined();
    },
  );

  it('keeps offers the app passed, and drops what a URL sent in their place', () => {
    const earnOffers = { symbol: 'USDC' };
    expect(readEarnOffersRouteParam(earnOffers)).toBe(earnOffers);
    expect(readEarnOffersRouteParam('offers')).toBeUndefined();
    expect(readEarnOffersRouteParam(['offer'])).toBeUndefined();
    expect(readEarnOffersRouteParam(null)).toBeUndefined();
    expect(readEarnOffersRouteParam(undefined)).toBeUndefined();
  });

  it('takes campaign fields only as text', () => {
    expect(
      readManageRouteParams(
        fromUrl({
          utm: { utm_source: ['x', 'y'], utmMedium: 'mail', utmCampaign: 3 },
        }),
      ).utm,
    ).toEqual({ utmMedium: 'mail' });
    expect(readManageRouteParams(fromUrl({ utm: ['x'] })).utm).toBeUndefined();
  });

  it.each([
    ['withdraw', 'withdraw', 'withdraw'],
    ['deposit', 'deposit', 'deposit'],
    [undefined, 'deposit', undefined],
    [['withdraw', 'deposit'], 'deposit', undefined],
  ] as const)('opens tab %p on %s', (tab, initialTab, side) => {
    expect(readManageRouteParams(fromUrl({ tab }))).toMatchObject({
      initialTab,
      side,
    });
  });
});
