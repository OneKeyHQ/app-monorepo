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
  web_instance_id?: string;
  click_id?: string;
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

export type IDirectInstallChannel = 'win' | 'macosARM' | 'macosX86' | 'apk';

export type IDirectInstallAttributionParams = IInstallAttributionParams & {
  attributionSource: 'direct_install_inferred';
  installChannel: IDirectInstallChannel;
  $insertId?: string;
  $timestamp?: number;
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
  @LogToServer({ level: 'info', waitForServer: true })
  private installAttribution(params: IInstallAttributionParams) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  private logInstallAttribution(params: IInstallAttributionParams) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public warnInstallAttribution(message: string, reason: string) {
    return [message, reason];
  }

  public reportGooglePlayInstallAttribution(
    params: IGooglePlayInstallAttributionParams,
  ): Promise<void> {
    const {
      $insertId: _insertId,
      $timestamp: _timestamp,
      clickId: _clickId,
      click_id: _webClickId,
      web_instance_id: _webInstanceId,
      gclid: _gclid,
      gbraid: _gbraid,
      wbraid: _wbraid,
      ...localParams
    } = params;
    this.logInstallAttribution(localParams);
    return this.installAttribution(params) as unknown as Promise<void>;
  }

  public reportAppClipInstallAttribution(
    params: IAppClipInstallAttributionParams,
  ): Promise<void> {
    this.logInstallAttribution(params);
    return this.installAttribution(params) as unknown as Promise<void>;
  }

  public reportDirectInstallAttribution(
    params: IDirectInstallAttributionParams,
  ): Promise<void> {
    // Strip transport dedupe fields before writing to local logs so install
    // identifiers do not persist in log files across Reset App.
    const {
      $insertId: _insertId,
      $timestamp: _timestamp,
      ...localParams
    } = params;
    this.logInstallAttribution(localParams);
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
