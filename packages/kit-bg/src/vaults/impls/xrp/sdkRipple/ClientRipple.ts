import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { JsonRPCRequest } from '@onekeyhq/shared/src/request/JsonRPCRequest';

// rippled answers `submit` with a hash for every well-formed blob; the
// preliminary engine result is what says whether the node took the tx. tem
// (malformed), tef (can never apply) and tel (neither applied nor relayed by
// this node) all mean the tx went nowhere. tefALREADY is the one tef that is
// not a refusal: the same tx is already in the ledger.
function isSubmitRefused(engineResult: string | undefined): boolean {
  if (!engineResult || engineResult === 'tefALREADY') {
    return false;
  }
  return ['tem', 'tef', 'tel'].some((prefix) =>
    engineResult.startsWith(prefix),
  );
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
    const result = await this.rpc.call<{
      engine_result?: string;
      engine_result_message?: string;
      tx_json: {
        hash: string;
      };
    }>('submit', [{ tx_blob: rawTx }]);
    if (isSubmitRefused(result.engine_result)) {
      throw new OneKeyLocalError(
        [result.engine_result, result.engine_result_message]
          .filter(Boolean)
          .join(': '),
      );
    }
    return result.tx_json.hash;
  }
}
