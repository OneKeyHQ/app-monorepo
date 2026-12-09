import type { IEarnSponsorInfo } from '@onekeyhq/shared/types/staking';

import { isEarnFeeShownAsSponsored } from './useEarnFeeSponsored';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: jest.fn(),
}));

const sponsor: IEarnSponsorInfo = { sponsored: true, payer: 'megafuel' };
const shown = {
  sponsor,
  needsApproval: false,
  isExternalAccount: false,
  isWatchingAccount: false,
  isCustomRpcEnabled: false,
  useGasAccountByDefault: undefined,
};

describe('a form fee row shown as sponsored (G1.4)', () => {
  it('says sponsored when every filter of the confirm page passes', () => {
    expect(isEarnFeeShownAsSponsored(shown)).toBe(true);
  });

  it.each([
    ['no sponsor block', { sponsor: undefined }],
    ['a refusal', { sponsor: { ...sponsor, sponsored: false } }],
    ['the user paying', { sponsor: { ...sponsor, payer: 'user' as const } }],
    ['an approval left unpaid', { needsApproval: true }],
    ['an external account', { isExternalAccount: true }],
    ['a watching account', { isWatchingAccount: true }],
    ['a custom RPC', { isCustomRpcEnabled: true }],
    ['an RPC setting still being read', { isCustomRpcEnabled: undefined }],
    [
      'Gas Account turned off',
      {
        sponsor: { ...sponsor, payer: 'gasAccount' as const },
        useGasAccountByDefault: false,
      },
    ],
  ])('shows the fee for %s', (_case, change) => {
    expect(isEarnFeeShownAsSponsored({ ...shown, ...change })).toBe(false);
  });

  it.each([
    [
      'an approval it covers',
      { needsApproval: true, sponsor: { ...sponsor, coversApproval: true } },
    ],
    [
      'Gas Account on by default',
      {
        sponsor: { ...sponsor, payer: 'gasAccount' as const },
        useGasAccountByDefault: true,
      },
    ],
  ])('says sponsored for %s', (_case, change) => {
    expect(isEarnFeeShownAsSponsored({ ...shown, ...change })).toBe(true);
  });
});
