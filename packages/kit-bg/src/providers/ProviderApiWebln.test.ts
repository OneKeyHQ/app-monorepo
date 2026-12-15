import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';
import { bech32 } from 'bech32';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { EModalSignatureConfirmRoutes } from '@onekeyhq/shared/src/routes';
import {
  INVOICE,
  LNURL,
} from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';

import ProviderApiWebln from './ProviderApiWebln';

jest.mock('@onekeyhq/shared/src/background/backgroundUtils', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '@onekeyhq/shared/src/background/backgroundUtils',
  ),
  warningIfNotRunInBackground: jest.fn(),
}));
const mockDappRequest = jest.fn();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    discovery: {
      dapp: {
        dappRequest: (...args: unknown[]) => {
          mockDappRequest(...args);
        },
      },
    },
  },
}));

function setup() {
  const openModal = jest.fn().mockResolvedValue('hash');
  const provider = new ProviderApiWebln({
    backgroundApi: {
      serviceDApp: {
        dAppGetConnectedAccountsInfo: async () => [
          {
            accountInfo: {
              accountId: 'account',
              networkId: getNetworkIdsMap().lightning,
            },
          },
        ],
        openModal,
      },
      serviceLightning: {
        fetchSpecialInvoice: async () => ({ payment_preimage: 'preimage' }),
      },
    },
  });
  const call = (method: string, params?: string) =>
    provider.handleMethods({
      origin: 'https://merchant.example',
      scope: IInjectedProviderNames.webln,
      data: { method, params },
    });
  return { call, openModal };
}

describe('WebLN payment methods', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stops advertising lnurl and rejects direct calls without approval', async () => {
    const { call, openModal } = setup();
    const info = await call('getInfo');
    expect(info.methods).not.toContain('lnurl');
    expect(info.methods).toEqual(
      expect.arrayContaining([
        'makeInvoice',
        'sendPayment',
        'getBalance',
        'signMessage',
        'verifyMessage',
      ]),
    );
    await expect(call('lnurl', LNURL)).rejects.toMatchObject({
      code: web3Errors.provider.unsupportedMethod().code,
    });
    expect(openModal).not.toHaveBeenCalled();
  });

  it.each([
    LNURL,
    'lightning:alice@example.com',
    'lnurlp://example.com/pay',
    bech32.encode('lnbc', Array<number>(120).fill(0), 2000),
  ])('rejects %s before opening a payment modal', async (input) => {
    const { call, openModal } = setup();
    await expect(call('sendPayment', input)).rejects.toMatchObject({
      code: web3Errors.rpc.invalidInput().code,
    });
    expect(openModal).not.toHaveBeenCalled();
  });

  it.each([INVOICE, `lightning:${INVOICE.toUpperCase()}`])(
    'opens the BOLT11 modal without logging invoice or preimage',
    async (input) => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const { call, openModal } = setup();
        await expect(call('sendPayment', input)).resolves.toEqual({
          preimage: 'preimage',
        });
        expect(openModal).toHaveBeenCalledWith(
          expect.objectContaining({
            request: expect.objectContaining({
              data: { method: 'sendPayment' },
            }),
            screens: expect.arrayContaining([
              EModalSignatureConfirmRoutes.WeblnSendPayment,
            ]),
            params: expect.objectContaining({
              paymentRequest: INVOICE,
              accountId: 'account',
            }),
          }),
        );
        const loggedCalls = JSON.stringify(mockDappRequest.mock.calls);
        expect(loggedCalls).not.toContain(INVOICE);
        expect(loggedCalls).not.toContain(INVOICE.toUpperCase());
        expect(logSpy).not.toHaveBeenCalled();
      } finally {
        logSpy.mockRestore();
      }
    },
  );
});
