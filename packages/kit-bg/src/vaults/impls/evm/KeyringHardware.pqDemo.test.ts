/* oxlint-disable @cspell/spellchecker */
import { EDeviceType } from '@onekeyfe/hd-shared';

import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  PQ_DEMO_ALGORITHM,
  PQ_DEMO_GAS_LIMIT,
  computePQTokenTransferData,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  PQ_SEPOLIA_NETWORK_ID,
  getPqDemoPresetDeployment,
} from '@onekeyhq/shared/src/config/pqDemo';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';

import {
  assertPQEvmProvider,
  executeEvmPQDualSignTransaction,
  prepareSepoliaPQAccount,
} from '../../../services/ServiceHardware/pqDevnetManager';

import { KeyringHardware } from './KeyringHardware';
import VaultEvm from './Vault';

jest.mock('../../../services/ServiceHardware/pqDemoSettingsStore', () => ({
  getPersistedPqDemoSettings: jest.fn().mockResolvedValue({
    enabled: false,
    protocolMode: 'legacy_transfer',
    deploymentsByChainId: {},
  }),
  setPersistedPqDemoSettings: jest.fn(),
}));
jest.mock('../../../services/ServiceHardware/pqDevnetManager', () => ({
  executeEvmPQDualSignTransaction: jest.fn(),
  prepareSepoliaPQAccount: jest.fn(),
  assertPQEvmProvider: jest.fn(),
}));

const owner = '0x1111111111111111111111111111111111111111';
const recipient = '0x2222222222222222222222222222222222222222';
const account = '0x8888888888888888888888888888888888888888';
const token = getPqDemoPresetDeployment(11_155_111)?.tokenAddress ?? '';
const send = {
  isInternalTransfer: true,
  encodedTx: {
    from: owner,
    to: recipient,
    value: '0x38d7ea4c68000',
    data: '0x',
    nonce: '0x0',
    gasLimit: '0x5208',
    gasPrice: '0x3b9aca00',
  },
  transfersInfo: [
    {
      from: owner,
      to: recipient,
      amount: '0.001',
      tokenInfo: { isNative: true, decimals: 18 },
    },
  ],
} as IUnsignedTxPro;
const path = "m/44'/60'/0'/0/0";
const funding = jest.fn(async (params: object) => ({ ...params, nonce: 0 }));
const makeVault = (
  networkId = PQ_SEPOLIA_NETWORK_ID,
  deviceType = EDeviceType.Pro2,
  build?: string,
) =>
  Object.assign(Object.create(VaultEvm.prototype), {
    networkId,
    walletId: 'hw-1',
    accountId: 'hw-1--0',
    getAccountAddress: async () => owner,
    getAccountPath: async () => path,
    backgroundApi: {
      serviceHardware: {
        getDeviceStateByWallet: async () => ({
          verification: { firmwareBuildId: build },
        }),
      },
      serviceAccount: { getWalletDeviceSafe: async () => ({ deviceType }) },
      serviceSend: { prepareSendConfirmUnsignedTx: funding },
    },
  }) as VaultEvm;

const sdk = { evmSignTransaction: jest.fn(), pqGetPublicKey: jest.fn() };
const sign = (tx: IUnsignedTxPro, chainId = '11155111') => {
  const keyring = Object.assign(Object.create(KeyringHardware.prototype), {
    getHardwareSDKInstance: async () => sdk,
    getNetworkChainId: async () => chainId,
    vault: makeVault(),
  }) as KeyringHardware;
  return keyring.signTransaction({
    unsignedTx: tx,
    signOnly: false,
    password: '',
    deviceParams: {
      dbDevice: {
        deviceType: EDeviceType.Pro2,
        deviceId: 'dev-1',
        connectId: 'PR2-01',
      },
      deviceCommonParams: {},
    } as never,
  });
};

describe('Pro 2 Sepolia send', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(prepareSepoliaPQAccount).mockResolvedValue({
      account,
      balance: ethers.utils.parseEther('0.0004'),
    });
    sdk.evmSignTransaction.mockResolvedValue({
      success: true,
      payload: {
        v: '0x1b',
        r: `0x${'11'.repeat(32)}`,
        s: `0x${'22'.repeat(32)}`,
      },
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('asks to fund only the shortfall, then signs the original ETH amount through the same account', async () => {
    const vault = makeVault();
    const first = await vault.prepareSendConfirmation([send], true);
    expect(first.prerequisite).toBeUndefined();
    expect(first.unsignedTxs).toHaveLength(2);
    expect(first.unsignedTxs[1]).toMatchObject({
      nonce: 1,
      encodedTx: { nonce: 1 },
    });
    expect(first.unsignedTxs[1].transfersInfo).toEqual([
      expect.objectContaining({
        amount: '0.001',
        to: recipient,
        pqAccountAddress: account,
      }),
    ]);
    expect(first.unsignedTxs[0].transfersInfo).toEqual([
      expect.objectContaining({
        to: account,
        amount: '0.0006',
        pqFunding: true,
      }),
    ]);
    expect(
      first.unsignedTxs[0].transfersInfo?.[0].pqAccountAddress,
    ).toBeUndefined();
    expect(executeEvmPQDualSignTransaction).not.toHaveBeenCalled();
    jest.mocked(prepareSepoliaPQAccount).mockResolvedValue({
      account,
      balance: ethers.utils.parseEther('0.001'),
    });
    const ready = await vault.prepareSendConfirmation(
      [{ ...send, transfersInfo: first.unsignedTxs[1].transfersInfo }],
      true,
    );
    expect(ready.prerequisite).toBeUndefined();
    expect(prepareSepoliaPQAccount).toHaveBeenLastCalledWith({
      owner,
      accountAddress: account,
    });
    expect(ready.unsignedTxs).toHaveLength(1);
    await sign(first.unsignedTxs[1]);
    expect(executeEvmPQDualSignTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 11_155_111,
        isNativeTransfer: true,
        recipientAddress: recipient,
        amount: '1000000000000000',
        settings: {
          protocolMode: 'pq_digest',
          deploymentsByChainId: { '11155111': { accountAddress: account } },
        },
      }),
    );
    expect(funding).toHaveBeenCalledTimes(1);
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
  });

  test('routes only preset mUSDC through PQ without an ETH deposit', async () => {
    const tx = {
      ...send,
      encodedTx: {
        from: owner,
        to: token,
        value: '0x0',
        data: computePQTokenTransferData({ recipient, amount: '1500000' }),
      },
    };
    const vault = makeVault();
    const ready = await vault.prepareSendConfirmation([tx], true);
    expect(ready.prerequisite).toBeUndefined();
    await sign(ready.unsignedTxs[0]);
    expect(executeEvmPQDualSignTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        isNativeTransfer: false,
        tokenAddress: token,
        recipientAddress: recipient,
        amount: '1500000',
      }),
    );
    const other = { ...tx, encodedTx: { ...tx.encodedTx, to: owner } };
    expect(await vault.prepareSendConfirmation([other], true)).toEqual({
      unsignedTxs: [other],
    });
    expect(prepareSepoliaPQAccount).toHaveBeenCalledTimes(1);
  });

  test.each(['unlisted', undefined])(
    'routes ETH and mUSDC self-transfers through PQ with build %s',
    async (build) => {
      const vault = makeVault(PQ_SEPOLIA_NETWORK_ID, EDeviceType.Pro2, build);
      jest.mocked(prepareSepoliaPQAccount).mockResolvedValue({
        account,
        balance: ethers.utils.parseEther('0.001'),
      });
      for (const encodedTx of [
        { ...(send.encodedTx as object), to: owner },
        {
          from: owner,
          to: token,
          value: '0x0',
          data: computePQTokenTransferData({
            recipient: owner,
            amount: '1000000',
          }),
        },
      ]) {
        const transfer = {
          ...send,
          encodedTx,
          transfersInfo: [
            {
              from: owner,
              to: owner,
              amount: encodedTx.to === owner ? '0.001' : '1',
            },
          ],
        } as IUnsignedTxPro;
        const { unsignedTxs } = await vault.prepareSendConfirmation(
          [transfer],
          true,
        );
        expect(unsignedTxs).toHaveLength(1);
        expect(unsignedTxs[0].transfersInfo?.[0].pqAccountAddress).toBe(
          account,
        );
        await sign(unsignedTxs[0]);
      }
      expect(executeEvmPQDualSignTransaction).toHaveBeenCalledTimes(2);
      expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
      expect(sdk.pqGetPublicKey).not.toHaveBeenCalled();
    },
  );

  const topUp = {
    ...send,
    encodedTx: { ...(send.encodedTx as object), to: account },
    transfersInfo: [
      { from: owner, to: account, amount: '0.001', pqFunding: true },
    ],
  } as IUnsignedTxPro;

  test('does not sign a deposit when the device cannot start a PQ session', async () => {
    sdk.pqGetPublicKey.mockResolvedValueOnce({
      success: false,
      payload: { error: 'Unsupported PQ command' },
    });
    await expect(sign(topUp)).rejects.toThrow();
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
    expect(executeEvmPQDualSignTransaction).not.toHaveBeenCalled();
  });

  test('checks PQ support before funding without registering a throwaway key', async () => {
    sdk.pqGetPublicKey.mockResolvedValueOnce({
      success: true,
      payload: {
        algorithm: PQ_DEMO_ALGORITHM,
        publicKey: `0x${'12'.repeat(40)}`,
        sessionId: `0x${'34'.repeat(16)}`,
      },
    });
    await sign(topUp);
    expect(sdk.pqGetPublicKey).toHaveBeenCalledWith(
      'PR2-01',
      'dev-1',
      expect.objectContaining({ keepSession: false }),
    );
    expect(sdk.evmSignTransaction).toHaveBeenCalledTimes(1);
    expect(executeEvmPQDualSignTransaction).not.toHaveBeenCalled();
  });

  test('leaves mainnet, other hardware, calls and non-wallet sends unchanged', async () => {
    for (const vault of [
      makeVault('evm--1'),
      makeVault(undefined, EDeviceType.Pro),
    ]) {
      expect(await vault.prepareSendConfirmation([send], true)).toEqual({
        unsignedTxs: [send],
      });
    }
    const v = makeVault();
    await v.prepareSendConfirmation([send], false);
    await v.prepareSendConfirmation(
      [{ ...send, isInternalTransfer: false }],
      true,
    );
    await v.prepareSendConfirmation(
      [
        {
          ...send,
          encodedTx: {
            from: owner,
            to: recipient,
            data: '0x12345678',
            value: '0x1',
          },
        },
      ],
      true,
    );
    await v.prepareSendConfirmation(
      [
        {
          ...send,
          encodedTx: { from: owner, to: recipient, data: '0x', value: '0x0' },
        },
      ],
      true,
    );
    expect(prepareSepoliaPQAccount).not.toHaveBeenCalled();
    await sign(send, '1');
    await sign(send);
    expect(sdk.evmSignTransaction).toHaveBeenCalledTimes(2);
    expect(executeEvmPQDualSignTransaction).not.toHaveBeenCalled();
  });

  test('a failed PQ operation never falls back to ordinary signing', async () => {
    jest
      .mocked(executeEvmPQDualSignTransaction)
      .mockRejectedValueOnce(new Error('session expired'));
    const marked = {
      ...send,
      transfersInfo: send.transfersInfo?.map((t) => ({
        ...t,
        pqAccountAddress: account,
      })),
    };
    await expect(sign(marked)).rejects.toThrow('session expired');
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
  });

  test('waits for a successful receipt and reports reverted funding', async () => {
    const getTransactionReceipt = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 0 })
      .mockResolvedValueOnce({ status: 1 });
    jest
      .mocked(assertPQEvmProvider)
      .mockResolvedValue({ getTransactionReceipt } as never);
    const vault = makeVault();
    for (const status of [
      EOnChainHistoryTxStatus.Pending,
      EOnChainHistoryTxStatus.Failed,
      EOnChainHistoryTxStatus.Success,
    ]) {
      await expect(vault.getSendPrerequisiteProgress('0x01')).resolves.toEqual({
        status,
      });
    }
  });

  test('limits PQ fee adjustment to the prepared payment', async () => {
    jest
      .spyOn(Object.getPrototypeOf(VaultEvm.prototype), 'estimateFee')
      .mockImplementation(async () => ({
        data: {
          data: {
            isEIP1559: false,
            gas: [{ gasPrice: '1.5', gasLimit: '21000' }],
          },
        },
      }));
    const vault = makeVault();
    const fee = await vault.estimateFee({
      ...send,
      transfersInfo: [{ pqAccountAddress: account }],
    } as never);
    expect(fee.data.data.gasEIP1559?.[0].gasLimit).toBe(
      String(PQ_DEMO_GAS_LIMIT),
    );
    const normal = await vault.estimateFee(send as never);
    expect(normal.data.data.gas?.[0].gasLimit).toBe('21000');
  });
});
