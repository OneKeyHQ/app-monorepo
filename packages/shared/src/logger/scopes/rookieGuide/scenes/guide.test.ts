import { GuideScene } from './guide';

test('keeps only eligibility or the fixed skip category in referral diagnostics', () => {
  const scene = new GuideScene();
  const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
  const legacy = {
    accountId: 'sample-account',
    indexedAccountId: 'sample-index',
    address: 'sample-address',
    reason: 'untrusted detail',
    catchError: 'untrusted error',
  };
  scene.hyperliquidReferralResolved({ ...legacy, eligible: true });
  scene.hyperliquidReferralResolved({ ...legacy, eligible: false });
  scene.hyperliquidReferralResolved({ ...legacy, skipped: 'no_account' });
  scene.hyperliquidReferralResolved({ ...legacy, skipped: 'catch_error' });
  expect(emit.mock.calls.map(([, payload]) => payload)).toEqual([
    [{ eligible: true }],
    [{ eligible: false }],
    [{ skipped: 'no_account' }],
    [{ skipped: 'catch_error' }],
  ]);
});
