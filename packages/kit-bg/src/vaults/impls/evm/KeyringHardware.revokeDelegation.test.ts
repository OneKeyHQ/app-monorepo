import { parseTransaction } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { ZERO_DELEGATE } from '@onekeyhq/core/src/chains/evm/sdkEvm/revokeDelegation';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IDeviceSharedCallParams } from '@onekeyhq/shared/types/device';

import { KeyringHardware } from './KeyringHardware';

const path = "m/44'/60'/0'/0/2";
const addressN = [0x80_00_00_2c, 0x80_00_00_3c, 0x80_00_00_00, 0, 2];
const deviceParams = {
  dbDevice: { connectId: 'usb-test', deviceId: 'test-device' },
} as IDeviceSharedCallParams;

it('requests the selected path for both signatures and preserves a multibyte authorization nonce', async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const authorization = await account.signAuthorization({
    chainId: 1,
    nonce: 1045,
    contractAddress: ZERO_DELEGATE,
  });
  const raw = await account.signTransaction({
    type: 'eip7702',
    to: account.address,
    data: '0x',
    value: BigInt(0),
    gas: BigInt(46_000),
    maxFeePerGas: BigInt(2),
    maxPriorityFeePerGas: BigInt(1),
    chainId: 1,
    nonce: 1044,
    authorizationList: [authorization],
  });
  const outer = parseTransaction(raw);
  if (outer.type !== 'eip7702')
    throw new OneKeyLocalError('Unexpected test transaction');
  const evmSignTransaction = jest.fn().mockResolvedValue({
    success: true,
    payload: {
      r: outer.r,
      s: outer.s,
      v: outer.yParity,
      authorizationSignatures: [authorization],
    },
  });
  const keyring = Object.assign(Object.create(KeyringHardware.prototype), {
    getHardwareSDKInstance: jest.fn().mockResolvedValue({ evmSignTransaction }),
    getNetworkChainId: jest.fn().mockResolvedValue('1'),
    vault: { getAccountPath: jest.fn().mockResolvedValue(path) },
  }) as KeyringHardware;
  const params = {
    password: '',
    signOnly: false,
    deviceParams,
    unsignedTx: {
      revokeDelegation: { delegateAddress: account.address, title: 'Revoke' },
      encodedTx: {
        txType: 4,
        from: account.address,
        to: account.address,
        value: '0x0',
        data: '0x',
        chainId: '1',
        nonce: 1044,
        gas: '0xb3b0',
        maxFeePerGas: '0x2',
        maxPriorityFeePerGas: '0x1',
        authorizationList: [
          { address: ZERO_DELEGATE, chainId: '1', nonce: '0x415' },
        ],
      },
    },
  };
  await expect(keyring.signTransaction(params)).resolves.toMatchObject({
    rawTx: raw,
  });
  expect(evmSignTransaction).toHaveBeenCalledWith(
    'usb-test',
    'test-device',
    expect.objectContaining({
      path: addressN,
      transaction: expect.objectContaining({
        nonce: '0x414',
        authorizationList: [
          { address: ZERO_DELEGATE, chainId: 1, nonce: '0x415', addressN },
        ],
      }),
    }),
  );
  evmSignTransaction.mockResolvedValue({
    success: true,
    payload: { r: outer.r, s: outer.s, v: outer.yParity },
  });
  await expect(keyring.signTransaction(params)).rejects.toThrow(
    'authorization signature',
  );
});
