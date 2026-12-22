/*
yarn jest packages/kit-bg/src/vaults/impls/tron/refBlockUtils.test.ts

A TRON transaction carries no chain id. All that ties it to a chain is the
block it references: the low two bytes of the height and eight bytes of the
block id. Mainnet and the testnets share keys and addresses, so a transaction
built on one is only refused by the others for that reference.
*/
import { createHash } from 'crypto';

import { getTronTxRefBlockState } from './refBlockUtils';

const HEAD = 89_078_673;
const NOW = 1_797_912_654_000;
const BLOCK_MS = 3000;
const nodeDown = new Error('node is down');

// A block id is the 8-byte height followed by 24 bytes of the block hash.
const blockId = (chain: string, height: number) =>
  height.toString(16).padStart(16, '0') +
  createHash('sha256').update(`${chain}:${height}`).digest('hex').slice(16);

const builtOn = (chain: string, height: number) => {
  const id = blockId(chain, height);
  return {
    raw_data: {
      ref_block_bytes: id.slice(12, 16),
      ref_block_hash: id.slice(16, 32),
    },
  };
};

// A node of `chain` at `head`, whose head block is `headAgeMs` old.
function node(chain: string, { head = HEAD, headAgeMs = 1500 } = {}) {
  return jest.fn(async (height?: number) => {
    const number = height ?? head;
    return number > head || number < 0
      ? undefined
      : {
          number,
          id: blockId(chain, number),
          timestamp: NOW - headAgeMs - (head - number) * BLOCK_MS,
        };
  });
}

const stateOn = (
  getBlock: ReturnType<typeof node>,
  encodedTx: { raw_data: Record<string, unknown> },
) => getTronTxRefBlockState({ encodedTx, getBlock, now: NOW });

describe('getTronTxRefBlockState', () => {
  it.each([0, 1, 19, 65_535])(
    'knows its own block %s behind the head',
    async (behind) => {
      const mainnet = node('mainnet');
      await expect(
        stateOn(mainnet, builtOn('mainnet', HEAD - behind)),
      ).resolves.toBe('own');
    },
  );

  it('knows its own block whose low bytes are above the head’s', async () => {
    // The head has just rolled over the two-byte counter.
    const mainnet = node('mainnet', { head: 0x03_00_05 });
    await expect(
      stateOn(mainnet, builtOn('mainnet', 0x02_ff_f0)),
    ).resolves.toBe('own');
  });

  it('reads upper-case hex, as nodes that answer in it send it', async () => {
    const tx = builtOn('mainnet', HEAD - 19);
    tx.raw_data.ref_block_bytes = tx.raw_data.ref_block_bytes.toUpperCase();
    tx.raw_data.ref_block_hash = tx.raw_data.ref_block_hash.toUpperCase();
    await expect(stateOn(node('mainnet'), tx)).resolves.toBe('own');
  });

  it.each([0, 1, 19, 40_000])(
    'tells a block %s behind the head on another chain from its own',
    async (behind) => {
      await expect(
        stateOn(node('mainnet'), builtOn('nile', HEAD - behind)),
      ).resolves.toBe('foreign');
    },
  );

  it.each([
    ['mainnet', 1],
    ['mainnet', 20],
    ['nile', 1],
    ['nile', 20],
  ])(
    'cannot tell for a %s block %s ahead of what the node has seen',
    async (chain, ahead) => {
      // The node building a transaction can be ahead of the one asked here.
      await expect(
        stateOn(node('mainnet'), builtOn(chain, HEAD + ahead)),
      ).resolves.toBe('unseen');
    },
  );

  it('rules out a reference further ahead than a fresh node can lag', async () => {
    await expect(
      stateOn(node('mainnet'), builtOn('nile', HEAD + 21)),
    ).resolves.toBe('foreign');
  });

  it('widens what it cannot tell by how old the node’s head is', async () => {
    // Ten minutes stale: about 200 blocks the node may be missing.
    const stale = () => node('mainnet', { headAgeMs: 10 * 60 * 1000 });
    await expect(
      stateOn(stale(), builtOn('mainnet', HEAD + 150)),
    ).resolves.toBe('unseen');
    await expect(stateOn(stale(), builtOn('nile', HEAD + 220))).resolves.toBe(
      'unseen',
    );
    await expect(stateOn(stale(), builtOn('nile', HEAD + 221))).resolves.toBe(
      'foreign',
    );
    // What the node has seen stays certain.
    await expect(stateOn(stale(), builtOn('mainnet', HEAD - 19))).resolves.toBe(
      'own',
    );
    await expect(stateOn(stale(), builtOn('nile', HEAD - 19))).resolves.toBe(
      'foreign',
    );
  });

  it('cannot tell without a head, or a head that says when it was made', async () => {
    const tx = builtOn('nile', HEAD - 19);
    await expect(
      getTronTxRefBlockState({
        encodedTx: tx,
        getBlock: async () => undefined,
        now: NOW,
      }),
    ).resolves.toBe('unseen');
    const undated = node('mainnet');
    await expect(
      getTronTxRefBlockState({
        encodedTx: tx,
        getBlock: async (height) => {
          const block = await undated(height);
          return block && { ...block, timestamp: Number.NaN };
        },
        now: NOW,
      }),
    ).resolves.toBe('unseen');
  });

  it('rules out a reference a young chain has no block for', async () => {
    await expect(
      stateOn(node('nile', { head: 100 }), builtOn('mainnet', 65_000)),
    ).resolves.toBe('foreign');
  });

  it.each([
    { ref_block_bytes: 'e1', ref_block_hash: '8183d792c050642d' },
    { ref_block_bytes: 'e1ba', ref_block_hash: '8183d792' },
    { ref_block_bytes: 'zzzz', ref_block_hash: '8183d792c050642d' },
    { ref_block_bytes: 0xe1_ba, ref_block_hash: '8183d792c050642d' },
    {},
  ])('asks nothing for a reference it cannot read: %p', async (rawData) => {
    const mainnet = node('mainnet');
    await expect(stateOn(mainnet, { raw_data: rawData })).resolves.toBe(
      'unreadable',
    );
    expect(mainnet).not.toHaveBeenCalled();
  });

  it('leaves a failing node to the caller', async () => {
    await expect(
      getTronTxRefBlockState({
        encodedTx: builtOn('mainnet', HEAD - 19),
        getBlock: () => Promise.reject(nodeDown),
        now: NOW,
      }),
    ).rejects.toThrow('node is down');
  });
});
