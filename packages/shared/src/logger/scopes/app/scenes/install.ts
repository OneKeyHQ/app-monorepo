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
  step: string;
  code?: number;
  delivery?: string;
  error?: string;
  handled?: boolean;
  installedAt?: number;
  installer?: string;
  reason?: string;
  session?: string;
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
