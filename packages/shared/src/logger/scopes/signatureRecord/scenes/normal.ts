import type { classifyStorageError } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export class NormalScene extends BaseScene {
  @LogToLocal({ level: 'error' })
  public failToCreateSignedTransaction({
    category,
  }: {
    category: ReturnType<typeof classifyStorageError>;
  }) {
    return [{ category }];
  }

  @LogToLocal({ level: 'error' })
  public failToCreateSignedMessage({
    category,
  }: {
    category: ReturnType<typeof classifyStorageError>;
  }) {
    return [{ category }];
  }

  @LogToLocal({ level: 'error' })
  public failToAddConnectedSite({
    category,
  }: {
    category: ReturnType<typeof classifyStorageError>;
  }) {
    return [{ category }];
  }
}
