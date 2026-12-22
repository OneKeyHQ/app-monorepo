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

export class InstallScene extends BaseScene {
  @LogToServer({ level: 'info', waitForServer: true })
  @LogToLocal({ level: 'info' })
  private installAttribution(params: IInstallAttributionParams) {
    return params;
  }

  public reportGooglePlayInstallAttribution(
    params: IInstallAttributionParams,
  ): Promise<void> {
    return this.installAttribution(params) as unknown as Promise<void>;
  }

  public reportAppClipInstallAttribution(
    params: IAppClipInstallAttributionParams,
  ): Promise<void> {
    return this.installAttribution(params) as unknown as Promise<void>;
  }

  public reportDirectInstallAttribution(
    params: IDirectInstallAttributionParams,
  ): Promise<void> {
    return this.installAttribution(params) as unknown as Promise<void>;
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
