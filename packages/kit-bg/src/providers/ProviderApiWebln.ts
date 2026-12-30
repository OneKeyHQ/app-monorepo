import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';
import BigNumber from 'bignumber.js';
import { pick } from 'lodash';

import {
  backgroundClass,
  providerApiMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EDAppConnectionModal,
  EModalRoutes,
  EModalSignatureConfirmRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  getLightningInvoiceNetwork,
  normalizeLightningInput,
} from '@onekeyhq/shared/src/utils/lnUrlUtils';
import type {
  IRequestInvoiceArgs,
  IRequestInvoiceResponse,
  ISignMessageResponse,
  IVerifyMessageArgs,
} from '@onekeyhq/shared/types/lightning/webln';
import { EMessageTypesCommon } from '@onekeyhq/shared/types/message';

import ProviderApiBase from './ProviderApiBase';

import type { IProviderBaseBackgroundNotifyInfo } from './ProviderApiBase';
import type {
  IJsBridgeMessagePayload,
  IJsonRpcRequest,
} from '@onekeyfe/cross-inpage-provider-types';

@backgroundClass()
class ProviderApiWebln extends ProviderApiBase {
  public providerName = IInjectedProviderNames.webln;

  public override notifyDappAccountsChanged(
    info: IProviderBaseBackgroundNotifyInfo,
  ): void {
    const data = () => {
      const result = {
        method: 'wallet_events_accountChanged',
        params: {
          accounts: undefined,
        },
      };
      return result;
    };

    info.send(data, info.targetOrigin);
  }

  public override notifyDappChainChanged(): void {
    // noop
  }

  public async rpcCall(request: IJsBridgeMessagePayload): Promise<any> {
    console.log('webln rpcCall: ', request);
    return Promise.resolve();
  }

  _getAccountsInfo = async (request: IJsBridgeMessagePayload) => {
    const accountsInfo =
      await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
        request,
      );
    if (!accountsInfo) {
      throw web3Errors.provider.unauthorized();
    }
    return accountsInfo;
  };

  // WEBLN API
  @providerApiMethod()
  public async enable(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    try {
      const accountsInfo = await this._getAccountsInfo(request);
      if (accountsInfo.length > 0) {
        return { enabled: true };
      }
      throw web3Errors.provider.unauthorized();
    } catch (_e) {
      await this.backgroundApi.serviceDApp.openConnectionModal(request);
      const accountsInfo = await this._getAccountsInfo(request);
      return { enabled: accountsInfo.length > 0 };
    }
  }

  @providerApiMethod()
  public async getInfo() {
    return Promise.resolve({
      node: {
        alias: 'OneKey',
      },
      methods: [
        'getInfo',
        'makeInvoice',
        'sendPayment',
        'signMessage',
        'verifyMessage',
        'on',
        'off',
        'getBalance',
      ],
      supports: ['lightning'],
    });
  }

  private _sanitizePaymentRequest(
    request: IJsBridgeMessagePayload,
  ): IJsBridgeMessagePayload {
    const data = request.data as { method?: unknown; id?: unknown } | undefined;
    return {
      ...request,
      data:
        data && typeof data === 'object'
          ? pick(data, ['method', 'id'])
          : undefined,
    };
  }

  @providerApiMethod()
  public async makeInvoice(request: IJsBridgeMessagePayload) {
    const sanitizedRequest = this._sanitizePaymentRequest(request);
    defaultLogger.discovery.dapp.dappRequest({ request: sanitizedRequest });
    const { accountInfo: { accountId, networkId } = {} } = (
      await this._getAccountsInfo(request)
    )[0];
    try {
      const params = pick(
        (request.data as IJsonRpcRequest)?.params as
          | IRequestInvoiceArgs
          | undefined,
        [
          'amount',
          'defaultAmount',
          'minimumAmount',
          'maximumAmount',
          'defaultMemo',
        ],
      );
      const { paymentRequest, paymentHash } =
        (await this.backgroundApi.serviceDApp.openModal({
          request: sanitizedRequest,
          screens: [
            EModalRoutes.DAppConnectionModal,
            EDAppConnectionModal.MakeInvoice,
          ],
          params: { ...params, accountId, networkId },
        })) as IRequestInvoiceResponse;
      return { paymentRequest, paymentHash, rHash: paymentHash };
    } catch (e) {
      console.error(
        'webln.makeInvoice error:',
        e instanceof Error ? e.name : 'unknown',
      );
      throw e;
    }
  }

  @providerApiMethod()
  public async sendPayment(request: IJsBridgeMessagePayload) {
    const sanitizedRequest = this._sanitizePaymentRequest(request);
    defaultLogger.discovery.dapp.dappRequest({ request: sanitizedRequest });
    const { accountInfo: { accountId, networkId } = {} } = (
      await this._getAccountsInfo(request)
    )[0];
    const input = (request.data as IJsonRpcRequest)?.params;
    if (typeof input !== 'string') throw web3Errors.rpc.invalidInput();
    const paymentRequest = normalizeLightningInput(input);
    const invoiceNetwork = getLightningInvoiceNetwork(paymentRequest);
    const { lightning, tlightning } = getNetworkIdsMap();
    if (
      !invoiceNetwork ||
      networkId !== (invoiceNetwork === 'testnet' ? tlightning : lightning)
    ) {
      throw web3Errors.rpc.invalidInput();
    }
    try {
      const txid = (await this.backgroundApi.serviceDApp.openModal({
        request: sanitizedRequest,
        screens: [
          EModalRoutes.SignatureConfirmModal,
          EModalSignatureConfirmRoutes.WeblnSendPayment,
        ],
        params: {
          paymentRequest,
          networkId,
          accountId,
        },
      })) as string;
      const invoice =
        await this.backgroundApi.serviceLightning.fetchSpecialInvoice({
          paymentHash: txid,
          networkId: networkId ?? '',
          accountId: accountId ?? '',
        });
      return { preimage: invoice.payment_preimage };
    } catch (e) {
      console.error(
        'webln.sendPayment error:',
        e instanceof Error ? e.name : 'unknown',
      );
      throw e;
    }
  }

  @providerApiMethod()
  public async signMessage(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { accountInfo: { accountId, networkId } = {} } = (
      await this._getAccountsInfo(request)
    )[0];
    try {
      const message = (request.data as IJsonRpcRequest)?.params as string;
      if (typeof message !== 'string') {
        throw web3Errors.rpc.invalidInput();
      }

      const signature =
        await this.backgroundApi.serviceDApp.openSignMessageModal({
          request,
          unsignedMessage: {
            type: EMessageTypesCommon.SIMPLE_SIGN,
            message,
          },
          accountId: accountId ?? '',
          networkId: networkId ?? '',
        });
      if (process.env.NODE_ENV !== 'production') {
        console.log('webln.signMessage: ', message, signature);
      }

      return JSON.parse(signature as any) as ISignMessageResponse;
    } catch (e) {
      console.error(`webln.signMessage error: `, e);
      throw e;
    }
  }

  @providerApiMethod()
  public async verifyMessage(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { accountInfo: { accountId, networkId } = {} } = (
      await this._getAccountsInfo(request)
    )[0];
    try {
      const { message, signature } = (request.data as IJsonRpcRequest)
        ?.params as IVerifyMessageArgs;
      if (typeof message !== 'string' || typeof signature !== 'string') {
        throw web3Errors.rpc.invalidInput();
      }
      const result = await this.backgroundApi.serviceLightning.verifyMessage({
        accountId: accountId ?? '',
        networkId: networkId ?? '',
        message,
        signature,
      });
      console.log('webln.verifyMessage: ', message, signature);
      if (!result.isValid) {
        throw new OneKeyLocalError('Invalid signature');
      }
      return result.isValid;
    } catch (e) {
      console.error(`webln.verifyMessage error: `, e);
      throw e;
    }
  }

  @providerApiMethod()
  public async lnurl(request: IJsBridgeMessagePayload) {
    // Older injected providers can still call this method directly.
    await this._getAccountsInfo(request);
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  public async getBalance(request: IJsBridgeMessagePayload) {
    const { accountInfo: { accountId, networkId } = {} } = (
      await this._getAccountsInfo(request)
    )[0];

    if (accountId && networkId) {
      const accountInfo =
        await this.backgroundApi.serviceAccountProfile.fetchAccountDetails({
          accountId,
          networkId,
        });
      return {
        balance: new BigNumber(accountInfo.balance ?? 0).toNumber(),
        currency: 'sats',
      };
    }
  }
}

export default ProviderApiWebln;
