import type {
  IGasAccountQuote,
  IGasPayer,
  ISendFeePayment,
  ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';

/**
 * `IGasAccountQuote.quoteId` is typed as a required string but comes from a
 * network response with no runtime guarantee. Every downstream consumer (fee
 * display, balance precheck, broadcast gate) additionally requires a
 * non-empty `quoteId`, so an id-less quote must not count as eligible here
 * either — otherwise the UI would show the sponsored state while the
 * broadcast silently falls back to user-paid.
 */
export function isGasAccountQuoteEligible({
  gasAccountEligible,
  gasAccountQuote,
}: {
  gasAccountEligible: boolean | undefined;
  gasAccountQuote: IGasAccountQuote | undefined;
}): boolean {
  return !!(gasAccountEligible && gasAccountQuote?.quoteId);
}

export interface IResolveSponsorPayerStateParams {
  /** Raw `payer` returned by the fee service (defaulted to 'user'). */
  serverPayer: IGasPayer;
  /** Raw `megafuelEligible.sponsorable` from the fee service, pre-filtering. */
  megafuelSponsorable: boolean;
  /** Whether the estimate carries an eligible gas account quote. */
  gasAccountQuoteEligible: boolean;
  isCustomRpcEnabled: boolean;
  sponsorDisabledForBatch: boolean;
  /**
   * External-wallet accounts sign and broadcast through the connected wallet
   * (`ServiceSend` skips the OneKey broadcast for them), so neither megafuel
   * nor a gas account quote can actually sponsor the tx — suppress both and
   * fall back to user-paid.
   */
  sponsorDisabledForExternalAccount: boolean;
  gasAccountDisabledByScenario: boolean;
  gasAccountTemporarilyDisabled: boolean;
}

export interface ISponsorPayerState {
  effectiveFeePayer: IGasPayer;
  selectedPayer: 'user' | 'gasAccount';
}

/**
 * Derives the display payer (`effectiveFeePayer`) and the submit wiring
 * (`selectedPayer`) from the post-filtered sponsor state, in one place so the
 * two can never drift apart (see the atom docs in
 * `states/jotai/contexts/signatureConfirm/atoms.ts`).
 *
 * Megafuel wins over a coexisting gas account quote when it is actually
 * available: it sponsors at the chain level (zeroed gas price), so the quote
 * must not be attached on top of it. Private Send follows the same rules as a
 * normal send: it broadcasts through the same send-transaction endpoint, so
 * sponsor eligibility returned for its deposit tx is honored as-is.
 */
export function resolveSponsorPayerState({
  serverPayer,
  megafuelSponsorable,
  gasAccountQuoteEligible,
  isCustomRpcEnabled,
  sponsorDisabledForBatch,
  sponsorDisabledForExternalAccount,
  gasAccountDisabledByScenario,
  gasAccountTemporarilyDisabled,
}: IResolveSponsorPayerStateParams): ISponsorPayerState {
  const gasAccountSuppressed =
    isCustomRpcEnabled ||
    sponsorDisabledForBatch ||
    sponsorDisabledForExternalAccount ||
    gasAccountDisabledByScenario ||
    gasAccountTemporarilyDisabled;
  const megafuelSuppressed =
    isCustomRpcEnabled ||
    sponsorDisabledForBatch ||
    sponsorDisabledForExternalAccount;

  const megafuelAvailable = !megafuelSuppressed && megafuelSponsorable;

  const selectedPayer: 'user' | 'gasAccount' =
    gasAccountQuoteEligible &&
    !gasAccountSuppressed &&
    !megafuelAvailable &&
    serverPayer === 'gasAccount'
      ? 'gasAccount'
      : 'user';

  let effectiveFeePayer: IGasPayer = serverPayer;
  if (
    isCustomRpcEnabled ||
    sponsorDisabledForBatch ||
    sponsorDisabledForExternalAccount ||
    (!gasAccountQuoteEligible && serverPayer === 'gasAccount') ||
    (gasAccountDisabledByScenario && serverPayer === 'gasAccount') ||
    (gasAccountTemporarilyDisabled && serverPayer === 'gasAccount')
  ) {
    effectiveFeePayer = 'user';
  }
  // `sponsorable` alone already shows the fee as free, whatever `payer` says,
  // so the send must not take it for one the user pays.
  if (megafuelAvailable && effectiveFeePayer === 'user') {
    effectiveFeePayer = 'megafuel';
  }

  return { effectiveFeePayer, selectedPayer };
}

/**
 * The fee payer of a send together with the energy rental it may come with.
 * The rental is part of a fee the user pays, so the page and the send both
 * have to name the user for it to be kept.
 */
export function resolveSendFeePayment({
  effectiveFeePayer,
  selectedPayer,
  tronResourceRentalInfo,
}: Partial<ISponsorPayerState> & {
  tronResourceRentalInfo: ITronResourceRentalInfo | undefined;
}): ISendFeePayment {
  const feePayer =
    selectedPayer === 'gasAccount'
      ? selectedPayer
      : (effectiveFeePayer ?? 'user');
  return feePayer === 'user'
    ? { feePayer, tronResourceRentalInfo }
    : { feePayer };
}
