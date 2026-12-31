import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export class RevokeScene extends BaseScene {
  // A step of a revoke failed and the flow went on without it. Only which
  // step, on which network, and the kind of error: never an address, a tx or
  // the text of the error, which can carry them.
  @LogToLocal()
  public stepFailed({
    step,
    networkId,
    error,
  }: {
    step: string;
    networkId: string | undefined;
    error: unknown;
  }) {
    const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
    return {
      step,
      networkId,
      errorName: typeof name === 'string' ? name : undefined,
      errorCode: typeof code === 'number' ? code : undefined,
    };
  }
}
