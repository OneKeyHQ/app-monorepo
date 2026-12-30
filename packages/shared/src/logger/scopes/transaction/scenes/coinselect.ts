import type { IEncodedTxAda } from '@onekeyhq/core/src/chains/ada/types';
import { getErrorLabel } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import type { IAdaComposeTxPlanFailedLog } from '@onekeyhq/shared/src/utils/adaComposeTxPlanDiagnostics';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

import type coinSelectWitness from '@onekeyfe/coinselect/witness';

type ICoinSelectParams = Parameters<typeof coinSelectWitness>[0];

export class CoinSelectScene extends BaseScene {
  @LogToLocal()
  public coinSelectFailed(params: ICoinSelectParams, error?: Error) {
    return {
      utxos: params.utxos.length,
      outputs: params.outputs.length,
      feeRate: params.feeRate,
      network: params.network,
      txType: params.txType,
      baseFee: params.baseFee,
      dustThreshold: params.dustThreshold,
      // The library gives most reasons as a code like NOT-ENOUGH-FUNDS.
      error: /^[A-Z-]+$/.test(error?.message ?? '')
        ? error?.message
        : getErrorLabel(error),
    };
  }

  @LogToLocal()
  public adaEncodedTx(encodedTx: IEncodedTxAda) {
    return {
      inputs: encodedTx.inputs.length,
      outputs: encodedTx.outputs.length,
      size: encodedTx.tx.rawTxHex?.length,
      signOnly: encodedTx.signOnly,
    };
  }

  @LogToLocal({ level: 'error' })
  public adaComposeTxPlanFailed(params: IAdaComposeTxPlanFailedLog) {
    return params;
  }
}
