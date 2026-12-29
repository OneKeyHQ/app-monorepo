import type { IEarnSponsorInfo } from '@onekeyhq/shared/types/staking';

import {
  EARN_SPONSOR_ELIGIBILITY_MAX_AGE_MS,
  getEarnSponsorEligibilityMaxAgeMs,
  isEarnSponsorCovering,
  isEligibilitySponsored,
  parseEarnSponsor,
  parseEarnSponsorEligibility,
  withParsedEarnSponsor,
} from './earnSponsorUtils';

const NOW = 1_765_000_000_000;

// What the server sent, typed as the response type claims it
const serverSponsor = (raw: unknown) => raw as IEarnSponsorInfo;

describe('parseEarnSponsor', () => {
  it('keeps a sponsor block with a known payer, trimming its text', () => {
    expect(
      parseEarnSponsor({
        sponsored: true,
        payer: 'gasAccount',
        sponsorName: ' OneKey ',
        reason: '',
        coversApproval: false,
        policy: 'unknown field',
      }),
    ).toEqual({
      sponsored: true,
      payer: 'gasAccount',
      sponsorName: 'OneKey',
      coversApproval: false,
    });
    expect(parseEarnSponsor({ sponsored: false, payer: 'user' })).toEqual({
      sponsored: false,
      payer: 'user',
    });
  });

  it.each([
    [undefined],
    [null],
    ['sponsored'],
    [{ sponsored: 'true', payer: 'gasAccount' }],
    [{ sponsored: true }],
    [{ sponsored: true, payer: 'onekey' }],
    // A retired payer is no longer known, so the fee is shown.
    [{ sponsored: true, payer: 'megafuel' }],
  ])('reads %j as no sponsor block', (raw) => {
    expect(parseEarnSponsor(raw)).toBeUndefined();
  });

  it('replaces a fee estimate sponsor block with its parsed form', () => {
    expect(
      withParsedEarnSponsor({
        feeFiatValue: '0.42',
        sponsor: serverSponsor({
          sponsored: true,
          payer: 'gasAccount',
          extra: 1,
        }),
      }),
    ).toEqual({
      feeFiatValue: '0.42',
      sponsor: { sponsored: true, payer: 'gasAccount' },
    });
    const malformed = withParsedEarnSponsor({
      feeFiatValue: '0.42',
      sponsor: serverSponsor({ sponsored: 1, payer: 'gasAccount' }),
    });
    expect(malformed).toEqual({ feeFiatValue: '0.42' });
    expect(malformed).not.toHaveProperty('sponsor');
    expect(
      withParsedEarnSponsor<{
        feeFiatValue: string;
        sponsor?: IEarnSponsorInfo;
      }>({ feeFiatValue: '0.42' }),
    ).toEqual({
      feeFiatValue: '0.42',
    });
  });
});

describe('isEarnSponsorCovering', () => {
  it('needs the server to sponsor, someone but the user to pay, and the approval covered', () => {
    const sponsored = { sponsored: true, payer: 'gasAccount' as const };
    expect(isEarnSponsorCovering(sponsored, false)).toBe(true);
    expect(isEarnSponsorCovering(sponsored, true)).toBe(false);
    expect(
      isEarnSponsorCovering({ ...sponsored, coversApproval: true }, true),
    ).toBe(true);
    expect(
      isEarnSponsorCovering({ sponsored: true, payer: 'user' }, false),
    ).toBe(false);
    expect(
      isEarnSponsorCovering({ sponsored: false, payer: 'gasAccount' }, false),
    ).toBe(false);
  });
});

describe('sponsor eligibility', () => {
  const answer = {
    sponsored: true,
    payer: 'gasAccount',
    coversApproval: true,
    expiresAt: NOW + 60_000,
    policyId: 'policy-1',
  };

  it('keeps an unexpired answer with its policy', () => {
    expect(parseEarnSponsorEligibility(answer, NOW)).toEqual(answer);
  });

  it.each([
    ['expired', { ...answer, expiresAt: NOW }],
    ['in seconds', { ...answer, expiresAt: Math.floor(NOW / 1000) + 60 }],
    ['without a policy', { ...answer, policyId: ' ' }],
    ['with an unknown payer', { ...answer, payer: 'paymaster' }],
  ])('reads an answer %s as none', (_, raw) => {
    expect(parseEarnSponsorEligibility(raw, NOW)).toBeUndefined();
  });

  it('is reused until it expires, at most five minutes', () => {
    expect(getEarnSponsorEligibilityMaxAgeMs(answer, NOW)).toBe(60_000);
    expect(
      getEarnSponsorEligibilityMaxAgeMs({ expiresAt: NOW + 3_600_000 }, NOW),
    ).toBe(EARN_SPONSOR_ELIGIBILITY_MAX_AGE_MS);
    expect(getEarnSponsorEligibilityMaxAgeMs({ expiresAt: NOW - 1 }, NOW)).toBe(
      0,
    );
  });

  it('counts as sponsored only while unexpired and covering the approval', () => {
    const eligibility = parseEarnSponsorEligibility(answer, NOW);
    expect(isEligibilitySponsored(eligibility, true, NOW)).toBe(true);
    expect(isEligibilitySponsored(eligibility, true, NOW + 60_000)).toBe(false);
    expect(
      isEligibilitySponsored(
        parseEarnSponsorEligibility(
          { ...answer, coversApproval: undefined },
          NOW,
        ),
        true,
        NOW,
      ),
    ).toBe(false);
    expect(isEligibilitySponsored(undefined, false, NOW)).toBe(false);
  });
});
