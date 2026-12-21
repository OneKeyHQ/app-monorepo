import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import * as secp256k1 from '@noble/secp256k1';
import { bech32 } from 'bech32';

import {
  decodeLightningInvoice,
  getInvoiceAmountSats,
  getLightningInvoiceNetwork,
  normalizeLightningInput,
} from './lnUrlUtils';
import { INVOICE, LNURL, TESTNET_INVOICE } from './lnUrlUtils.testFixtures';

secp256k1.utils.hmacSha256Sync = (key, ...msgs) =>
  hmac(sha256, key, secp256k1.utils.concatBytes(...msgs));

function buildSignedInvoice(prefix: string, tagWords: number[]) {
  const dataWords = [...Array<number>(7).fill(0), ...tagWords];
  let acc = 0;
  let bits = 0;
  const dataBytes: number[] = [];
  for (const word of dataWords) {
    acc = (acc << 5) | word;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      dataBytes.push((acc >> bits) & 0xff);
    }
  }
  if (bits > 0) dataBytes.push((acc << (8 - bits)) & 0xff);
  const preimage = new Uint8Array(prefix.length + dataBytes.length);
  for (let i = 0; i < prefix.length; i += 1) preimage[i] = prefix.charCodeAt(i);
  preimage.set(dataBytes, prefix.length);
  const privKey = new Uint8Array(32).fill(7);
  const [sig, recId] = secp256k1.signSync(sha256(preimage), privKey, {
    recovered: true,
    der: false,
  });
  const sigBytes = new Uint8Array(65);
  sigBytes.set(sig, 0);
  sigBytes[64] = recId;
  return bech32.encode(
    prefix,
    [...dataWords, ...bech32.toWords(sigBytes)],
    2000,
  );
}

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

    const paymentHashTag = [1, 1, 20, ...Array<number>(52).fill(1)];
    const descriptionTag = [13, 0, 1, 0];
    const paymentSecretTag = [16, 1, 20, ...Array<number>(52).fill(2)];
    const missingPaymentSecret = buildSignedInvoice('lnbc', [
      ...paymentHashTag,
      ...descriptionTag,
    ]);
    const duplicatePaymentSecret = buildSignedInvoice('lnbc', [
      ...paymentHashTag,
      ...descriptionTag,
      ...paymentSecretTag,
      ...paymentSecretTag,
    ]);
    const wrongLengthPaymentSecret = buildSignedInvoice('lnbc', [
      ...paymentHashTag,
      ...descriptionTag,
      16,
      0,
      10,
      ...Array<number>(10).fill(2),
    ]);

    for (const bad of [
      LNURL,
      'satoshi@example.com',
      missingPaymentHash,
      badRecoveryFlag,
      badSubMillisatoshisAmount,
      mismatchedPayeeKey,
      missingPaymentSecret,
      duplicatePaymentSecret,
      wrongLengthPaymentSecret,
    ]) {
      expect(decodeLightningInvoice(bad)).toBeUndefined();
      expect(getLightningInvoiceNetwork(bad)).toBeUndefined();
    }
  });
});

describe('getInvoiceAmountSats', () => {
  it.each([
    ['500', 1],
    ['1500', 2],
    ['2000', 2],
  ])(
    'rounds %s msat up to %i sat for self-custody Lightning',
    (millisatoshis, sats) => {
      expect(
        getInvoiceAmountSats({ satoshis: 0, millisatoshis, roundUp: true }),
      ).toBe(sats);
    },
  );

  it('keeps the custodial rounding down', () => {
    expect(getInvoiceAmountSats({ millisatoshis: '500', roundUp: false })).toBe(
      0,
    );
    expect(
      getInvoiceAmountSats({
        satoshis: 5,
        millisatoshis: '5000',
        roundUp: false,
      }),
    ).toBe(5);
  });

  it('has no amount for a zero-amount invoice', () => {
    expect(getInvoiceAmountSats({ roundUp: true })).toBeUndefined();
  });
});
