import { Interface } from '@ethersproject/abi';

import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDai,
} from '@onekeyhq/shared/src/consts/addresses';

import {
  getUSDaiAssetsForShares,
  verifyUSDaiApproval,
  verifyUSDaiTransaction,
} from './usdAiTransaction';

const abi = new Interface([
  'function deposit(uint256,address,uint256,uint16)',
  'function requestRedeem(uint256,address,address)',
  'function redeem(uint256,address,address)',
  'function maxRedeem(address) view returns (uint256)',
  'function maxWithdraw(address) view returns (uint256)',
  'function convertToShares(uint256) view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
]);
const owner = '0x1111111111111111111111111111111111111111';
const amount = '1.000000000000000001';
const raw = '1000000000000000001';
const params = {
  provider: 'usdai',
  symbol: 'USDai',
  networkId: 'evm--42161',
  accountId: 'test',
  protocolVault: ArbitrumSUSDai,
  amount,
};
const claim = {
  action: 'claim' as const,
  params: {
    ...params,
    vault: ArbitrumSUSDai,
    claimTokenAddress: ArbitrumUSDai,
  },
};
const stake = {
  action: 'stake' as const,
  params: { ...params, inputTokenAddress: ArbitrumUSDai },
};
const withdraw = { action: 'withdraw' as const, params };
const transaction = (name: string, args: string[]) => ({
  from: owner,
  to: ArbitrumSUSDai,
  value: '0x0',
  data: abi.encodeFunctionData(name, args),
});
const call = transaction('deposit', [raw, owner, '995', '42']);
const read = async (to: string, data: string) => {
  expect(to).toBe(ArbitrumSUSDai.toLowerCase());
  const { name, args } = abi.parseTransaction({ data });
  if (name === 'convertToShares') expect(String(args[0])).toBe(raw);
  else expect(String(args[0])).toBe(owner);
  return abi.encodeFunctionResult(name, [
    name === 'maxWithdraw' ? raw : '1000',
  ]);
};

it('checks standard stake input, owner and minimum shares against the fixed deployment', async () => {
  await verifyUSDaiTransaction(stake, owner, call, read);
  for (const changed of [
    null,
    { ...call, from: ArbitrumUSDai },
    { ...call, value: '0x1' },
    { ...call, chainId: 1 },
    { ...call, to: ArbitrumPYUSD },
    { ...call, authorizationList: [] },
    { ...call, data: `${call.data}00` },
    transaction('deposit', [raw, owner, '994', '42']),
    transaction('deposit', [raw, ArbitrumPYUSD, '995', '42']),
    transaction('deposit', ['1', owner, '995', '42']),
  ])
    await expect(
      verifyUSDaiTransaction(stake, owner, changed, read),
    ).rejects.toThrow();
  for (const change of [
    { networkId: 'evm--1' },
    { protocolVault: ArbitrumUSDai },
    { inputTokenAddress: ArbitrumPYUSD },
    { slippage: 0 },
  ])
    await expect(
      verifyUSDaiTransaction(
        { action: 'stake', params: { ...stake.params, ...change } },
        owner,
        call,
        read,
      ),
    ).rejects.toThrow();
});
it('binds queued withdrawals, including Max, to the reviewed sUSDai shares and both owners', async () => {
  const queue = transaction('requestRedeem', [raw, owner, owner]);
  await verifyUSDaiTransaction(withdraw, owner, queue, read);
  for (const changed of [
    transaction('redeem', [raw, owner, owner]),
    transaction('requestRedeem', [raw, ArbitrumUSDai, owner]),
    transaction('requestRedeem', [raw, owner, ArbitrumPYUSD]),
    transaction('requestRedeem', ['1000000000000000002', owner, owner]),
  ])
    await expect(
      verifyUSDaiTransaction(
        { action: 'withdraw', params: { ...params, withdrawAll: true } },
        owner,
        changed,
        read,
      ),
    ).rejects.toThrow();
});
it('checks principal assets separately from shares and refuses an unverified reward proxy or missing reads', async () => {
  const redeem = transaction('redeem', ['1000', owner, owner]);
  await verifyUSDaiTransaction(claim, owner, redeem, read);
  for (const changed of [
    call,
    transaction('redeem', [raw, owner, owner]),
    transaction('redeem', ['1000', ArbitrumUSDai, owner]),
  ])
    await expect(
      verifyUSDaiTransaction(claim, owner, changed, read),
    ).rejects.toThrow();
  await expect(
    verifyUSDaiTransaction(claim, owner, redeem, async () => '0x0'),
  ).rejects.toThrow();
  for (const change of [
    { amount: '1' },
    { claimType: 'airdrop' as const },
    { claimTokenAddress: ArbitrumPYUSD },
  ])
    await expect(
      verifyUSDaiTransaction(
        { action: 'claim', params: { ...claim.params, ...change } },
        owner,
        redeem,
        read,
      ),
    ).rejects.toThrow();
});

it.each([true, false])(
  'checks the final ERC20 approval bytes for mint=%s',
  (mint) => {
    const token = mint ? ArbitrumPYUSD : ArbitrumUSDai;
    const spender = mint ? ArbitrumUSDai : ArbitrumSUSDai;
    const approve = new Interface(['function approve(address,uint256)']);
    const rawAmount = mint ? '1000001' : raw;
    const value = mint ? '1.000001' : amount;
    const tx = {
      from: owner,
      to: token,
      value: '0x0',
      data: approve.encodeFunctionData('approve', [spender, rawAmount]),
    };
    verifyUSDaiApproval(tx, owner, value, mint);
    for (const changed of [
      { ...tx, to: spender },
      { ...tx, from: spender },
      {
        ...tx,
        data: approve.encodeFunctionData('approve', [owner, rawAmount]),
      },
      {
        ...tx,
        data: approve.encodeFunctionData('approve', [spender, '1000002']),
      },
      { ...tx, value: '0x1' },
      { ...tx, chainId: 1 },
      { ...tx, authorizationList: [] },
      { ...tx, txType: '0x4' },
      undefined,
    ])
      expect(() => verifyUSDaiApproval(changed, owner, value, mint)).toThrow();
  },
);

it('uses the pinned vault to convert the exact quoted shares into USDai for rewards', async () => {
  const result = await getUSDaiAssetsForShares(amount, async (to, data) => {
    expect(to).toBe(ArbitrumSUSDai.toLowerCase());
    expect(data).toBe(abi.encodeFunctionData('convertToAssets', [raw]));
    return abi.encodeFunctionResult('convertToAssets', ['1234567890000000001']);
  });
  expect(result).toBe('1.234567890000000001');
  await expect(
    getUSDaiAssetsForShares(amount, async () => '0x0'),
  ).rejects.toThrow();
});
