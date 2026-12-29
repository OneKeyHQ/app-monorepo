/*
yarn jest packages/kit-bg/src/vaults/impls/xrp/sdkRipple/ClientRipple.test.ts

Covers the custom RPC broadcast verdict (OK-70011): rippled answers `submit`
with a hash for every well-formed blob, so the preliminary engine result is
what tells a tx the node took from one it refused. A tel result is only a
refusal when the node did not keep the tx to retry it.
*/
import { ClientRipple } from './ClientRipple';

const TX_HASH = '0123456789ABCDEF'.repeat(4);

type ISubmitFlags = {
  accepted?: boolean;
  applied?: boolean;
  broadcast?: boolean;
  kept?: boolean;
  queued?: boolean;
};

// What rippled reports for a blob it holds in its local retry list: every
// well-formed tx sent to `submit` is kept, whatever its engine result.
const KEPT_TO_RETRY: ISubmitFlags = {
  accepted: true,
  applied: false,
  broadcast: false,
  kept: true,
  queued: false,
};
const NOT_KEPT: ISubmitFlags = {
  ...KEPT_TO_RETRY,
  accepted: false,
  kept: false,
};
// A server that sends none of the flags.
const NOT_REPORTED: ISubmitFlags = {};

function buildClient(
  submitResult: {
    engine_result?: string;
    engine_result_message?: string;
  } & ISubmitFlags,
) {
  const client = new ClientRipple({ url: 'https://xrp-rpc.invalid' });
  const call = jest
    .spyOn(client.rpc, 'call')
    .mockResolvedValue({ ...submitResult, tx_json: { hash: TX_HASH } });
  return { client, call };
}

describe('ClientRipple.broadcastTransaction', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('submits the signed blob', async () => {
    const { client, call } = buildClient({ engine_result: 'tesSUCCESS' });

    await client.broadcastTransaction('1200');

    expect(call).toHaveBeenCalledWith('submit', [{ tx_blob: '1200' }]);
  });

  it.each([
    ['applied', 'tesSUCCESS'],
    ['queued', 'terQUEUED'],
    ['held for an earlier sequence', 'terPRE_SEQ'],
    ['applied with a failure that claims the fee', 'tecUNFUNDED_PAYMENT'],
    ['already applied', 'tefALREADY'],
  ])(
    'returns the hash of a tx the node %s (%s)',
    async (_description, engineResult) => {
      const { client } = buildClient({ engine_result: engineResult });

      expect(await client.broadcastTransaction('1200')).toBe(TX_HASH);
    },
  );

  it('returns the hash of a tx a loaded node kept to retry (telINSUF_FEE_P)', async () => {
    const { client } = buildClient({
      engine_result: 'telINSUF_FEE_P',
      engine_result_message: 'Fee insufficient.',
      ...KEPT_TO_RETRY,
    });

    expect(await client.broadcastTransaction('1200')).toBe(TX_HASH);
  });

  it.each([
    [
      'past its LastLedgerSequence',
      'tefMAX_LEDGER',
      'Ledger sequence too high.',
      NOT_REPORTED,
    ],
    [
      'behind the account sequence',
      'tefPAST_SEQ',
      'This sequence number has already passed.',
      NOT_REPORTED,
    ],
    [
      'malformed',
      'temBAD_FEE',
      'Invalid fee, negative or not XRP.',
      NOT_REPORTED,
    ],
    [
      'not relayed by a node that reports no retry',
      'telINSUF_FEE_P',
      'Fee insufficient.',
      NOT_REPORTED,
    ],
    [
      'not relayed and not kept',
      'telINSUF_FEE_P',
      'Fee insufficient.',
      NOT_KEPT,
    ],
    // The node keeps an expired tx like any other, but no retry can apply it.
    [
      'past its LastLedgerSequence although kept',
      'tefMAX_LEDGER',
      'Ledger sequence too high.',
      KEPT_TO_RETRY,
    ],
  ])(
    'throws the engine result of a tx the node refused as %s (%s)',
    async (_description, engineResult, engineResultMessage, flags) => {
      const { client } = buildClient({
        engine_result: engineResult,
        engine_result_message: engineResultMessage,
        ...flags,
      });

      await expect(client.broadcastTransaction('1200')).rejects.toThrow(
        `${engineResult}: ${engineResultMessage}`,
      );
    },
  );
});
