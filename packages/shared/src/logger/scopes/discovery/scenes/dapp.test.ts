import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
} from '@onekeyhq/shared/src/routes';
import { INVOICE } from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';

import { DappScene } from './dapp';

describe('DappScene WebLN diagnostic sanitization', () => {
  it('omits invoice and accountId from WebLN payment request and modal events', () => {
    const scene = new DappScene();
    const request = {
      origin: 'https://merchant.example',
      scope: IInjectedProviderNames.webln,
      data: { id: 1, method: 'sendPayment', params: INVOICE },
    };

    const requestEvent = scene.dappRequest({ request });
    expect(JSON.stringify(requestEvent)).not.toContain(INVOICE);
    expect(requestEvent).toEqual([
      {
        scope: IInjectedProviderNames.webln,
        method: 'sendPayment',
      },
    ]);

    const modalEvent = scene.dappOpenModal({
      request,
      screens: [
        EModalRoutes.SignatureConfirmModal,
        EModalSignatureConfirmRoutes.WeblnSendPayment,
      ],
      params: {
        paymentRequest: INVOICE,
        accountId: 'hd-1--m/44/0/0',
        networkId: 'lightning--0',
      },
    });
    const serialized = JSON.stringify(modalEvent);
    expect(serialized).not.toContain(INVOICE);
    expect(serialized).not.toContain('hd-1--m/44/0/0');
    expect(modalEvent).toEqual([
      {
        scope: IInjectedProviderNames.webln,
        method: 'sendPayment',
        screens: [
          EModalRoutes.SignatureConfirmModal,
          EModalSignatureConfirmRoutes.WeblnSendPayment,
        ],
      },
    ]);
  });
});

// Users export this log. What a site asks to have signed names accounts, payees
// and amounts, and on nostr it is the text of a private message.
describe('DappScene leaves the payload of a request out of the log', () => {
  const PLAINTEXT = 'meet me at noon';
  const ADDRESS = 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb';
  const request = {
    origin: 'https://app.example',
    scope: IInjectedProviderNames.nostr,
    data: {
      id: 2,
      method: 'encrypt',
      params: { pubkey: ADDRESS, plaintext: PLAINTEXT },
    },
  };
  const described = {
    origin: 'https://app.example',
    scope: IInjectedProviderNames.nostr,
    id: 2,
    method: 'encrypt',
  };

  it.each(['dappRequest', 'dappRequestNotSupport'] as const)(
    'says which site called which method, %s',
    (event) => {
      expect(new DappScene()[event]({ request })).toEqual([described]);
    },
  );

  it('says which screen was opened on which network', () => {
    const screens = [
      EModalRoutes.SignatureConfirmModal,
      EModalSignatureConfirmRoutes.TxConfirmFromDApp,
    ];
    const event = new DappScene().dappOpenModal({
      request,
      screens,
      params: {
        networkId: 'tron--0xcd8690dc',
        accountId: "hd-1--m/44'/195'/0'/0/0",
        encodedTx: { to: ADDRESS, amount: 1_500_000 },
      },
    });
    expect(event).toEqual([
      { ...described, screens, networkId: 'tron--0xcd8690dc' },
    ]);
  });

  it('takes a request without data', () => {
    expect(new DappScene().dappRequest({ request: {} })).toEqual([{}]);
  });
});
