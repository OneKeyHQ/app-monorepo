import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

import type {
  ILoggerUtmParams,
  ILoggerWebOpenParams,
} from '../../../utmParams';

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
    // Bare 32-byte hex is the format of a private key too, so the line leaves
    // such an address out.
    return params.address && isHex64KeyFormat(params.address)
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

  @LogToLocal({ level: 'warn' })
  public extensionExpandTabFallback(
    params:
      | {
          step: 'lookup';
          reason:
            | 'context-query-failed'
            | 'renderer-message-failed'
            | 'renderer-tab-query-failed'
            | 'renderer-tab-id-invalid'
            | 'wallet-tab-query-failed';
        }
      | {
          step: 'wallet-reservation';
          reason: 'session-read-failed' | 'session-write-failed';
        }
      | { step: 'activate'; reason: 'tab-closed' | 'update-failed' }
      | {
          step: 'focus';
          reason: 'window-query-failed' | 'window-update-failed';
        }
      | { step: 'create'; reason: 'tab-create-failed' },
  ) {
    return params;
  }

  @LogToLocal()
  public pageMounted(pageName: string) {
    return { pageName };
  }

  @LogToServer()
  public webToAppOpened(params: ILoggerWebOpenParams) {
    return params;
  }

  @LogToServer()
  public utmParamsCaptured(params: ILoggerUtmParams) {
    return params;
  }
}
