import type { IEncodedTxLightning } from '@onekeyhq/shared/types/lightning';

import LightningVault from './Vault';

// The first BOLT 11 example invoice.
const INVOICE =
  'lnbc1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpl2pkx2ctnv5sxxmmwwd5kgetjypeh2ursdae8g6twvus8g6rfwvs8qun0dfjkxaq9qrsgq357wnc5r2ueh7ck6q93dj32dlqnls087fxdwk8qakdyafkq3yap9us6v52vjjsrvywa6rt52cm9r9zqt8r2t7mlcwspyetp5h2tztugp9lfyql';

function vaultPaying(encodedTx: Partial<IEncodedTxLightning>) {
  const vault = Object.assign(Object.create(LightningVault.prototype), {
    networkId: 'lightning--0',
    accountId: "hd-1--m/44'/81297820149147'/0'",
    getNetwork: async () => ({ symbol: 'sats' }),
    getAccount: async () => ({ name: 'Lightning #1' }),
    backgroundApi: {
      serviceToken: {
        getToken: async () => ({ name: 'SATS', logoURI: '' }),
      },
    },
  }) as LightningVault;
  return vault.buildDecodedTx({
    unsignedTx: {
      encodedTx: { amount: '1', ...encodedTx } as IEncodedTxLightning,
    },
  });
}

describe('LightningVault.buildDecodedTx', () => {
  // OK-69338: the invoice was cut to its two ends here, and the confirm page copied the cut text.
  it('names the whole invoice as who is paid', async () => {
    const decodedTx = await vaultPaying({
      decodedInvoice: {
        paymentRequest: INVOICE,
      } as IEncodedTxLightning['decodedInvoice'],
    });
    const transfer = decodedTx.actions[0].assetTransfer;
    expect(transfer?.to).toBe(INVOICE);
    expect(transfer?.sends[0].to).toBe(INVOICE);
  });

  it('names a Lightning address in place of the invoice paid for it', async () => {
    const decodedTx = await vaultPaying({
      lightningAddress: 'alice@example.com',
      decodedInvoice: {
        paymentRequest: INVOICE,
      } as IEncodedTxLightning['decodedInvoice'],
    });
    expect(decodedTx.actions[0].assetTransfer?.to).toBe('alice@example.com');
  });
});
