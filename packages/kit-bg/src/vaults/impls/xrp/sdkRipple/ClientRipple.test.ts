/*
yarn jest packages/kit-bg/src/vaults/impls/xrp/sdkRipple/ClientRipple.test.ts

Covers the custom RPC broadcast verdict (OK-70011): rippled answers `submit`
with a hash for every well-formed blob, so the preliminary engine result is
what tells a tx the node took from one it refused.
*/
import { ClientRipple } from './ClientRipple';

const TX_HASH = '0123456789ABCDEF'.repeat(4);

function buildClient(submitResult: {
  engine_result?: string;
  engine_result_message?: string;
}) {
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

  it.each([
    [
      'past its LastLedgerSequence',
      'tefMAX_LEDGER',
      'Ledger sequence too high.',
    ],
    [
      'behind the account sequence',
      'tefPAST_SEQ',
      'This sequence number has already passed.',
    ],
    ['malformed', 'temBAD_FEE', 'Invalid fee, negative or not XRP.'],
    ['not relayed by this node', 'telINSUF_FEE_P', 'Fee insufficient.'],
  ])(
    'throws the engine result of a tx the node refused as %s (%s)',
    async (_description, engineResult, engineResultMessage) => {
      const { client } = buildClient({
        engine_result: engineResult,
        engine_result_message: engineResultMessage,
      });

      await expect(client.broadcastTransaction('1200')).rejects.toThrow(
        `${engineResult}: ${engineResultMessage}`,
      );
    },
  );
});
