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

  // The node's view; each head read takes the next of `heads`
  function mockChain({
    receipt = receiptOf(),
    chainId = '0x1',
    block = { number: '0x5', hash: BLOCK },
    heads = ['0x9'],
    count = '0x8',
  }: {
    receipt?: unknown;
    chainId?: string;
    block?: unknown;
    heads?: string[];
    count?: string;
  }) {
    let headReads = 0;
    mockRpc.mockImplementation(async ({ request }) => {
      switch (request.method) {
        case 'eth_chainId':
          return [chainId];
        case 'eth_blockNumber':
          headReads += 1;
          return [heads[Math.min(headReads, heads.length) - 1]];
        case 'eth_getTransactionCount':
          return [count];
        case 'eth_getTransactionReceipt':
          return [receipt];
        case 'eth_getBlockByNumber':
          return [block];
        default:
          return [undefined];
      }
    });
  }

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
    [
      'its block was reorged out',
      { block: { number: '0x5', hash: `0x${'d'.repeat(64)}` } },
    ],
  ])('cannot tell when %s', async (_case, chain) => {
    mockChain(chain);
    await expect(
      createEarnFundingTxReaders({ networkId, address }).readTx(TX),
    ).resolves.toBe('unreadable');
  });

  it('takes no receipt as none only from a node as far along as the nonce read', async () => {
    // The nonce comes from head 9; the next node is at 8, the one after at 9
    mockChain({ receipt: null, heads: ['0x9', '0x8', '0x9'] });
    const readers = createEarnFundingTxReaders({ networkId, address });
    await expect(readers.readConfirmedNonce()).resolves.toBe(8);
    await expect(readers.readTx(TX)).resolves.toBe('unreadable');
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
