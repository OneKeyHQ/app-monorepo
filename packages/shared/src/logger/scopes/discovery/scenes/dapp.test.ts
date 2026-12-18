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

  it('preserves non-WebLN dApp events unchanged', () => {
    const scene = new DappScene();
    const request = {
      origin: 'https://app.example',
      scope: IInjectedProviderNames.ethereum,
      data: { id: 2, method: 'eth_chainId' },
    };
    expect(scene.dappRequest({ request })).toEqual([{ request }]);
  });
});
