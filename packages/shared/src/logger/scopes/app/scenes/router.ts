import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

import type { ILoggerUtmParams } from '../../../utmParams';

export class RouterScene extends BaseScene {
  @LogToLocal()
  public switchTab(route: string) {
    return { route };
  }

  @LogToLocal()
  public switchTabDone(route: string) {
    return { route };
  }

  @LogToLocal()
  public pushRoute(params: {
    action: string;
    address?: string;
    routeName?: string;
  }) {
    // An address of 32 bytes in hex can be search text, which is not logged.
    return /^(?:0x)?[0-9a-f]{41,64}$/i.test(params.address ?? '')
      ? { ...params, address: undefined }
      : params;
  }

  @LogToLocal()
  public navState(params: {
    action: string;
    focusedTab?: string;
    stackDepth?: number;
    topRoute?: string;
  }) {
    return params;
  }

  @LogToLocal()
  public navStateChange(params: {
    tab: string;
    stackDepth: number;
    topRoute?: string;
  }) {
    return params;
  }

  @LogToLocal()
  public pageMounted(pageName: string) {
    return { pageName };
  }

  @LogToServer()
  public utmParamsCaptured(params: ILoggerUtmParams) {
    return params;
  }
}
