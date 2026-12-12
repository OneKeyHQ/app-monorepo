import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import {
  createEarnFundingTxReaders,
  getEarnFundingNonce,
} from './earnFundingTxReaders';

const mockRpc = jest.fn<
  Promise<unknown[]>,
  [{ request: { method: string; params?: unknown[] } }]
>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDApp: {
      proxyRPCCall: (args: Parameters<typeof mockRpc>[0]) => mockRpc(args),
    },
  },
}));

const networkId = 'evm--1';
const address = `0x${'a'.repeat(40)}`;
const TX = `0x${'1'.repeat(64)}`;
const BLOCK = `0x${'b'.repeat(64)}`;
const hdAccount = "hd-1--m/44'/60'/0'/0/0";

const sent = (nonce: number): ISendTxOnSuccessData => ({
  signedTx: { txid: TX, rawTx: '', encodedTx: null },
  decodedTx: {
    txid: TX,
    owner: address,
    signer: address,
    nonce,
    actions: [],
    status: EDecodedTxStatus.Pending,
    networkId,
    accountId: hdAccount,
    extraInfo: null,
  },
});

describe('getEarnFundingNonce', () => {
  it('keeps the nonce of an EVM send this wallet signed', () => {
    expect(
      getEarnFundingNonce({ accountId: hdAccount, networkId }, sent(7)),
    ).toBe(7);
  });

  // An external wallet may sign with another nonce than the one OneKey
  // suggested, so a recheck must not rule the send out by it
  it.each([
    ['an external wallet signed it', 'external--60--0xowner', networkId, 7],
    ['it is not an EVM send', hdAccount, 'btc--0', 7],
    ['the nonce is negative', hdAccount, networkId, -1],
    ['the nonce is not a whole number', hdAccount, networkId, 1.5],
  ])('keeps no nonce when %s', (_case, accountId, sendNetworkId, nonce) => {
    expect(
      getEarnFundingNonce({ accountId, networkId: sendNetworkId }, sent(nonce)),
    ).toBeUndefined();
  });
});

describe('createEarnFundingTxReaders', () => {
  const receiptOf = (overrides: Record<string, unknown> = {}) => ({
    transactionHash: TX,
    from: address,
    status: '0x1',
    blockHash: BLOCK,
    blockNumber: '0x5',
    logs: [],
    ...overrides,
  });

  // The node's view. It has no finalized block to give, as the networks
  // without that tag: no read may ask for one
  function mockChain({
    receipt = receiptOf(),
    chainId = '0x1',
    count = '0x8',
  }: {
    receipt?: unknown;
    chainId?: string;
    count?: string | null;
  }) {
    mockRpc.mockImplementation(async ({ request }) => {
      switch (request.method) {
        case 'eth_chainId':
          return [chainId];
        case 'eth_getTransactionCount':
          return [count];
        case 'eth_getTransactionReceipt':
          return [receipt];
        case 'eth_getBlockByNumber':
          return [null];
        default:
          return [undefined];
      }
    });
  }
  const askedMethods = () =>
    mockRpc.mock.calls.map(([{ request }]) => request.method);

  beforeEach(() => {
    mockRpc.mockReset();
  });

  it.each([
    ['0x1', 'executed'],
    ['0x0', 'reverted'],
  ])('reads a canonical receipt with status %s as %s', async (status, read) => {
    mockChain({ receipt: receiptOf({ status }) });
    await expect(
      createEarnFundingTxReaders({ networkId, address }).readTx(TX),
    ).resolves.toBe(read);
  });

  // A read that cannot be trusted is never taken as "no receipt", which
  // would let a recheck release a send that ran
  it.each([
    ['the node is on another chain', { chainId: '0x38' }],
    [
      'the receipt is from another sender',
      { receipt: receiptOf({ from: `0x${'c'.repeat(40)}` }) },
    ],
    ['the receipt is malformed', { receipt: receiptOf({ blockHash: '0x1' }) }],
  ])('cannot tell when %s', async (_case, chain) => {
    mockChain(chain);
    await expect(
      createEarnFundingTxReaders({ networkId, address }).readTx(TX),
    ).resolves.toBe('unreadable');
  });

  it('takes no receipt as a send still pending', async () => {
    mockChain({ receipt: null });
    const readers = createEarnFundingTxReaders({ networkId, address });
    await expect(readers.readConfirmedNonce()).resolves.toBe(8);
    await expect(readers.readTx(TX)).resolves.toBe('pending');
  });

  // PR-30 (G3.7) waited for a finalized block here: about 13 minutes on
  // Ethereum, and for ever where the node has no such tag
  it('settles a reverted transaction from its receipt, asking for no finalized block', async () => {
    mockChain({ receipt: receiptOf({ status: '0x0' }) });
    const readers = createEarnFundingTxReaders({ networkId, address });
    await expect(readers.readTx(TX)).resolves.toBe('reverted');
    expect(askedMethods()).not.toContain('eth_getBlockByNumber');
  });

  it('reads the nonce at the latest block, asking for no finalized block', async () => {
    mockChain({ count: '0x8' });
    await expect(
      createEarnFundingTxReaders({ networkId, address }).readConfirmedNonce(),
    ).resolves.toBe(8);
    expect(mockRpc).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          method: 'eth_getTransactionCount',
          params: [address.toLowerCase(), 'latest'],
        }),
      }),
    );
    expect(askedMethods()).not.toContain('eth_getBlockByNumber');
  });

  it('reads no nonce from a reply that has none', async () => {
    mockChain({ count: null });
    await expect(
      createEarnFundingTxReaders({ networkId, address }).readConfirmedNonce(),
    ).resolves.toBeUndefined();
    expect(
      mockRpc.mock.calls.filter(
        ([{ request }]) => request.method === 'eth_getTransactionCount',
      ),
    ).toHaveLength(1);
  });

  it('reads replies a node wraps in JSON-RPC envelopes', async () => {
    mockRpc.mockImplementation(async ({ request }) => {
      switch (request.method) {
        case 'eth_chainId':
          return [{ jsonrpc: '2.0', id: 0, result: '0x1' }];
        case 'eth_getTransactionCount':
          return [{ jsonrpc: '2.0', id: 0, result: '0x8' }];
        case 'eth_getTransactionReceipt':
          return [{ jsonrpc: '2.0', id: 0, result: null }];
        default:
          return [undefined];
      }
    });
    const readers = createEarnFundingTxReaders({ networkId, address });
    await expect(readers.readConfirmedNonce()).resolves.toBe(8);
    await expect(readers.readTx(TX)).resolves.toBe('pending');
  });

  it('reads no nonce from a node on another chain', async () => {
    mockChain({ chainId: '0x38' });
    await expect(
      createEarnFundingTxReaders({ networkId, address }).readConfirmedNonce(),
    ).resolves.toBeUndefined();
  });

  it('asks the node nothing for a send it cannot read', async () => {
    mockChain({});
    const btc = createEarnFundingTxReaders({ networkId: 'btc--0', address });
    await expect(btc.readTx(TX)).resolves.toBe('unreadable');
    await expect(btc.readConfirmedNonce()).resolves.toBeUndefined();
    await expect(
      createEarnFundingTxReaders({ networkId, address }).readTx('0x1234'),
    ).resolves.toBe('unreadable');
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
