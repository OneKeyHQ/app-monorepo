import { devOnlyData } from '@onekeyhq/shared/src/utils/devModeUtils';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export class ValidationScene extends BaseScene {
  @LogToLocal({ level: 'error' })
  public failWithUnknownError({
    networkId,
    serverError,
    localError,
  }: {
    networkId: string;
    serverError: string;
    localError: string;
  }) {
    return [networkId, devOnlyData(serverError), devOnlyData(localError)];
  }
}
