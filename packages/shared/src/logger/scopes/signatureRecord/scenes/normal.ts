import { devOnlyData } from '@onekeyhq/shared/src/utils/devModeUtils';
import type {
  IBaseConnectedSite,
  ICreateSignedMessageParams,
  ICreateSignedTransactionParams,
  ISignatureDeviceLookupResult,
} from '@onekeyhq/shared/types/signatureRecord';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export type ISignedMessageDecodeFailure =
  | 'invalid_json'
  | 'unsupported_version'
  | 'invalid_structure'
  | 'invalid_field_type';

export class NormalScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  public messageSignerLookup(
    attempt: 'initial' | 'retry',
    status: ISignatureDeviceLookupResult['status'] | 'request_failed',
  ) {
    return [attempt, status];
  }

  @LogToLocal({ level: 'warn' })
  public failToDecodeSignedMessageContext(reason: ISignedMessageDecodeFailure) {
    return [reason];
  }

  @LogToLocal({ level: 'warn' })
  public failToSerializeExternalSignedPayload() {
    return ['external_signed_payload_serialization_failed'];
  }

  @LogToLocal({ level: 'error' })
  public failToCreateSignedTransaction({
    params,
    error,
  }: {
    params: ICreateSignedTransactionParams;
    error: string;
  }) {
    return [params, devOnlyData(error)];
  }

  @LogToLocal({ level: 'error' })
  public failToCreateSignedMessage({
    params,
    error,
  }: {
    params: ICreateSignedMessageParams;
    error: string;
  }) {
    return [params, devOnlyData(error)];
  }

  @LogToLocal({ level: 'error' })
  public failToAddConnectedSite({
    params,
    error,
  }: {
    params: IBaseConnectedSite;
    error: string;
  }) {
    return [params, devOnlyData(error)];
  }
}
