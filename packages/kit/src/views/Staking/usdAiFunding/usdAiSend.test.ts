import { Interface } from '@ethersproject/abi';

import { verifyUSDaiCall } from '@onekeyhq/kit-bg/src/services/utils/usdAiTransaction';

import { USD_AI_ARBITRUM_ADDRESSES } from './planner';
import { withUSDaiConfirmation } from './usdAiSend';

jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwap', () => ({}));

const owner = '0x1111111111111111111111111111111111111111';
const account = { networkId: 'evm--42161', accountAddress: owner };
const mint = new Interface(['function deposit(uint256,address)']);
const deposit = new Interface([
  'function deposit(uint256,address,uint256,uint16)',
]);
const tx = {
  from: owner,
  to: USD_AI_ARBITRUM_ADDRESSES.usdAi,
  value: '0x0',
  chainId: '0xa4b1',
  data: mint.encodeFunctionData('deposit', ['1234567', owner]),
};

it('verifies the exact PYUSD input in base units and permits gas edits', () => {
  const reviewed = verifyUSDaiCall(tx, account, true, '1.234567');
  expect(
    verifyUSDaiCall(
      { ...tx, gasLimit: '0x1234' },
      account,
      true,
      '1.234567',
      reviewed,
    ),
  ).toBe(tx.data);
});
it.each([
  { from: USD_AI_ARBITRUM_ADDRESSES.usdc },
  { to: USD_AI_ARBITRUM_ADDRESSES.usdc },
  { value: '0x1' },
  { chainId: '0x1' },
  { data: '0x' },
  { data: `${tx.data}00` },
  { data: `0x00000000${tx.data.slice(10)}` },
  {
    data: mint.encodeFunctionData('deposit', [
      '1234567',
      USD_AI_ARBITRUM_ADDRESSES.usdc,
    ]),
  },
  { data: mint.encodeFunctionData('deposit', ['1234568', owner]) },
])('blocks a mint with changed transaction fields %j', (change) => {
  expect(() =>
    verifyUSDaiCall({ ...tx, ...change }, account, true, '1.234567'),
  ).toThrow();
});
it('checks 18-decimal stake input and binds minimum shares and referral across confirmation', () => {
  const stake = (min: string, referral: number) => ({
    ...tx,
    to: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
    data: deposit.encodeFunctionData('deposit', [
      '5000000000000000001',
      owner,
      min,
      referral,
    ]),
  });
  const amount = '5.000000000000000001';
  const reviewed = verifyUSDaiCall(stake('4', 1), account, false, amount);
  expect(verifyUSDaiCall(stake('4', 1), account, false, amount, reviewed)).toBe(
    reviewed,
  );
  for (const changed of [stake('3', 1), stake('4', 2)])
    expect(() =>
      verifyUSDaiCall(changed, account, false, amount, reviewed),
    ).toThrow();
  for (const invalid of [stake('0', 1), stake('4', 0)])
    expect(() => verifyUSDaiCall(invalid, account, false, amount)).toThrow();
  expect(() => verifyUSDaiCall(stake('4', 1), account, false, '5')).toThrow();
});

it('binds the reviewed call by value before fee edits and rejects a changed batch', async () => {
  const send = jest.fn();
  const reviewed = { ...tx };
  const navigate = withUSDaiConfirmation('usdai', async ({ onBeforeSend }) => {
    const unsigned = {
      encodedTx: { ...reviewed, gasLimit: '0x1234' },
      uuid: 'deposit',
    };
    await onBeforeSend?.({ unsignedTxs: [unsigned] });
    expect(send).toHaveBeenCalledTimes(1);
    await expect(
      onBeforeSend?.({ unsignedTxs: [unsigned, unsigned] }),
    ).rejects.toThrow();
    reviewed.data = mint.encodeFunctionData('deposit', ['1234568', owner]);
    await expect(
      onBeforeSend?.({ unsignedTxs: [{ ...unsigned, encodedTx: reviewed }] }),
    ).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });
  await navigate({ encodedTx: reviewed, onBeforeSend: send });
});
