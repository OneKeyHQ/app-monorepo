/* oxlint-disable @cspell/spellchecker */
import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  PQ_SEPOLIA_NETWORK_ID,
  getPqDemoPresetDeployment,
} from '@onekeyhq/shared/src/config/pqDemo';

import {
  assertPQEvmProvider,
  executeEvmPQDualSignTransaction,
  prepareSepoliaPQAccount,
} from './pqDevnetManager';
import {
  parseSepoliaPayment,
  paymentStatus,
  sepoliaAccount,
  sepoliaSignerPath,
  signSepoliaTransfer,
} from './pqSepolia';

jest.mock('./pqDevnetManager', () => ({
  assertPQEvmProvider: jest.fn(),
  executeEvmPQDualSignTransaction: jest.fn(),
  prepareSepoliaPQAccount: jest.fn(),
}));

jest.mock('../../dbs/simple/mapStore/createMapStore', () => ({
  createMapStore: () => new Map(),
}));

const owner = '0x1111111111111111111111111111111111111111';
const account = '0x2222222222222222222222222222222222222222';
const recipient = '0x3333333333333333333333333333333333333333';
const token = getPqDemoPresetDeployment(11_155_111)?.tokenAddress ?? '';
const hash = ethers.utils.id('test transaction');
const payment = { hash, recipient, units: '1000000' };
const request = {
  accountId: 'test',
  networkId: PQ_SEPOLIA_NETWORK_ID,
  action: 'read',
} as const;
const source = { address: owner, path: "m/44'/60'/2'/0/4" };

describe('Sepolia Quantum Account', () => {
  it('preserves the account and address indexes on the testnet path', () => {
    expect(sepoliaSignerPath(source.path)).toBe("m/44'/1'/2'/0/4");
    expect(() => sepoliaSignerPath('')).toThrow();
    expect(() => sepoliaSignerPath("m/44'/0'/0'/0/0")).toThrow();
  });

  it('rejects other chains, missing accounts and concurrent requests before contacting a device', async () => {
    const device = jest.fn();
    await expect(
      sepoliaAccount({ ...request, networkId: 'evm--1' }, source, device),
    ).rejects.toThrow('Sepolia only');
    const { accountId, networkId } = request;
    const missing = {
      accountId,
      networkId,
      account,
      recipient,
      amount: '1',
      units: '1000000',
      signer: {
        address: owner,
        balance: '1',
        maxFeePerGas: '100',
        maxPriorityFeePerGas: '10',
      },
    };
    const first = signSepoliaTransfer(missing, source, device);
    const second = signSepoliaTransfer(missing, source, device);
    await expect(second).rejects.toThrow('in progress');
    await expect(first).rejects.toThrow('Account changed');
    expect(await sepoliaAccount(request, source, device)).toBeNull();
    expect(device).not.toHaveBeenCalled();
  });

  it('creates once, checks code, pins the Sepolia signer and refuses a stale account or insufficient balance', async () => {
    const selected = { ...request, accountId: 'created' };
    const evmGetAddress = jest
      .fn()
      .mockResolvedValue({ success: true, payload: { address: owner } });
    const device = jest.fn().mockResolvedValue({
      connectId: 'usb',
      deviceId: 'pro2',
      sdk: { evmGetAddress },
    });
    const getCode = jest.fn().mockResolvedValue('0x1234');
    const provider = {
      call: jest.fn(async (tx: { to?: string }) =>
        tx.to ? '0x0f4240' : '0x1234',
      ),
      getCode,
      estimateGas: jest.fn().mockResolvedValue(ethers.BigNumber.from(500_000)),
      getTransactionReceipt: jest.fn().mockResolvedValue(null),
      sendTransaction: jest.fn(),
      getBalance: jest.fn().mockResolvedValue(ethers.BigNumber.from(0)),
    };
    jest
      .mocked(assertPQEvmProvider)
      .mockResolvedValue(
        provider as unknown as ethers.providers.JsonRpcProvider,
      );
    jest
      .mocked(prepareSepoliaPQAccount)
      .mockResolvedValue({ account, balance: ethers.BigNumber.from(0) });
    const create = { ...selected, action: 'create' } as const;
    const read = sepoliaAccount(selected, source, device);
    const creating = sepoliaAccount(create, source, device);
    expect(await read).toBeNull();
    expect(await creating).toMatchObject({
      owner,
      account,
      musdc: '1.0',
      history: [],
    });
    await sepoliaAccount(create, source, device);
    expect(evmGetAddress).toHaveBeenCalledTimes(1);
    expect(evmGetAddress).toHaveBeenCalledWith(
      'usb',
      'pro2',
      expect.objectContaining({
        chainId: 11_155_111,
        path: "m/44'/1'/2'/0/4",
        showOnOneKey: true,
      }),
    );
    const send = {
      accountId: selected.accountId,
      networkId: selected.networkId,
      units: '1000000',
      signer: {
        address: owner,
        balance: '1',
        maxFeePerGas: '100',
        maxPriorityFeePerGas: '10',
      },
      account,
      recipient,
      amount: '1',
    } as const;
    await expect(
      signSepoliaTransfer({ ...send, account: recipient }, source, device),
    ).rejects.toThrow('Account changed');
    await expect(
      signSepoliaTransfer(
        { ...send, amount: '2', units: '2000000' },
        source,
        device,
      ),
    ).rejects.toThrow('Insufficient');
    await expect(
      signSepoliaTransfer({ ...send, units: '999' }, source, device),
    ).rejects.toThrow('amount changed');
    await expect(
      signSepoliaTransfer(
        { ...send, signer: { ...send.signer, address: recipient } },
        source,
        device,
      ),
    ).rejects.toThrow('Account changed');
    getCode.mockResolvedValueOnce('0x4567');
    await expect(signSepoliaTransfer(send, source, device)).rejects.toThrow(
      'account code',
    );
    expect(executeEvmPQDualSignTransaction).not.toHaveBeenCalled();
    jest
      .mocked(executeEvmPQDualSignTransaction)
      .mockRejectedValueOnce(new Error('User cancelled'));
    await expect(signSepoliaTransfer(send, source, device)).rejects.toThrow(
      'User cancelled',
    );
    expect(executeEvmPQDualSignTransaction).toHaveBeenCalledTimes(1);
    expect(executeEvmPQDualSignTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedOwnerAddress: owner,
        amount: '1000000',
        chainId: 11_155_111,
        tokenAddress: token,
        settings: expect.objectContaining({ protocolMode: 'legacy_transfer' }),
      }),
    );
    const signed = {
      rawTx: '0x1234',
      txid: hash,
      encodedTx: { from: owner, to: account, value: '0', data: '0x1234' },
    };
    const parsed = jest
      .spyOn(ethers.utils, 'parseTransaction')
      .mockReturnValue({
        from: owner,
        to: account,
        nonce: 1,
        data: '0x1234',
        hash,
        chainId: 11_155_111,
        type: 2,
        gasLimit: ethers.BigNumber.from(700_000),
        maxFeePerGas: ethers.BigNumber.from(100),
        maxPriorityFeePerGas: ethers.BigNumber.from(10),
        value: ethers.BigNumber.from(0),
      });
    try {
      jest
        .mocked(executeEvmPQDualSignTransaction)
        .mockResolvedValueOnce(signed);
      expect(await signSepoliaTransfer(send, source, device)).toEqual(signed);
      expect(provider.sendTransaction).not.toHaveBeenCalled();
      expect(await sepoliaAccount(selected, source, device)).toMatchObject({
        history: [{ hash, recipient, status: 'pending', amount: '1.0' }],
      });
    } finally {
      parsed.mockRestore();
    }
  });

  it('accepts exact six-decimal mUSDC units and rejects invalid transfers', () => {
    expect(parseSepoliaPayment('0.000001', recipient, account).units).toBe('1');
    expect(parseSepoliaPayment('10', recipient, account).units).toBe(
      '10000000',
    );
    for (const value of ['0', '-1', '1e-5', '1.0000001', '10.000001', '']) {
      expect(() => parseSepoliaPayment(value, recipient, account)).toThrow();
    }
    for (const address of [
      ethers.constants.AddressZero,
      token,
      account,
      'bad',
    ]) {
      expect(() => parseSepoliaPayment('1', address, account)).toThrow();
    }
  });

  it('requires the matching receipt and exact ERC-20 event for confirmation', () => {
    const log = {
      address: token,
      removed: false,
      topics: [
        ethers.utils.id('Transfer(address,address,uint256)'),
        ethers.utils.hexZeroPad(account, 32),
        ethers.utils.hexZeroPad(recipient, 32),
      ],
      data: ethers.utils.hexZeroPad('0x0f4240', 32),
    };
    const receipt = {
      status: 1,
      from: owner,
      to: account,
      transactionHash: hash,
      logs: [log],
    } as ethers.providers.TransactionReceipt;
    const status = (update: Partial<ethers.providers.TransactionReceipt>) =>
      paymentStatus({ account, owner }, payment, { ...receipt, ...update });
    expect(paymentStatus({ account, owner }, payment, null)).toBe('pending');
    expect(status({})).toBe('verified');
    expect(status({ status: 0 })).toBe('failed');
    for (const change of [
      { transactionHash: '0x' },
      { from: recipient },
      { to: recipient },
      { logs: [] },
    ]) {
      expect(status(change)).toBe('unknown');
    }
    for (const change of [
      { address: owner },
      { removed: true },
      { data: '0x01' },
      { topics: log.topics.slice(0, 2) },
    ]) {
      expect(status({ logs: [{ ...receipt.logs[0], ...change }] })).toBe(
        'unknown',
      );
    }
  });
});
