/* oxlint-disable @cspell/spellchecker */
import { EDeviceType } from '@onekeyfe/hd-shared';

import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import { computePQTokenTransferData } from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  PQ_SEPOLIA_NETWORK_ID,
  PQ_PAYMENT_ADDRESS as account,
  getPqDemoPresetDeployment,
} from '@onekeyhq/shared/src/config/pqDemo';

import { signSepoliaTransfer } from '../../../services/ServiceHardware/pqSepolia';
import {
  PQ_PAYMENT_GAS,
  PQ_SPONSOR,
  signSponsoredPayment,
} from '../../../services/ServiceHardware/pqSponsored';

import { KeyringHardware } from './KeyringHardware';
import VaultEvm from './Vault';

jest.mock('../../../services/ServiceHardware/pqSepolia', () => ({
  signSepoliaTransfer: jest.fn(),
  PQ_DUAL_GAS: '700000',
  quoteSepoliaGas: async () => ({
    maxFeePerGas: '2000000000',
    maxPriorityFeePerGas: '1000000000',
  }),
}));

jest.mock('../../../services/ServiceHardware/pqSponsored', () => ({
  ...jest.requireActual<
    typeof import('../../../services/ServiceHardware/pqSponsored')
  >('../../../services/ServiceHardware/pqSponsored'),
  signSponsoredPayment: jest.fn(),
}));

const owner = '0x1111111111111111111111111111111111111111';
const recipient = '0x2222222222222222222222222222222222222222';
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
const testAccount = '0x3333333333333333333333333333333333333333';
const signer = '0x4444444444444444444444444444444444444444';
const manageSepoliaQuantumAccount = jest.fn(async () => ({
  account: testAccount,
  owner: signer,
  musdc: '5',
  gas: '0.01',
  history: [],
}));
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
        manageSepoliaQuantumAccount,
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

  test('prepares one sponsored ETH payment without a deposit', async () => {
    const first = await makeVault().prepareSendConfirmation([send], true);
    expect(first.prerequisite).toBeUndefined();
    expect(first.unsignedTxs).toHaveLength(1);
    expect(first.unsignedTxs[0].transfersInfo?.[0]).toMatchObject({
      amount: '0.001',
      to: recipient,
      pqAccountAddress: account,
    });
    await sign(first.unsignedTxs[0]);
    expect(signSponsoredPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        transfer: expect.objectContaining({
          isNativeTransfer: true,
          recipientAddress: recipient,
          amount: '1000000000000000',
        }),
      }),
    );
    expect(funding).not.toHaveBeenCalled();
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
  });

  test('previews a desktop mUSDC send with the actual account and signer gas quote', async () => {
    const tx = {
      ...send,
      encodedTx: {
        from: owner,
        to: token,
        value: '0x0',
        data: computePQTokenTransferData({ recipient, amount: '1500000' }),
      },
      transfersInfo: [
        {
          from: owner,
          to: recipient,
          amount: '1.5',
          pqDualSignRequested: true,
          tokenInfo: { isNative: false, address: token, decimals: 6 },
        },
      ],
    } as IUnsignedTxPro;
    const vault = makeVault();
    await expect(vault.prepareSendConfirmation([tx], false)).rejects.toThrow(
      'Check the Pro 2',
    );
    await expect(
      makeVault('evm--1').prepareSendConfirmation([tx], true),
    ).rejects.toThrow('Check the Pro 2');
    await expect(
      makeVault(undefined, EDeviceType.Pro).prepareSendConfirmation([tx], true),
    ).rejects.toThrow('Check the Pro 2');
    await expect(
      vault.prepareSendConfirmation(
        [{ ...tx, encodedTx: send.encodedTx }],
        true,
      ),
    ).rejects.toThrow('amount and token');
    expect(manageSepoliaQuantumAccount).not.toHaveBeenCalled();
    const {
      unsignedTxs: [prepared],
    } = await vault.prepareSendConfirmation([tx], true);
    expect(manageSepoliaQuantumAccount).toHaveBeenCalledWith({
      action: 'create',
      accountId: 'hw-1--0',
      networkId: PQ_SEPOLIA_NETWORK_ID,
    });
    expect(prepared.transfersInfo?.[0]).toMatchObject({
      pqAccountAddress: testAccount,
      pqSigner: { address: signer, balance: '0.01' },
    });
    const fee = await vault.estimateFee({
      encodedTx: prepared.encodedTx,
      transfersInfo: prepared.transfersInfo,
    } as never);
    expect(fee.data.data.gasEIP1559?.[0]).toMatchObject({
      gasLimit: '700000',
      maxFeePerGas: '2.0',
      maxPriorityFeePerGas: '1.0',
    });
    jest
      .mocked(signSepoliaTransfer)
      .mockRejectedValueOnce(new Error('User cancelled'));
    await expect(sign(prepared)).rejects.toThrow('User cancelled');
    expect(signSepoliaTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        account: testAccount,
        amount: '1.5',
        units: '1500000',
        recipient,
      }),
      { path, address: owner },
      expect.any(Function),
    );
    await expect(sign(tx)).rejects.toThrow('Invalid Pro 2');
    expect(signSponsoredPayment).not.toHaveBeenCalled();
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
    expect(funding).not.toHaveBeenCalled();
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
    expect(signSponsoredPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        transfer: expect.objectContaining({
          isNativeTransfer: false,
          tokenAddress: token,
          recipientAddress: recipient,
          amount: '1500000',
        }),
      }),
    );
    const other = { ...tx, encodedTx: { ...tx.encodedTx, to: owner } };
    expect(await vault.prepareSendConfirmation([other], true)).toEqual({
      unsignedTxs: [other],
    });
    expect(funding).not.toHaveBeenCalled();
  });

  test.each(['unlisted', undefined])(
    'routes ETH and mUSDC self-transfers through PQ with build %s',
    async (build) => {
      const vault = makeVault(PQ_SEPOLIA_NETWORK_ID, EDeviceType.Pro2, build);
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
      expect(signSponsoredPayment).toHaveBeenCalledTimes(2);
      expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
      expect(sdk.pqGetPublicKey).not.toHaveBeenCalled();
    },
  );

  test('refuses stale V1 and wrong network payments without ECDSA fallback', async () => {
    const marked = {
      ...send,
      transfersInfo: send.transfersInfo?.map((t) => ({
        ...t,
        pqAccountAddress: account,
      })),
    };
    await expect(sign(marked, '1')).rejects.toThrow('Invalid Pro 2 PQ');
    await expect(
      sign({
        ...marked,
        transfersInfo: marked.transfersInfo?.map((t) => ({
          ...t,
          pqAccountAddress: owner,
        })),
      }),
    ).rejects.toThrow('Invalid Pro 2 PQ');
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
  });

  test('refuses payments over the shared per-payment cap', async () => {
    await expect(
      makeVault().prepareSendConfirmation(
        [
          {
            ...send,
            encodedTx: {
              from: owner,
              to: recipient,
              value: '1000000000000001',
            },
          },
        ],
        true,
      ),
    ).rejects.toThrow('0.001 ETH');
    expect(funding).not.toHaveBeenCalled();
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
    expect(funding).not.toHaveBeenCalled();
    await sign(send, '1');
    await sign(send);
    expect(sdk.evmSignTransaction).toHaveBeenCalledTimes(2);
    expect(signSponsoredPayment).not.toHaveBeenCalled();
  });

  test('a failed PQ operation never falls back to ordinary signing', async () => {
    jest
      .mocked(signSponsoredPayment)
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

  test('keeps the sponsor nonce out of wallet history and rejects replacement', async () => {
    const vault = makeVault();
    const base = jest
      .spyOn(Object.getPrototypeOf(VaultEvm.prototype), 'buildHistoryTx')
      .mockResolvedValue({});
    const outer = { from: PQ_SPONSOR, to: account, nonce: 17 };
    await vault.buildHistoryTx({
      isSigner: true,
      signedTx: { encodedTx: outer },
      decodedTx: { signer: owner, nonce: 3 },
    } as never);
    expect(base).toHaveBeenCalledWith(
      expect.objectContaining({
        isSigner: false,
        decodedTx: expect.objectContaining({
          nonce: undefined,
          signer: PQ_SPONSOR,
          encodedTx: outer,
        }),
      }),
    );
    await expect(
      vault.buildReplaceEncodedTx({
        decodedTx: { signer: PQ_SPONSOR },
      } as never),
    ).rejects.toThrow('Only the Sepolia sponsor');
  });

  test('keeps the Sepolia dual-sign owner nonce out of the selected wallet', async () => {
    const vault = makeVault();
    const base = jest
      .spyOn(Object.getPrototypeOf(VaultEvm.prototype), 'buildHistoryTx')
      .mockResolvedValue({});
    const outer = {
      from: signer,
      to: testAccount,
      nonce: 17,
      data: ethers.utils
        .id('execute(address,uint256,bytes,bytes)')
        .slice(0, 10),
    };
    const decodedTx = { owner, signer, nonce: undefined, encodedTx: outer };
    await vault.buildHistoryTx({
      isSigner: true,
      signedTx: { encodedTx: outer },
      decodedTx,
    } as never);
    expect(base).toHaveBeenCalledWith(
      expect.objectContaining({ isSigner: false, decodedTx }),
    );
    await expect(
      vault.buildReplaceEncodedTx({ decodedTx } as never),
    ).rejects.toThrow('dual-signed');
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
    expect(fee.data.data.gasEIP1559?.[0].gasLimit).toBe(PQ_PAYMENT_GAS);
    expect(fee.data.data.gasEIP1559?.[0].maxFeePerGas).toBe('0');
    const normal = await vault.estimateFee(send as never);
    expect(normal.data.data.gas?.[0].gasLimit).toBe('21000');
  });
});
