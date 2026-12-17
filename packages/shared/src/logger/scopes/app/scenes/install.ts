/* cspell:ignore gbraid gclid wbraid */
import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

export type IInstallAttributionParams = {
  clickId?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmId?: string;
  utmMedium?: string;
  utmSource?: string;
  utmTerm?: string;
};

type IGooglePlayInstallAttributionParams = IInstallAttributionParams & {
  $insertId?: string;
  $timestamp?: number;
  gadSource?: string;
  gbraid?: string;
  gclid?: string;
  wbraid?: string;
};

export type IAppClipInstallAttributionParams = IInstallAttributionParams & {
  campaignId?: string;
  experience?: string;
  firstOpenedAt?: string;
  lastAction?: string;
  route?: string;
  selectedAddress?: string;
  selectedIsNative?: boolean;
  selectedNetwork?: string;
  selectedSymbol?: string;
  shortLinkPath?: string;
  shortLinkVersion?: number;
};

export type IAppleAdsAttributionLogParams = {
  step:
    | 'start'
    | 'skip'
    | 'request_token'
    | 'exchange_start'
    | 'retry'
    | 'error'
    | 'handled';
  code?: number;
  installedAt?: number;
  installer?:
    | 'appStore'
    | 'testFlight'
    | 'other'
    | 'playStore'
    | 'huaweiAppGallery'
    | 'unknown'
    | 'error';
  reason?:
    | 'travel_mode'
    | 'unsupported_native'
    | 'already_handled'
    | 'invalid_installed_at'
    | 'future_installed_at'
    | 'install_too_old'
    | 'token_request_failed'
    | 'empty_token'
    | 'exchange_request_failed'
    | 'token_rejected'
    | 'token_rejected_limit'
    | 'permanent_400'
    | 'incomplete_exchange'
    | 'non_ios_store'
    | 'non_main_thread'
    | 'e2e';
  session?: 'ready' | 'tokenRejected' | 'settled';
  tokenLength?: number;
};

export class InstallScene extends BaseScene {
  override _emitLog(
    methodName: string,
    args: unknown[],
    metadataList: Parameters<BaseScene['_emitLog']>[2],
  ) {
    const [params] = args;
    if (
      methodName === 'installAttribution' &&
      params &&
      typeof params === 'object' &&
      ('gclid' in params || 'gbraid' in params || 'wbraid' in params)
    ) {
      // Split only ad-tagged installs so click IDs never reach local diagnostics.
      const {
        $insertId: _insertId,
        $timestamp: _timestamp,
        gclid: _gclid,
        gbraid: _gbraid,
        wbraid: _wbraid,
        ...diagnostics
      } = params as IGooglePlayInstallAttributionParams;
      void super._emitLog(
        methodName,
        [diagnostics],
        metadataList.filter(({ type }) => type === 'local'),
      );
      return super._emitLog(
        methodName,
        args,
        metadataList.filter(({ type }) => type === 'server'),
      );
    }
    return super._emitLog(methodName, args, metadataList);
  }

  @LogToServer({ level: 'info', waitForServer: true })
  @LogToLocal({ level: 'info' })
  private installAttribution(params: IInstallAttributionParams) {
    return params;
  }

  public reportGooglePlayInstallAttribution(
    params: IGooglePlayInstallAttributionParams,
  ): Promise<void> {
    return this.installAttribution(params) as unknown as Promise<void>;
  }

  public reportAppClipInstallAttribution(
    params: IAppClipInstallAttributionParams,
  ): Promise<void> {
    return this.installAttribution(params) as unknown as Promise<void>;
  }

  @LogToLocal({ level: 'info' })
  public appleAdsAttribution(params: IAppleAdsAttributionLogParams) {
    return params;
  }

  @LogToLocal({ level: 'error' })
  public test(a: string, b: number) {
    return [a, b];
  }

  @LogToLocal({ level: 'info' })
  public sum(a: number, b: number) {
    return [a, b];
  }
}
