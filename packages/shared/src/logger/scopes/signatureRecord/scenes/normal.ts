import { getErrorLabel } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import type {
  IBaseConnectedSite,
  ICreateSignedMessageParams,
  ICreateSignedTransactionParams,
} from '@onekeyhq/shared/types/signatureRecord';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export class NormalScene extends BaseScene {
  @LogToLocal({ level: 'error' })
  public failToCreateSignedTransaction({
    params: { title, networkId },
    error,
  }: {
    params: ICreateSignedTransactionParams;
    error: unknown;
  }) {
    return { title, networkId, error: getErrorLabel(error) };
  }

  @LogToLocal({ level: 'error' })
  public failToCreateSignedMessage({
    params: { title, networkId },
    error,
  }: {
    params: ICreateSignedMessageParams;
    error: unknown;
  }) {
    return { title, networkId, error: getErrorLabel(error) };
  }

  @LogToLocal({ level: 'error' })
  public failToAddConnectedSite({
    params: { url, networkIds },
    error,
  }: {
    params: IBaseConnectedSite;
    error: unknown;
  }) {
    return { url, networkIds, error: getErrorLabel(error) };
  }
}
