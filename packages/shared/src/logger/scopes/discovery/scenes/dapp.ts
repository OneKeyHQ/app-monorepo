import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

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

// A bridge method is also dApp input. Never forward arbitrary method names,
// origins, RPC parameters or modal contents to diagnostic archives.
const diagnosticMethods = new Set([
  'eth_sign',
  'personal_sign',
  'eth_signTypedData',
  'eth_signTypedData_v1',
  'eth_signTypedData_v3',
  'eth_signTypedData_v4',
  'eth_sendTransaction',
  'eth_requestAccounts',
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
]);

function requestMetadata({ data }: IJsBridgeMessagePayload) {
  const method = (data as { method?: unknown } | null)?.method;
  return {
    method:
      typeof method === 'string' && diagnosticMethods.has(method)
        ? method
        : 'other',
  };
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
    return requestMetadata(params.request);
  }

  @LogToLocal({ level: 'info' })
  public dappRequest(params: { request: IJsBridgeMessagePayload }) {
    return requestMetadata(params.request);
  }

  @LogToLocal({ level: 'info' })
  public dappRequestNotSupport(params: { request: IJsBridgeMessagePayload }) {
    return requestMetadata(params.request);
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
