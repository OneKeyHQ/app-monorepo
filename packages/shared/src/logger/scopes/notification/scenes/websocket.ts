import { devOnlyData } from '@onekeyhq/shared/src/utils/devModeUtils';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export type ICloudSyncPushDisposition =
  | 'hardwareSyncDisabled'
  | 'hardwareCredentialMismatch'
  | 'hardwareSessionMissing'
  | 'hardwareKeyMismatch'
  | 'noEligibleItems'
  | 'noCredential'
  | 'sceneProcessed';

export type ICloudSyncPushLog =
  | {
      stage: 'received';
      itemCount: number;
      suppressedBatches?: number;
    }
  | {
      stage: 'ack';
      result: 'completed' | 'failed';
    }
  | {
      stage: 'processed';
      result:
        | ICloudSyncPushDisposition
        | 'missingKeyHash'
        | 'credentialLookupFailed'
        | 'reconcileFailed'
        | 'returnedWithoutDisposition';
      qrDeletionCount?: number;
    };

export class WebSocketScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  cloudSyncPush(
    params: ICloudSyncPushLog & {
      messageId?: string;
      environment: 'test' | 'prod';
    },
  ) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  logSensitiveMessage(a: number, b: number) {
    return [a, b, devOnlyData('this is a sensitive message')];
  }
}
