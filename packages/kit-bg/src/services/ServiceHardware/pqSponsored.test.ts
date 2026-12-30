import axios from 'axios';

import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  PQ_ALGORITHM,
  PQ_PAYMENT_ADDRESS,
  PQ_SEPOLIA,
  PQ_SEPOLIA_CHAIN_ID,
} from '@onekeyhq/shared/src/config/pqSepolia';

import {
  signSponsoredPayment,
  sponsoredDigest,
  sponsoredPayment,
} from './pqSponsored';

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

const mockAxios = axios as unknown as { post: jest.Mock };
const owner = '0x1111111111111111111111111111111111111111';
const recipientAddress = '0x2222222222222222222222222222222222222222';
const key = `0x${'12'.repeat(40)}`;
const signature = `0x${'56'.repeat(6772)}`;

const preset = PQ_SEPOLIA;
const deadline = 1_900_000_000;

function setup(isNativeTransfer = true) {
  const transfer = {
    recipientAddress,
    isNativeTransfer,
    tokenAddress: isNativeTransfer ? undefined : preset.tokenAddress,
    amount: '1000000',
  };
  const payment = { ...sponsoredPayment(transfer), key, deadline };
  const digest = sponsoredDigest(payment);
  const sdk = {
    evmGetAddress: jest
      .fn()
      .mockResolvedValue({ success: true, payload: { address: owner } }),
    evmSignPQPayment: jest.fn().mockResolvedValue({
      success: true,
      payload: { algorithm: PQ_ALGORITHM, publicKey: key, digest, signature },
    }),
    evmSignTransaction: jest.fn(),
  };
  const provider = {
    getNetwork: jest.fn().mockResolvedValue({ chainId: PQ_SEPOLIA_CHAIN_ID }),
    getCode: async () => '0xabcd',
    getBlock: async () => ({ timestamp: deadline - 300 }),
    call: jest
      .fn()
      .mockResolvedValueOnce('0x0a')
      .mockResolvedValueOnce('0x989680')
      .mockResolvedValueOnce(digest)
      .mockResolvedValueOnce('0x'),
  };
  jest
    .spyOn(ethers.providers, 'JsonRpcProvider')
    .mockImplementation(() => provider as never);
  const hash = ethers.utils.keccak256;
  jest
    .spyOn(ethers.utils, 'keccak256')
    .mockImplementation((value) =>
      value === '0xabcd'
        ? '0x9dc3bfb8aff12005e635659f961534c8af6fc7ab0a425c330e475fad0ec307a3'
        : hash(value),
    );
  const data = new ethers.utils.Interface([
    'function execute(bytes,address,address,uint256,uint256,bytes) payable',
  ]).encodeFunctionData('execute', [
    key,
    payment.asset,
    recipientAddress,
    transfer.amount,
    deadline,
    signature,
  ]);
  const tx = {
    type: 2,
    from: preset.relayerAddress,
    to: PQ_PAYMENT_ADDRESS,
    chainId: PQ_SEPOLIA_CHAIN_ID,
    nonce: 17,
    gasLimit: ethers.BigNumber.from(1_200_000),
    maxFeePerGas: ethers.BigNumber.from(8_000_000),
    maxPriorityFeePerGas: ethers.BigNumber.from(2_000_000),
    value: ethers.BigNumber.from(isNativeTransfer ? transfer.amount : '0'),
    data,
  };
  const parse = jest
    .spyOn(ethers.utils, 'parseTransaction')
    .mockReturnValue(tx);
  mockAxios.post.mockResolvedValue({ status: 200, data: { rawTx: '0x1234' } });
  const sign = () =>
    signSponsoredPayment({
      sdk: sdk as never,
      connectId: 'usb',
      deviceId: 'dev',
      expectedOwnerAddress: owner,
      accountPath: "m/44'/60'/0'/0/0",
      transfer,
    });
  return { sign, tx, parse, payment, provider, sdk, digest };
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test.each([true, false])(
  'asks only for the PQ digest and simulates the exact relay envelope (native=%s)',
  async (native) => {
    const { sdk, sign, payment, provider, tx } = setup(native);
    const result = await sign();
    expect(sdk.evmSignPQPayment).toHaveBeenCalledTimes(1);
    expect(sdk.evmSignPQPayment).toHaveBeenCalledWith('usb', 'dev', {
      chainId: PQ_SEPOLIA_CHAIN_ID,
      verifyingContract: PQ_PAYMENT_ADDRESS,
      asset: payment.asset,
      amount: payment.amount,
      recipient: payment.recipient,
      deadline,
    });
    expect(sdk.evmSignTransaction).not.toHaveBeenCalled();
    expect(mockAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/v2/sign'),
      { ...payment, signature },
      expect.anything(),
    );
    expect(result.encodedTx).toMatchObject({
      from: tx.from,
      to: tx.to,
      data: tx.data,
      value: tx.value.toString(),
    });
    expect(provider.call).toHaveBeenLastCalledWith(result.encodedTx);
    expect(result.txid).toBe(ethers.utils.keccak256('0x1234'));
  },
);

test.each([
  { chainId: 1 },
  { from: owner },
  { to: owner },
  { data: '0x' },
  { value: ethers.BigNumber.from(0) },
])('rejects a changed relay envelope %p', async (change) => {
  const { parse, tx, sign } = setup();
  parse.mockReturnValueOnce({ ...tx, ...change });
  await expect(sign()).rejects.toThrow('Unexpected Sepolia');
});

test('fails before device interaction on depleted test allowance', async () => {
  const { provider, sdk, sign } = setup();
  provider.call.mockReset().mockResolvedValue('0x00');
  await expect(sign()).rejects.toThrow('quota');
  expect(sdk.evmSignPQPayment).not.toHaveBeenCalled();
});

test('checks the RPC chain before device communication', async () => {
  const { sdk, provider, sign } = setup();
  provider.getNetwork.mockResolvedValueOnce({ chainId: 1 });
  await expect(sign()).rejects.toThrow('Invalid Sepolia network');
  expect(sdk.evmSignPQPayment).not.toHaveBeenCalled();
});

test('rejects a contract digest mismatch before requesting sponsorship', async () => {
  const { provider, sign } = setup();
  provider.call.mockReset().mockResolvedValue('0x989680');
  await expect(sign()).rejects.toThrow('digest mismatch');
  expect(mockAxios.post).not.toHaveBeenCalled();
});

test('rejects a changed device digest before requesting sponsorship', async () => {
  const { sdk, sign } = setup();
  sdk.evmSignPQPayment.mockResolvedValueOnce({
    success: true,
    payload: {
      algorithm: PQ_ALGORITHM,
      publicKey: key,
      digest: '0x00',
      signature,
    },
  });
  await expect(sign()).rejects.toThrow('digest mismatch');
  expect(mockAxios.post).not.toHaveBeenCalled();
});
