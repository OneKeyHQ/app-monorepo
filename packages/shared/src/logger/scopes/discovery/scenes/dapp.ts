import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import type { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

const WEBLN_PAYMENT_METHODS = new Set(['sendPayment', 'makeInvoice']);
const WEBLN_PAYMENT_SCREENS = new Set(['WeblnSendPayment', 'MakeInvoice']);

function getDappRpcMethod(
  request?: IJsBridgeMessagePayload,
): string | undefined {
  const data = request?.data as { method?: unknown } | undefined;
  return typeof data?.method === 'string' ? data.method : undefined;
}

function isWeblnPaymentRequest(request?: IJsBridgeMessagePayload): boolean {
  return (
    request?.scope === IInjectedProviderNames.webln &&
    WEBLN_PAYMENT_METHODS.has(getDappRpcMethod(request) ?? '')
  );
}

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
    return params;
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
    return params;
  }

  @LogToLocal({ level: 'info' })
  public dappOpenModal(params: {
    request: IJsBridgeMessagePayload;
    screens: any[];
    params?: any;
  }) {
    if (
      isWeblnPaymentRequest(params.request) ||
      params.screens.some(
        (screen) =>
          typeof screen === 'string' && WEBLN_PAYMENT_SCREENS.has(screen),
      )
    ) {
      return {
        scope: params.request?.scope,
        method: getDappRpcMethod(params.request),
        screens: params.screens,
      };
    }
    return params;
  }

  @LogToLocal({ level: 'info' })
  public dappRequest(params: { request: IJsBridgeMessagePayload }) {
    if (isWeblnPaymentRequest(params.request)) {
      return {
        scope: params.request.scope,
        method: getDappRpcMethod(params.request),
      };
    }
    return params;
  }

  @LogToLocal({ level: 'info' })
  public dappRequestNotSupport(params: { request: IJsBridgeMessagePayload }) {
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
    return params;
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
