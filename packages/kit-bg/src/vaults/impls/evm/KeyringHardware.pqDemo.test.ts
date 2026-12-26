/* oxlint-disable @cspell/spellchecker */
import { EDeviceType } from '@onekeyfe/hd-shared';

import {
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_NETWORK_ID,
  computePQTokenTransferData,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';

import { executeEvmPQDualSignTransaction } from '../../../services/ServiceHardware/pqDevnetManager';
import { pqDemoSettingsPersistAtom } from '../../../states/jotai/atoms';

import { KeyringHardware } from './KeyringHardware';
import VaultEvm from './Vault';

jest.mock('../../../states/jotai/atoms', () => ({
  pqDemoSettingsPersistAtom: {
    get: jest.fn(),
  },
}));

jest.mock('../../../services/ServiceHardware/pqDevnetManager', () => ({
  executeEvmPQDualSignTransaction: jest.fn(),
}));

describe('EVM PQ Demo routing in KeyringHardware and Vault', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('KeyringHardware.signTransaction routes to executeEvmPQDualSignTransaction only on Pro 2 + 31337 + account #0', async () => {
    const sdk = {
      evmSignTransaction: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          v: '0x1b',
          r: `0x${'11'.repeat(32)}`,
          s: `0x${'22'.repeat(32)}`,
        },
      }),
    };

    const makeKeyring = ({
      path,
      chainId,
    }: {
      path: string;
      chainId: string;
    }) =>
      Object.assign(Object.create(KeyringHardware.prototype), {
        getHardwareSDKInstance: jest.fn().mockResolvedValue(sdk),
        getNetworkChainId: jest.fn().mockResolvedValue(chainId),
        vault: {
          getAccountPath: jest.fn().mockResolvedValue(path),
          getAccountAddress: jest
            .fn()
            .mockResolvedValue('0x1111111111111111111111111111111111111111'),
        },
      }) as KeyringHardware;

    const baseUnsignedTx = {
      encodedTx: {
        from: '0x1111111111111111111111111111111111111111',
        to: '0x2222222222222222222222222222222222222222',
        value: '0x0',
        data: '0x',
        nonce: '0x0',
        gasLimit: '0x5208',
        gasPrice: '0x3b9aca00',
      },
    };
    const pro2DeviceParams = {
      dbDevice: {
        connectId: 'PR2-01',
        deviceId: 'dev-1',
        deviceType: EDeviceType.Pro2,
      },
      deviceCommonParams: { passphraseState: 'ps-1' },
    };

    jest.mocked(pqDemoSettingsPersistAtom.get).mockResolvedValue({
      enabled: true,
      rpcUrl: 'http://127.0.0.1:8545',
    } as never);
    jest.mocked(executeEvmPQDualSignTransaction).mockResolvedValue({
      rawTx: '0x02deadbeef',
      txid: `0x${'ab'.repeat(32)}`,
      encodedTx: baseUnsignedTx.encodedTx,
    });

    // Eligible: enabled + chain 31337 + m/44'/60'/0'/0/0 + Pro 2
    const pqResult = await makeKeyring({
      path: "m/44'/60'/0'/0/0",
      chainId: '31337',
    }).signTransaction({
      unsignedTx: baseUnsignedTx as never,
      deviceParams: pro2DeviceParams as never,
      signOnly: false,
      password: '',
    });
    expect(pqResult.rawTx).toBe('0x02deadbeef');
    expect(executeEvmPQDualSignTransaction).toHaveBeenCalledTimes(1);
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();

    // Non-Pro2 hardware device rejected when PQ demo applies.
    await expect(
      makeKeyring({
        path: "m/44'/60'/0'/0/0",
        chainId: '31337',
      }).signTransaction({
        unsignedTx: baseUnsignedTx as never,
        signOnly: false,
        password: '',
        deviceParams: {
          ...pro2DeviceParams,
          dbDevice: {
            ...pro2DeviceParams.dbDevice,
            deviceType: EDeviceType.Pro,
          },
        } as never,
      }),
    ).rejects.toThrow('only supported on OneKey Pro 2');

    // Account index #2 on Devnet 31337 also routes cleanly in multi-account PQ demo.
    const pqAcct2Result = await makeKeyring({
      path: "m/44'/60'/0'/0/2",
      chainId: '31337',
    }).signTransaction({
      unsignedTx: baseUnsignedTx as never,
      deviceParams: pro2DeviceParams as never,
      signOnly: false,
      password: '',
    });
    expect(pqAcct2Result.rawTx).toBe('0x02deadbeef');

    // Non-31337 native ETH (empty data) falls back to normal evmSignTransaction.
    await makeKeyring({
      path: "m/44'/60'/0'/0/0",
      chainId: '1',
    }).signTransaction({
      unsignedTx: baseUnsignedTx as never,
      deviceParams: pro2DeviceParams as never,
      signOnly: false,
      password: '',
    });
    expect(sdk.evmSignTransaction).toHaveBeenCalledTimes(1);

    // Sepolia 11155111 ERC-20 transfer routes to PQ dual-sign when configured.
    const tokenAddr = '0x7777777777777777777777777777777777777777';
    const leanAccAddr = '0x8888888888888888888888888888888888888888';
    const thirdPartyRecipient = '0x9999999999999999999999999999999999999999';
    jest.mocked(pqDemoSettingsPersistAtom.get).mockResolvedValue({
      enabled: true,
      deploymentsByChainId: {
        '11155111': {
          accountAddress: leanAccAddr,
          tokenAddress: tokenAddr,
        },
      },
    } as never);
    const erc20SendTx = {
      encodedTx: {
        from: '0x1111111111111111111111111111111111111111',
        to: tokenAddr,
        value: '0x0',
        data: computePQTokenTransferData({
          recipient: thirdPartyRecipient,
          amount: '1500000',
        }),
      },
    };
    await makeKeyring({
      path: "m/44'/60'/0'/0/0",
      chainId: '11155111',
    }).signTransaction({
      unsignedTx: erc20SendTx as never,
      deviceParams: pro2DeviceParams as never,
      signOnly: false,
      password: '',
    });
    expect(executeEvmPQDualSignTransaction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chainId: 11_155_111,
        tokenAddress: tokenAddr,
        recipientAddress: thirdPartyRecipient,
        amount: '1500000',
      }),
    );

    // ERC-20 transfer depositing directly into LeanAccount falls back to normal EOA send!
    const fundAccountTx = {
      encodedTx: {
        from: '0x1111111111111111111111111111111111111111',
        to: tokenAddr,
        value: '0x0',
        nonce: '0x0',
        gasLimit: '0x10000',
        gasPrice: '0x3b9aca00',
        data: computePQTokenTransferData({
          recipient: leanAccAddr,
          amount: '1500000',
        }),
      },
    };
    await makeKeyring({
      path: "m/44'/60'/0'/0/0",
      chainId: '11155111',
    }).signTransaction({
      unsignedTx: fundAccountTx as never,
      deviceParams: pro2DeviceParams as never,
      signOnly: false,
      password: '',
    });
    expect(sdk.evmSignTransaction).toHaveBeenCalledTimes(2);

    // Opt-in native ETH routing routes non-funding native ETH transfers when enabled in pq_digest mode,
    // while keeping direct native transfers to configured LeanAccount / Relayer normal.
    const relayerAddr = '0x5555555555555555555555555555555555555555';
    jest.mocked(pqDemoSettingsPersistAtom.get).mockResolvedValue({
      enabled: true,
      protocolMode: 'pq_digest',
      routeNativeEthSends: true,
      deploymentsByChainId: {
        '11155111': {
          accountAddress: leanAccAddr,
          relayerAddress: relayerAddr,
        },
      },
    } as never);
    await makeKeyring({
      path: "m/44'/60'/0'/0/0",
      chainId: '11155111',
    }).signTransaction({
      unsignedTx: {
        encodedTx: {
          from: '0x1111111111111111111111111111111111111111',
          to: thirdPartyRecipient,
          value: '0x38d7ea4c68000',
          data: '0x',
        },
      } as never,
      deviceParams: pro2DeviceParams as never,
      signOnly: false,
      password: '',
    });
    expect(executeEvmPQDualSignTransaction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chainId: 11_155_111,
        isNativeTransfer: true,
        recipientAddress: thirdPartyRecipient,
        amount: '0x38d7ea4c68000',
      }),
    );

    await makeKeyring({
      path: "m/44'/60'/0'/0/0",
      chainId: '11155111',
    }).signTransaction({
      unsignedTx: {
        encodedTx: {
          from: '0x1111111111111111111111111111111111111111',
          to: relayerAddr,
          value: '0x38d7ea4c68000',
          data: '0x',
          nonce: '0x0',
          gasLimit: '0x5208',
          gasPrice: '0x3b9aca00',
        },
      } as never,
      deviceParams: pro2DeviceParams as never,
      signOnly: false,
      password: '',
    });
    expect(sdk.evmSignTransaction).toHaveBeenCalledTimes(3);
  });

  test('Vault.estimateFee upgrades Sepolia legacy ERC-20 quotes to EIP-1559 with PQ_DEMO_GAS_LIMIT', async () => {
    jest.mocked(pqDemoSettingsPersistAtom.get).mockResolvedValue({
      enabled: true,
      deploymentsByChainId: {
        '11155111': {
          accountAddress: '0x8888888888888888888888888888888888888888',
          tokenAddress: '0x7777777777777777777777777777777777777777',
        },
      },
    } as never);
    const superEstimateFee = jest
      .spyOn(Object.getPrototypeOf(VaultEvm.prototype), 'estimateFee')
      .mockResolvedValueOnce({
        data: {
          data: {
            isEIP1559: false,
            gas: [{ gasPrice: '1.5', gasLimit: '65000' }],
          },
        },
      } as never);
    const vault = Object.assign(Object.create(VaultEvm.prototype), {
      networkId: 'evm--11155111',
    }) as VaultEvm;
    const fee = await vault.estimateFee({
      encodedTx: {
        to: '0x7777777777777777777777777777777777777777',
        data: computePQTokenTransferData({
          recipient: '0x9999999999999999999999999999999999999999',
          amount: '1000000',
        }),
      },
    } as never);
    expect(fee.data.data.isEIP1559).toBe(true);
    expect(fee.data.data.gasEIP1559?.[0]?.gasLimit).toBe(
      String(PQ_DEMO_GAS_LIMIT),
    );
    superEstimateFee.mockRestore();
  });

  test('Vault.estimateFee returns fixed PQ EIP-1559 fee quote on Devnet 31337 when enabled', async () => {
    jest.mocked(pqDemoSettingsPersistAtom.get).mockResolvedValue({
      enabled: true,
    } as never);
    const vault = Object.assign(Object.create(VaultEvm.prototype), {
      networkId: PQ_DEMO_NETWORK_ID,
      getNetwork: jest.fn().mockResolvedValue({
        symbol: 'ETH',
        decimals: 18,
        feeMeta: { symbol: 'Gwei', decimals: 9 },
      }),
    }) as VaultEvm;

    const fee = await vault.estimateFee({ encodedTx: {} } as never);
    expect(fee.data.data).toMatchObject({
      isEIP1559: true,
      baseFee: '1.9',
      gasEIP1559: [
        {
          baseFeePerGas: '1.9',
          maxFeePerGas: '2',
          maxPriorityFeePerGas: '0.1',
          gasLimit: String(PQ_DEMO_GAS_LIMIT),
          gasLimitForDisplay: String(PQ_DEMO_GAS_LIMIT),
        },
      ],
    });
  });
});
