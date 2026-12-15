import { bech32 } from 'bech32';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  INVOICE,
  LNURL,
  TESTNET_INVOICE,
} from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';
import { EQRCodeHandlerType } from '@onekeyhq/shared/types/qrCode';

import lightningNetwork from './lightningNetwork';

import type { IQRCodeHandlerOptions } from '../type';

function setup() {
  const getNetwork = jest.fn(async ({ networkId }: { networkId: string }) => ({
    id: networkId,
  }));
  const options = {
    backgroundApi: { serviceNetwork: { getNetwork } },
  } as unknown as IQRCodeHandlerOptions;
  return { options, getNetwork };
}

describe('lightningNetwork QR handler', () => {
  it.each([
    ['a bare invoice', INVOICE],
    ['lightning:<invoice>', `lightning:${INVOICE}`],
    ['an upper case QR code', `lightning:${INVOICE}`.toUpperCase()],
  ])('reads %s as the bare invoice on mainnet', async (_label, value) => {
    const { options } = setup();
    await expect(lightningNetwork(value, options)).resolves.toMatchObject({
      type: EQRCodeHandlerType.LIGHTNING_NETWORK,
      data: {
        address: INVOICE,
        network: { id: getNetworkIdsMap().lightning },
      },
    });
  });

  it('sends a testnet invoice to the testnet network', async () => {
    const { options } = setup();
    await expect(
      lightningNetwork(`lightning:${TESTNET_INVOICE}`, options),
    ).resolves.toMatchObject({
      data: {
        address: TESTNET_INVOICE,
        network: { id: getNetworkIdsMap().tlightning },
      },
    });
  });

  it.each([
    LNURL.toUpperCase(),
    `lightning:${LNURL}`,
    'lnurlp://example.com/pay',
    'lnurlw://example.com/withdraw',
    'lightning:satoshi@example.com',
    'satoshi@example.com',
    'LNURLalice@example.com',
  ])('does not resolve or route %s', async (value) => {
    const { options, getNetwork } = setup();
    await expect(lightningNetwork(value, options)).resolves.toBeNull();
    expect(getNetwork).not.toHaveBeenCalled();
  });

  it('leaves truncated, malformed and unsupported invoices out of the Lightning route', async () => {
    const { options } = setup();
    const { words } = bech32.decode(TESTNET_INVOICE, TESTNET_INVOICE.length);
    for (const invoice of [
      INVOICE.slice(0, -1),
      bech32.encode('lnbc', Array<number>(120).fill(0), 2000),
      bech32.encode('lntbs', words, 2000),
      bech32.encode('lnbcrt', words, 2000),
    ]) {
      await expect(lightningNetwork(invoice, options)).resolves.toBeNull();
    }
  });

  it.each([
    ['a lightning: code that carries none of them', 'lightning:hello'],
    ['a bitcoin: code', 'bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'],
    ['a web link', 'https://onekey.so'],
  ])('leaves %s to the other handlers', async (_label, value) => {
    const { options } = setup();
    await expect(lightningNetwork(value, options)).resolves.toBeNull();
  });
});
