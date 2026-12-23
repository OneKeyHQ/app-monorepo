import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { JsonRPCRequest } from '@onekeyhq/shared/src/request/JsonRPCRequest';

type IRippleSubmitResult = {
  engine_result?: string;
  engine_result_message?: string;
  // Whether the node applied, queued, relayed or kept the tx. Not sent by
  // every server.
  accepted?: boolean;
  tx_json: {
    hash: string;
  };
};

// rippled answers `submit` with a hash for every well-formed blob; the
// preliminary engine result is what says whether the tx can still land. tem
// (malformed) and tef (can no longer apply) mean it went nowhere. tefALREADY
// is the one tef that is not a refusal: the same tx is already in the ledger.
// tel is local to this node: it neither applied nor relayed the tx, but it
// may keep the tx and retry it by itself, e.g. a fee below its load cost
// once the load drops. A tel tx the node accepted can therefore still
// execute, so it is reported as sent and left to getDroppedPendingTxs to
// settle. `accepted` does not excuse a tef: the node keeps an expired tx
// like any other.
function isSubmitRefused({
  engine_result: engineResult,
  accepted,
}: IRippleSubmitResult): boolean {
  if (!engineResult || engineResult === 'tefALREADY') {
    return false;
  }
  if (engineResult.startsWith('tel')) {
    return accepted !== true;
  }
  return engineResult.startsWith('tem') || engineResult.startsWith('tef');
}

export class ClientRipple {
  readonly rpc: JsonRPCRequest;

  constructor({ url }: { url: string }) {
    this.rpc = new JsonRPCRequest(url);
  }

  async getBlockHeight(): Promise<{ blockHeight: number }> {
    const resp = await this.rpc.call<{
      ledger_current_index: number;
      status: string;
    }>('ledger_current', []);
    return {
      blockHeight: resp.ledger_current_index,
    };
  }

  async broadcastTransaction(rawTx: string): Promise<string> {
    const result = await this.rpc.call<IRippleSubmitResult>('submit', [
      { tx_blob: rawTx },
    ]);
    if (isSubmitRefused(result)) {
      throw new OneKeyLocalError(
        [result.engine_result, result.engine_result_message]
          .filter(Boolean)
          .join(': '),
      );
    }
    return result.tx_json.hash;
  }
}
