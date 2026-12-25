import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import { getErrorLabel } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';
import { NO_LOG_OUTPUT } from '../../../types';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

const WEBLN_PAYMENT_METHODS = new Set(['sendPayment', 'makeInvoice']);
const WEBLN_PAYMENT_SCREENS = new Set(['WeblnSendPayment', 'MakeInvoice']);

const getDappRpcMethod = (request?: IJsBridgeMessagePayload) => {
  const method = (request?.data as { method?: unknown } | undefined)?.method;
  return typeof method === 'string' && /^[\w.:-]{1,64}$/.test(method)
    ? method
    : undefined;
};

const isWeblnPaymentRequest = (request?: IJsBridgeMessagePayload) =>
  request?.scope === IInjectedProviderNames.webln &&
  WEBLN_PAYMENT_METHODS.has(getDappRpcMethod(request) ?? '');

// Users export this log. What a site asks to have signed names accounts, payees
// and amounts, and on nostr it is the text of a private message: an entry says
// which site called which method, not with what.
const describeRequest = (request?: IJsBridgeMessagePayload) => ({
  id: typeof request?.id === 'number' ? request.id : undefined,
  origin: isWeblnPaymentRequest(request) ? undefined : request?.origin,
  scope: request?.scope,
  method: getDappRpcMethod(request),
});

// The requests with an entry. Only they get one at their end, not the calls a
// site repeats all the time.
const loggedRequestIds = new Set<unknown>();

export enum EEnterMethod {
  banner = 'banner',
  trending = 'trending',
  dashboard = 'dashboard',
  search = 'search',
  addressBar = 'addressBar',
  history = 'history',
  bookmark = 'bookmark',
  bookmarkInSearch = 'bookmarkInSearch',
  historyInSearch = 'historyInSearch',
  externalNavigation = 'externalNavigation',
}

export class DappScene extends BaseScene {
  @LogToServer()
  @LogToLocal()
  public enterDapp(params: {
    dappDomain: string;
    dappName: string;
    dappCatalog?: string;
    enterMethod: EEnterMethod;
  }) {
    return {
      ...params,
      dappDomain: uriUtils.sanitizeUrlForTelemetry(params.dappDomain),
      dappName: uriUtils.sanitizeTextForTelemetry(
        params.dappName,
        params.dappDomain,
      ),
    };
  }

  @LogToServer()
  @LogToLocal()
  public dappUse(params: {
    dappName: string;
    dappDomain: string;
    action: 'ConnectWallet' | 'SendTxn';
    network?: string;
    failReason?: string;
  }) {
    return {
      ...params,
      dappDomain: uriUtils.sanitizeUrlForTelemetry(params.dappDomain),
      dappName: uriUtils.sanitizeTextForTelemetry(
        params.dappName,
        params.dappDomain,
      ),
    };
  }

  @LogToLocal({ level: 'info' })
  public dappOpenModal(params: {
    request: IJsBridgeMessagePayload;
    screens: any[];
    params?: any;
  }) {
    const isWebln =
      isWeblnPaymentRequest(params.request) ||
      params.screens.some(
        (s) => typeof s === 'string' && WEBLN_PAYMENT_SCREENS.has(s),
      );
    loggedRequestIds.add(params.request?.id);
    return isWebln
      ? {
          ...describeRequest(params.request),
          origin: undefined,
          screens: params.screens,
        }
      : {
          ...describeRequest(params.request),
          screens: params.screens,
          networkId: (params.params as { networkId?: string } | undefined)
            ?.networkId,
        };
  }

  @LogToLocal({ level: 'info' })
  public dappRequest(params: { request: IJsBridgeMessagePayload }) {
    loggedRequestIds.add(params.request.id);
    return describeRequest(params.request);
  }

  // The size is that of the parameters. A request through WalletConnect has no
  // ID, and a session there only allows signing.
  @LogToLocal({ level: 'info' })
  public dappRequestFinished({
    request,
    error,
    ...result
  }: {
    request: IJsBridgeMessagePayload;
    durationMs: number;
    success: boolean;
    error?: unknown;
  }) {
    if (request.id !== undefined && !loggedRequestIds.delete(request.id)) {
      return NO_LOG_OUTPUT;
    }
    const { params } = (request.data ?? {}) as { params?: unknown };
    return {
      ...describeRequest(request),
      size: JSON.stringify(params)?.length,
      ...result,
      error: result.success ? undefined : getErrorLabel(error),
    };
  }

  @LogToLocal({ level: 'info' })
  public dappRequestNotSupport(params: { request: IJsBridgeMessagePayload }) {
    loggedRequestIds.add(params.request.id);
    return describeRequest(params.request);
  }

  // A signing request refused before any confirm page, because what it would
  // sign could not be tied to the connected network. Says what each chain's
  // node answered, and nothing of the request's payload.
  @LogToLocal({ level: 'warn' })
  public dappSignRefusedOnNetworkCheck(params: {
    origin?: string;
    networkId: string;
    // What the mainnet node, then the connected network's, said of the request.
    onMainnet?: string;
    onConnected?: string;
    // A node could not be asked. The request log has the status and the
    // request ID; the node's own error text is kept out of this one.
    lookupFailed?: boolean;
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal()
  public disconnect(params: {
    dappDomain: string;
    disconnectType: 'Injected' | 'WalletConnect';
    disconnectFrom:
      | 'Browser'
      | 'SettingModal'
      | 'ExtPanel'
      | 'ExtFloatingTrigger';
  }) {
    return {
      ...params,
      dappDomain: uriUtils.sanitizeUrlForTelemetry(params.dappDomain),
    };
  }

  @LogToServer()
  @LogToLocal()
  public enableFloatingIcon(params: { enable: boolean }) {
    return params;
  }

  @LogToLocal()
  public dappRiskDetect(params: {
    riskLevel: EHostSecurityLevel;
    showContinueOperateCheckBox: boolean;
    currentContinueOperate: boolean;
  }) {
    return params;
  }
}
