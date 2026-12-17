import { createHash } from 'crypto';

import type {
  IInvoiceDecodedResponse,
  ILNURLPaymentInfo,
} from '@onekeyhq/shared/types/lightning';

import { verifyInvoice } from './lnurl';

// What a pay request shows the user before they approve it (LUD-06): the invoice its callback returns must commit to
// exactly this text and to the amount they chose.
const METADATA = '[["text/plain","Coffee for two"]]';
const APPROVED_AMOUNT = 21_000;

// Hashed apart from the code under test, so a change to how it hashes cannot agree with itself.
const hashOf = (metadata: string) =>
  createHash('sha256').update(metadata, 'utf8').digest('hex');

function invoice({
  descriptionHash = hashOf(METADATA),
  millisatoshis = String(APPROVED_AMOUNT),
}: {
  descriptionHash?: string | null;
  millisatoshis?: string | null;
} = {}): IInvoiceDecodedResponse {
  return {
    millisatoshis,
    tags: [
      { tagName: 'payment_hash', data: '00'.repeat(32) },
      ...(descriptionHash === null
        ? [{ tagName: 'description', data: 'Coffee for two' }]
        : [{ tagName: 'purpose_commit_hash', data: descriptionHash }]),
    ],
    tagsObject: {},
  };
}

function verify({
  decodedInvoice = invoice(),
  successAction,
  metadata = METADATA,
  amount = APPROVED_AMOUNT,
}: {
  decodedInvoice?: IInvoiceDecodedResponse;
  successAction?: ILNURLPaymentInfo['successAction'];
  metadata?: string;
  amount?: number;
} = {}) {
  return verifyInvoice({
    decodedInvoice,
    paymentInfo: { pr: 'lnbc210n1callbackinvoice', successAction },
    metadata,
    amount,
  });
}

describe('verifyInvoice', () => {
  it('accepts an invoice that commits to the approved metadata and amount', () => {
    expect(verify()).toBe(true);
  });

  it.each(['url', 'message', 'aes'])('accepts the %s success action', (tag) => {
    expect(verify({ successAction: { tag } })).toBe(true);
  });

  it('rejects an invoice whose description hash is of other metadata', () => {
    expect(
      verify({
        decodedInvoice: invoice({
          descriptionHash: hashOf('[["text/plain","Coffee for three"]]'),
        }),
      }),
    ).toBe(false);
  });

  it('rejects an invoice that carries a plain description and no hash of the metadata', () => {
    expect(verify({ decodedInvoice: invoice({ descriptionHash: null }) })).toBe(
      false,
    );
  });

  it.each([
    ['more than was approved', '21001'],
    ['less than was approved', '20999'],
    ['the approved number counted in sats', '21'],
  ])('rejects an invoice for %s', (_, millisatoshis) => {
    expect(verify({ decodedInvoice: invoice({ millisatoshis }) })).toBe(false);
  });

  it('rejects an invoice that names no amount, which would leave the amount to whoever is paid', () => {
    expect(verify({ decodedInvoice: invoice({ millisatoshis: null }) })).toBe(
      false,
    );
  });

  it('rejects a success action the wallet does not know how to show', () => {
    expect(verify({ successAction: { tag: 'redirect' } })).toBe(false);
  });
});
