/*
yarn jest packages/kit-bg/src/vaults/impls/tron/refBlockUtils.test.ts

A TRON transaction carries no chain id. All that ties it to a chain is the
block it references: the low two bytes of the height and eight bytes of the
block id. Mainnet and the testnets share keys and addresses, so a transaction
built on one is only refused by the others for that reference.
*/
import { createHash } from 'crypto';

import { getTronTxRefBlockState } from './refBlockUtils';

import type { ITronBlockRef } from './refBlockUtils';

const HEAD = 89_078_673;
const NOW = 1_797_912_654_000;
const BLOCK_MS = 3000;
const nodeDown = new Error('node is down');

// A block id is the 8-byte height followed by 24 bytes of the block hash.
const blockId = (chain: string, height: number) =>
  height.toString(16).padStart(16, '0') +
  createHash('sha256').update(`${chain}:${height}`).digest('hex').slice(16);

// A transaction built at NOW, valid for `livesMs`: a minute unless told.
const builtOn = (
  chain: string,
  height: number,
  { livesMs = 60_000 }: { livesMs?: number } = {},
) => {
  const id = blockId(chain, height);
  return {
    raw_data: {
      ref_block_bytes: id.slice(12, 16),
      ref_block_hash: id.slice(16, 32),
      expiration: NOW + livesMs,
    },
  };
};

// A node of `chain` at `head`, whose head block is `headAgeMs` old. Its
// irreversible block trails the head by `solidLag`, 18 on a healthy chain.
function node(
  chain: string,
  { head = HEAD, headAgeMs = 1500, solidLag = 18 } = {},
) {
  return jest.fn(async (at?: number | 'finalized') => {
    const number = at === 'finalized' ? head - solidLag : (at ?? head);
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
) => getTronTxRefBlockState({ encodedTx, getBlock });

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

  it.each([18, 200, 40_000])(
    'tells a block %s behind the head on another chain from its own',
    async (behind) => {
      await expect(
        stateOn(node('mainnet'), builtOn('nile', HEAD - behind)),
      ).resolves.toBe('foreign');
    },
  );

  it.each([0, 1, 17])(
    'cannot tell another chain’s block %s behind the head from one of a fork',
    async (behind) => {
      // Past its irreversible block the node may hold one its chain ends up
      // dropping for the referenced one.
      await expect(
        stateOn(node('mainnet'), builtOn('the winning fork', HEAD - behind)),
      ).resolves.toBe('unseen');
    },
  );

  it('cannot tell on a fork of any length, where the irreversible block stands still', async () => {
    // The node has followed a minority of the producers for 300 blocks.
    const onFork = node('mainnet', { solidLag: 320 });
    await expect(
      stateOn(onFork, builtOn('the winning fork', HEAD - 250)),
    ).resolves.toBe('unseen');
    await expect(stateOn(onFork, builtOn('nile', HEAD - 320))).resolves.toBe(
      'foreign',
    );
  });

  // The node leaves a losing fork after it has answered `answered` lookups.
  it.each([
    [0, 1],
    [0, 2],
    [250, 1],
    [250, 2],
  ])(
    'does not hold a block of a dropped fork, %s behind its head, for the chain’s own after %s lookups',
    async (behind, answered) => {
      const chain = node('mainnet', { head: HEAD + 300 });
      const fork = node('mainnet', { solidLag: 320 });
      const getBlock = jest.fn(async (at?: number | 'finalized') => {
        if (getBlock.mock.calls.length > answered) return chain(at);
        const block = await fork(at);
        return block && block.number > HEAD - 300
          ? { ...block, id: blockId('the losing fork', block.number) }
          : block;
      }) as ReturnType<typeof node>;
      await expect(
        stateOn(getBlock, builtOn('mainnet', HEAD - behind)),
      ).resolves.not.toBe('foreign');
    },
  );

  it.each([
    ['does not show it', () => undefined],
    [
      'shows one whose id is that of another height',
      (block) =>
        block && { ...block, id: blockId('mainnet', block.number - 1) },
    ],
  ] as [string, (block?: ITronBlockRef) => ITronBlockRef | undefined][])(
    'cannot tell which blocks are irreversible when the node %s',
    async (_what, shown) => {
      const mainnet = node('mainnet');
      const getBlock = jest.fn(async (at?: number | 'finalized') =>
        at === 'finalized' ? shown(await mainnet(at)) : mainnet(at),
      );
      await expect(
        stateOn(getBlock, builtOn('nile', HEAD - 40_000)),
      ).resolves.toBe('unseen');
    },
  );

  // The next block with the referenced height bytes is `ahead` past the head,
  // and made `ahead` intervals after it at the earliest. A chain refuses a
  // transaction whose expiration is not past the time of its head.
  describe('a block the node may have yet to see', () => {
    it.each(['mainnet', 'nile'])(
      'cannot tell while a transaction built on %s may outlive it',
      async (chain) => {
        await expect(
          stateOn(node('mainnet'), builtOn(chain, HEAD + 1)),
        ).resolves.toBe('unseen');
        await expect(
          stateOn(
            node('mainnet', { headAgeMs: 0 }),
            builtOn(chain, HEAD + 20, { livesMs: 20 * BLOCK_MS + 1 }),
          ),
        ).resolves.toBe('unseen');
      },
    );

    it('rules it out when the transaction expires by the time it is made', async () => {
      await expect(
        stateOn(
          node('mainnet', { headAgeMs: 0 }),
          builtOn('nile', HEAD + 20, { livesMs: 20 * BLOCK_MS }),
        ),
      ).resolves.toBe('foreign');
    });

    it('cannot tell for a node hours behind, whatever clock it is read by', async () => {
      const twoHoursBehind = node('mainnet', {
        headAgeMs: 2 * 60 * 60 * 1000,
      });
      await expect(
        stateOn(twoHoursBehind, builtOn('mainnet', HEAD + 2400)),
      ).resolves.toBe('unseen');
    });

    it('is not misled by a head on a fork that skipped more slots', async () => {
      // Two minutes of skipped slots: the fork's head is that much later than
      // the block its chain has at the same height.
      const chain = node('mainnet', { headAgeMs: 0, solidLag: 218 });
      const onFork = jest.fn(async (at?: number | 'finalized') => {
        const block = await chain(at);
        return block && block.number > HEAD - 200
          ? { ...block, timestamp: block.timestamp + 40 * BLOCK_MS }
          : block;
      });
      await expect(
        stateOn(
          onFork,
          builtOn('mainnet', HEAD + 20, { livesMs: 20 * BLOCK_MS + 1 }),
        ),
      ).resolves.toBe('unseen');
    });

    it('takes a transaction that lives for a day to outlive a day of blocks', async () => {
      const livesMs = 24 * 60 * 60 * 1000;
      await expect(
        stateOn(node('mainnet'), builtOn('nile', HEAD + 28_800, { livesMs })),
      ).resolves.toBe('unseen');
      await expect(
        stateOn(node('mainnet'), builtOn('nile', HEAD + 28_801, { livesMs })),
      ).resolves.toBe('foreign');
    });

    it.each([undefined, null, '1797912714000', Number.NaN, 0.5])(
      'cannot tell when the transaction expires at %p',
      async (expiration) => {
        const expiringAt = (chain: string) => {
          const tx = builtOn(chain, HEAD - 40_000);
          return { raw_data: { ...tx.raw_data, expiration } };
        };
        await expect(
          stateOn(node('mainnet'), expiringAt('nile')),
        ).resolves.toBe('unseen');
        // What the node has seen stays certain.
        await expect(
          stateOn(node('mainnet'), expiringAt('mainnet')),
        ).resolves.toBe('own');
      },
    );
  });

  it('cannot tell without a head, or from blocks that do not say when they were made', async () => {
    const tx = builtOn('nile', HEAD - 40_000);
    await expect(
      getTronTxRefBlockState({
        encodedTx: tx,
        getBlock: async () => undefined,
      }),
    ).resolves.toBe('unseen');
    for (const timestamp of [Number.NaN, 2 ** 64 * 1000]) {
      const undated = node('mainnet');
      await expect(
        getTronTxRefBlockState({
          encodedTx: tx,
          getBlock: async (height) => {
            const block = await undated(height);
            return block && { ...block, timestamp };
          },
        }),
      ).resolves.toBe('unseen');
    }
  });

  describe('a node that has its head but does not show the referenced block', () => {
    const tx = builtOn('mainnet', HEAD - 40_000);
    const full = node('mainnet');
    const showing = (
      shown: (
        block: NonNullable<Awaited<ReturnType<typeof full>>>,
      ) => Awaited<ReturnType<typeof full>>,
    ) =>
      jest.fn(async (at?: number | 'finalized') => {
        const block = await full(at);
        return at === undefined || !block ? block : shown(block);
      });

    it.each([
      ['returns nothing for it', () => undefined],
      [
        'returns the block of another height',
        (block: { number: number }) => ({
          ...block,
          number: block.number - 1,
          id: blockId('mainnet', block.number - 1),
        }),
      ],
      [
        'returns a block without a whole id',
        (block: { id: string }) => ({ ...block, id: block.id.slice(0, 20) }),
      ],
      [
        'returns a block whose id is that of another height',
        (block: { number: number }) => ({
          ...block,
          id: blockId('mainnet', block.number - 1),
        }),
      ],
    ] as [string, Parameters<typeof showing>[0]][])(
      'cannot tell when it %s',
      async (_what, shown) => {
        await expect(stateOn(showing(shown), tx)).resolves.toBe('unseen');
      },
    );

    it('cannot tell from a head without a whole id', async () => {
      const head = jest.fn(async (at?: number | 'finalized') => {
        const block = await full(at);
        return block && { ...block, id: block.id.slice(0, 20) };
      });
      await expect(stateOn(head, builtOn('mainnet', HEAD))).resolves.toBe(
        'unseen',
      );
    });

    it('cannot tell from a head whose id is that of another height', async () => {
      const head = jest.fn(async (at?: number | 'finalized') => {
        const block = await full(at);
        return block && { ...block, id: blockId('mainnet', block.number - 1) };
      });
      await expect(stateOn(head, builtOn('mainnet', HEAD))).resolves.toBe(
        'unseen',
      );
    });
  });

  it('cannot tell for a reference a young chain has no block for yet', async () => {
    await expect(
      stateOn(node('nile', { head: 100 }), builtOn('mainnet', 65_000)),
    ).resolves.toBe('unseen');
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

  it('needs no irreversible block to know its own, only to rule a chain out', async () => {
    const mainnet = node('mainnet');
    const getBlock = jest.fn(async (at?: number | 'finalized') => {
      if (at === 'finalized') throw nodeDown;
      return mainnet(at);
    });
    await expect(
      stateOn(getBlock, builtOn('mainnet', HEAD - 19)),
    ).resolves.toBe('own');
    await expect(
      stateOn(getBlock, builtOn('nile', HEAD - 40_000)),
    ).resolves.toBe('unseen');
  });

  it('leaves a failing node to the caller', async () => {
    await expect(
      getTronTxRefBlockState({
        encodedTx: builtOn('mainnet', HEAD - 19),
        getBlock: () => Promise.reject(nodeDown),
      }),
    ).rejects.toThrow('node is down');
  });
});
