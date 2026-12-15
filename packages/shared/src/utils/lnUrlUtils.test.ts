import {
  getLightningInvoiceNetwork,
  normalizeLightningInput,
} from './lnUrlUtils';
import { INVOICE, LNURL, TESTNET_INVOICE } from './lnUrlUtils.testFixtures';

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

describe('getLightningInvoiceNetwork', () => {
  it('recognizes BOLT11 networks without accepting reusable recipients', () => {
    expect(getLightningInvoiceNetwork(INVOICE)).toBe('mainnet');
    expect(getLightningInvoiceNetwork(TESTNET_INVOICE)).toBe('testnet');
    expect(getLightningInvoiceNetwork(LNURL)).toBeUndefined();
    expect(getLightningInvoiceNetwork('satoshi@example.com')).toBeUndefined();
  });
});
