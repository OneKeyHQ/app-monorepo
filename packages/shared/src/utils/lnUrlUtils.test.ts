import { bech32 } from 'bech32';

import {
  decodeLightningInvoice,
  getLightningInvoiceNetwork,
  normalizeLightningInput,
} from './lnUrlUtils';
import { INVOICE, LNURL, TESTNET_INVOICE } from './lnUrlUtils.testFixtures';

function buildDummyEncodedInvoice(prefix = 'lnbc', tagWords: number[] = []) {
  // 7-word timestamp + tags + 104-word zeroed signature.
  const words = [
    ...Array<number>(7).fill(0),
    ...tagWords,
    ...Array<number>(104).fill(0),
  ];
  return bech32.encode(prefix, words, 2000);
}

describe('normalizeLightningInput', () => {
  it.each([
    ['a bare invoice', INVOICE, INVOICE],
    ['lightning:<invoice>', `lightning:${INVOICE}`, INVOICE],
    ['an upper case QR code', `lightning:${INVOICE}`.toUpperCase(), INVOICE],
    ['lightning://<invoice>', `lightning://${INVOICE}`, INVOICE],
    ['an upper case LNURL', `lightning:${LNURL.toUpperCase()}`, LNURL],
    [
      'a lightning address',
      ' lightning:Satoshi@example.com ',
      'Satoshi@example.com',
    ],
  ])('reduces %s to what it carries', (_label, input, expected) => {
    expect(normalizeLightningInput(input)).toBe(expected);
  });

  it('leaves a mixed case invoice for the decoder to reject', () => {
    const mixedCase = `L${INVOICE.slice(1)}`;
    expect(normalizeLightningInput(`lightning:${mixedCase}`)).toBe(mixedCase);
  });

  it('only strips the scheme at the start of the input', () => {
    const text = `pay lightning:${INVOICE}`;
    expect(normalizeLightningInput(text)).toBe(text);
  });
});

describe('decodeLightningInvoice & getLightningInvoiceNetwork', () => {
  it('decodes valid mainnet and testnet BOLT11 invoices with verified fields', () => {
    expect(decodeLightningInvoice(INVOICE)).toEqual({
      network: 'mainnet',
      paymentRequest: INVOICE,
      paymentHash:
        '0001020304050607080900010203040506070809000102030405060708090102',
      payeeNodeKey:
        '03e7156ae33b0a208d0744199163177e909e80176e55d97a2f221ede0f934dd9ad',
      millisatoshis: null,
    });
    expect(decodeLightningInvoice(TESTNET_INVOICE)).toEqual({
      network: 'testnet',
      paymentRequest: TESTNET_INVOICE,
      paymentHash:
        '0001020304050607080900010203040506070809000102030405060708090102',
      payeeNodeKey:
        '03e7156ae33b0a208d0744199163177e909e80176e55d97a2f221ede0f934dd9ad',
      millisatoshis: '2000000000',
    });
    expect(getLightningInvoiceNetwork(INVOICE)).toBe('mainnet');
    expect(getLightningInvoiceNetwork(TESTNET_INVOICE)).toBe('testnet');
  });

  it('rejects reusable recipients and structurally invalid BOLT11 strings', () => {
    const missingPaymentHash = buildDummyEncodedInvoice('lnbc', [13, 0, 1, 0]);
    const decodedValid = bech32.decode(INVOICE, INVOICE.length);
    const tamperedSigWords = [...decodedValid.words];
    tamperedSigWords[tamperedSigWords.length - 1] = 31; // invalid recoveryFlag > 3
    const badRecoveryFlag = bech32.encode(
      decodedValid.prefix,
      tamperedSigWords,
      2000,
    );
    const badSubMillisatoshisAmount = bech32.encode(
      'lnbc15p',
      decodedValid.words,
      2000,
    );
    // Append an explicit payee_node_key tag (19, length 53) that does not match the signer.
    const wrongPubKeyWords = [
      ...decodedValid.words.slice(0, -104),
      19,
      1,
      21,
      ...Array<number>(53).fill(0),
      ...decodedValid.words.slice(-104),
    ];
    const mismatchedPayeeKey = bech32.encode(
      decodedValid.prefix,
      wrongPubKeyWords,
      2000,
    );

    for (const bad of [
      LNURL,
      'satoshi@example.com',
      missingPaymentHash,
      badRecoveryFlag,
      badSubMillisatoshisAmount,
      mismatchedPayeeKey,
    ]) {
      expect(decodeLightningInvoice(bad)).toBeUndefined();
      expect(getLightningInvoiceNetwork(bad)).toBeUndefined();
    }
  });
});
