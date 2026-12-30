import { Interface } from '@ethersproject/abi';

import { verifyUSDaiCall } from '@onekeyhq/kit-bg/src/services/utils/usdAiTransaction';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { buildEarnStakeConfirmation } from '../earnDepositTask/transactionBuilder';

import { USD_AI_ARBITRUM_ADDRESSES, createUSDaiFundingPlan } from './planner';
import {
  USDaiCancelled,
  isUSDaiConfirmationExpiredError,
  sendUSDaiContinuation,
  withUSDaiConfirmation,
} from './usdAiSend';

jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwap', () => ({}));
jest.mock('../../Earn/pages/EarnRouter/earnFundingContinuation', () => ({
  reserveEarnFundingContinuation: () => ({
    beforeSend: jest.fn(),
    onSafeCancel: jest.fn(),
    onUncertain: jest.fn(),
    onAccepted: jest.fn(),
    onSent: jest.fn(),
  }),
}));
jest.mock('../../Earn/pages/EarnRouter/earnFundingRegistry', () => ({
  refreshEarnFunding: async () => ({
    status: 'funded',
    txId: 'mint',
    receivedAmount: '0.4989',
  }),
}));
jest.mock('../../Earn/tasks/taskAccount', () => ({
  isTaskAccountCurrent: async () => true,
}));
jest.mock('../earnDepositTask/transactionBuilder', () => ({
  buildEarnStakeConfirmation: jest.fn(),
}));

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

it.each(['https://example.org/provider.png', undefined])(
  'uses only the supplied provider logo in stake confirmation after minting (%s)',
  async (protocolLogoURI) => {
    const build = jest.mocked(buildEarnStakeConfirmation);
    const stop = new OneKeyLocalError('Stop before signing');
    build.mockClear().mockRejectedValueOnce(stop);
    await expect(
      sendUSDaiContinuation({
        record: createUSDaiFundingPlan({
          ...account,
          id: 'fixture',
          accountId: 'payer',
          route: 'route_c_pyusd_mint',
          amount: '0.5',
        }),
        kind: 'stake',
        amount: '0.4989',
        token: {
          address: USD_AI_ARBITRUM_ADDRESSES.usdAi,
          symbol: 'USDai',
          name: 'USDai',
          decimals: 18,
        },
        protocolLogoURI,
        fundingTxId: 'mint',
        navigationToTxConfirm: jest.fn(),
        isCurrent: () => true,
        signal: new AbortController().signal,
      }),
    ).rejects.toBe(stop);
    const [{ request, stakingInfo }] = build.mock.calls[0];
    expect(stakingInfo?.protocol).toBe('USDai');
    expect(stakingInfo?.protocolLogoURI).toBe(protocolLogoURI);
    expect(request).not.toHaveProperty('protocolLogoURI');
  },
);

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

it('surfaces USDaiConfirmationExpired after 120s instead of swallowing it as cancel, while keeping user cancel as USDaiCancelled (OK-69509)', async () => {
  jest.useFakeTimers();
  try {
    const record = createUSDaiFundingPlan({
      ...account,
      id: 'fixture-exp',
      accountId: 'payer',
      route: 'route_c_pyusd_mint',
      amount: '0.5',
    });

    // 1) User clicks Confirm after 120s -> closes via BeforeSendAbortError and rejects with USDaiConfirmationExpired
    const promise = sendUSDaiContinuation({
      record,
      kind: 'approve_pyusd',
      amount: '0.4989',
      spender: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      token: {
        address: USD_AI_ARBITRUM_ADDRESSES.pyusd,
        symbol: 'PYUSD',
        name: 'PayPal USD',
        decimals: 6,
      },
      fundingTxId: 'mint',
      navigationToTxConfirm: async (confirmParams) => {
        jest.advanceTimersByTime(120_000);
        try {
          await confirmParams.onBeforePreActions?.();
        } catch (err: unknown) {
          (err as { onAbort?: () => boolean })?.onAbort?.();
        }
      },
      isCurrent: () => true,
      signal: new AbortController().signal,
    });
    const caught = await promise.catch((err: unknown) => err);
    expect(isUSDaiConfirmationExpiredError(caught)).toBe(true);

    // 2) User manually cancels after 120s without confirming -> rejects with USDaiCancelled
    const cancelledPromise = sendUSDaiContinuation({
      record,
      kind: 'approve_pyusd',
      amount: '0.4989',
      spender: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      token: {
        address: USD_AI_ARBITRUM_ADDRESSES.pyusd,
        symbol: 'PYUSD',
        name: 'PayPal USD',
        decimals: 6,
      },
      fundingTxId: 'mint',
      navigationToTxConfirm: async (confirmParams) => {
        jest.advanceTimersByTime(120_000);
        confirmParams.onCancel?.();
      },
      isCurrent: () => true,
      signal: new AbortController().signal,
    });
    await expect(cancelledPromise).rejects.toBeInstanceOf(USDaiCancelled);
  } finally {
    jest.useRealTimers();
  }
});
