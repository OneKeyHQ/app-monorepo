import {
  EParseTxComponentType,
  ETransferDirection,
} from '@onekeyhq/shared/types/signatureConfirm';
import type {
  IDisplayComponent,
  IDisplayComponentApprove,
  IDisplayComponentAssets,
  IDisplayComponentToken,
} from '@onekeyhq/shared/types/signatureConfirm';

import { tagDisplayComponentPriceCurrency } from './displayComponentPriceUtils';

// As the read request returns a token: a price, and nothing saying what it is in.
function parsedToken(price?: string) {
  return {
    info: {
      address: '',
      decimals: 8,
      isNative: true,
      name: 'Coin',
      symbol: 'COIN',
    },
    ...(price === undefined ? {} : { price }),
  } as unknown as IDisplayComponentToken['token'];
}

function tokenComponent(
  token: IDisplayComponentToken['token'],
): IDisplayComponentToken {
  return {
    type: EParseTxComponentType.Token,
    label: 'Asset',
    token,
    amount: '100000000',
    amountParsed: '1',
    networkId: 'ltc--0',
    showNetwork: false,
    transferDirection: ETransferDirection.Out,
  };
}

const network: IDisplayComponent = {
  type: EParseTxComponentType.Network,
  label: 'Network',
  networkId: 'ltc--0',
};

describe('tagDisplayComponentPriceCurrency', () => {
  it('marks the price of a token the request returned as US dollars', () => {
    const components = [network, tokenComponent(parsedToken('42.5'))];

    const tagged = tagDisplayComponentPriceCurrency(components);

    expect((tagged[1] as IDisplayComponentToken).token).toMatchObject({
      price: '42.5',
      currency: 'usd',
    });
    // The rest of the page is the same lines.
    expect(tagged[0]).toBe(components[0]);
  });

  it('marks an approval and the tokens listed under a line of assets', () => {
    const approval = {
      type: EParseTxComponentType.Approve,
      label: 'Approve',
      token: parsedToken('1.01'),
      amountParsed: '5',
      isEditable: true,
      isInfiniteAmount: false,
      networkId: 'evm--1',
      showNetwork: false,
    } as IDisplayComponentApprove;
    const assets: IDisplayComponentAssets = {
      type: EParseTxComponentType.Assets,
      label: 'Assets',
      assets: [tokenComponent(parsedToken('3'))],
    };

    const tagged = tagDisplayComponentPriceCurrency([approval, assets]);

    expect((tagged[0] as IDisplayComponentApprove).token.currency).toBe('usd');
    expect(
      (
        (tagged[1] as IDisplayComponentAssets)
          .assets[0] as IDisplayComponentToken
      ).token.currency,
    ).toBe('usd');
  });

  it('keeps a currency the reply names itself', () => {
    const token = { ...parsedToken('300'), currency: 'cny' };

    const tagged = tagDisplayComponentPriceCurrency([tokenComponent(token)]);

    expect((tagged[0] as IDisplayComponentToken).token.currency).toBe('cny');
  });

  it('returns the same lines when no token carries a price', () => {
    const components = [network, tokenComponent(parsedToken())];

    expect(tagDisplayComponentPriceCurrency(components)).toBe(components);
  });
});
