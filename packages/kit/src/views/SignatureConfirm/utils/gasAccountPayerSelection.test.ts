import type { ITronResourceRentalInfo } from '@onekeyhq/shared/types/fee';

import {
  isGasAccountQuoteEligible,
  resolveSendFeePayment,
  resolveSponsorPayerState,
} from './gasAccountPayerSelection';

const baseParams = {
  serverPayer: 'user' as const,
  gasAccountQuoteEligible: false,
  isCustomRpcEnabled: false,
  sponsorDisabledForBatch: false,
  sponsorDisabledForExternalAccount: false,
  gasAccountDisabledByScenario: false,
  gasAccountTemporarilyDisabled: false,
};

describe('isGasAccountQuoteEligible', () => {
  const quote = {
    quoteId: 'quote-1',
    maxFee: '1000',
    expiresAt: '2026-01-01T00:00:00Z',
  };

  it('is eligible only with both the eligible flag and a non-empty quoteId', () => {
    expect(
      isGasAccountQuoteEligible({
        gasAccountEligible: true,
        gasAccountQuote: quote,
      }),
    ).toBe(true);
  });

  it('rejects a quote object whose quoteId is empty', () => {
    expect(
      isGasAccountQuoteEligible({
        gasAccountEligible: true,
        gasAccountQuote: { ...quote, quoteId: '' },
      }),
    ).toBe(false);
  });

  it('rejects a missing quote or a missing eligible flag', () => {
    expect(
      isGasAccountQuoteEligible({
        gasAccountEligible: true,
        gasAccountQuote: undefined,
      }),
    ).toBe(false);
    expect(
      isGasAccountQuoteEligible({
        gasAccountEligible: undefined,
        gasAccountQuote: quote,
      }),
    ).toBe(false);
    expect(
      isGasAccountQuoteEligible({
        gasAccountEligible: false,
        gasAccountQuote: quote,
      }),
    ).toBe(false);
  });

  it('resolves to user/user when the server prefers gasAccount but the quoteId is empty', () => {
    // End-to-end invariant: with no suppression flags set, only quote
    // eligibility stands between an id-less quote and the sponsored display
    // state or the gas account submit path.
    expect(
      resolveSponsorPayerState({
        ...baseParams,
        serverPayer: 'gasAccount',
        gasAccountQuoteEligible: isGasAccountQuoteEligible({
          gasAccountEligible: true,
          gasAccountQuote: { ...quote, quoteId: '' },
        }),
      }),
    ).toEqual({
      effectiveFeePayer: 'user',
      selectedPayer: 'user',
    });
  });
});

describe('resolveSponsorPayerState', () => {
  describe('default flow (no suppression)', () => {
    it('keeps user payer when the server does not sponsor', () => {
      expect(resolveSponsorPayerState(baseParams)).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });

    it('selects gas account when the server prefers it and a quote is eligible', () => {
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'gasAccount',
          gasAccountQuoteEligible: true,
        }),
      ).toEqual({
        effectiveFeePayer: 'gasAccount',
        selectedPayer: 'gasAccount',
      });
    });

    it('keeps user payer when a quote is eligible but the server payer is user', () => {
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'user',
          gasAccountQuoteEligible: true,
        }),
      ).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });

    it('resets both payers to user without an eligible quote', () => {
      // The display payer must be gated by quote eligibility as well:
      // keeping effectiveFeePayer at 'gasAccount' here would show the
      // sponsored UI while the submit path broadcasts user-paid.
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'gasAccount',
          gasAccountQuoteEligible: false,
        }),
      ).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });
  });

  describe('global suppressions', () => {
    it('forces user for both payers when a custom RPC is enabled', () => {
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'gasAccount',
          gasAccountQuoteEligible: true,
          isCustomRpcEnabled: true,
        }),
      ).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });

    it('forces user for both payers on batch transactions', () => {
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'gasAccount',
          gasAccountQuoteEligible: true,
          sponsorDisabledForBatch: true,
        }),
      ).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });

    it('forces user for both payers for external-wallet accounts (OK-61254)', () => {
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'gasAccount',
          gasAccountQuoteEligible: true,
          sponsorDisabledForExternalAccount: true,
        }),
      ).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });

    it('forces user when gas account is temporarily disabled after a fallback', () => {
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'gasAccount',
          gasAccountQuoteEligible: true,
          gasAccountTemporarilyDisabled: true,
        }),
      ).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });

    it('forces user when the frontend scenario disables gas account', () => {
      expect(
        resolveSponsorPayerState({
          ...baseParams,
          serverPayer: 'gasAccount',
          gasAccountQuoteEligible: true,
          gasAccountDisabledByScenario: true,
        }),
      ).toEqual({
        effectiveFeePayer: 'user',
        selectedPayer: 'user',
      });
    });
  });
});

describe('resolveSendFeePayment', () => {
  const tronResourceRentalInfo = {
    isResourceRentalNeeded: true,
    isResourceRentalEnabled: true,
  } as ITronResourceRentalInfo;

  it.each([
    ['gasAccount', 'gasAccount'],
    ['gasAccount', 'user'],
    ['user', 'gasAccount'],
    [undefined, 'gasAccount'],
  ] as const)(
    'rents nothing when the page shows %s and the send uses %s',
    (effectiveFeePayer, selectedPayer) => {
      expect(
        resolveSendFeePayment({
          effectiveFeePayer,
          selectedPayer,
          tronResourceRentalInfo,
        }),
      ).toEqual({ feePayer: 'gasAccount' });
    },
  );

  it.each([
    ['user', 'user'],
    [undefined, undefined],
  ] as const)(
    'keeps the rental when the page shows %s and the send uses %s',
    (effectiveFeePayer, selectedPayer) => {
      expect(
        resolveSendFeePayment({
          effectiveFeePayer,
          selectedPayer,
          tronResourceRentalInfo,
        }),
      ).toEqual({ feePayer: 'user', tronResourceRentalInfo });
    },
  );
});
