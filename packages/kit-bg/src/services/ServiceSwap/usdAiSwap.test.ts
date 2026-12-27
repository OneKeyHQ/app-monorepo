import { Interface } from '@ethersproject/abi';

import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';

import { assertUSDaiSwapBatch, verifyUSDaiSwap } from './usdAiSwap';

const router = '0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae';
const owner = '0x1111111111111111111111111111111111111111';
const other = '0x2222222222222222222222222222222222222222';
const account = { networkId: 'evm--42161', accountId: 'fixture' };
const abi = new Interface([
  'function swapTokensSingleV3ERC20ToERC20(bytes32,string,string,address,uint256,(address,address,address,address,uint256,bytes,bool))',
  'function swapTokensMultipleV3ERC20ToERC20(bytes32,string,string,address,uint256,(address,address,address,address,uint256,bytes,bool)[])',
  'function approve(address,uint256)',
]);

function leg(
  amount: string,
  target: string,
  token = ArbitrumUSDC,
  deposit = true,
) {
  return [
    other,
    other,
    token,
    target.toLowerCase(),
    amount,
    '0xabcdef01',
    deposit,
  ];
}

function fixture({
  direct = false,
  receiver = owner,
  integrator = 'onekey',
  minimum,
  legs,
}: {
  direct?: boolean;
  receiver?: string;
  integrator?: string;
  minimum?: string;
  legs?: ReturnType<typeof leg>[];
} = {}) {
  const target = direct ? ArbitrumSUSDai : ArbitrumPYUSD;
  const toAmountMin = direct ? '990000000000000000' : '990000';
  const fromTokenInfo = {
    networkId: account.networkId,
    symbol: 'USDC',
    contractAddress: ArbitrumUSDC,
    decimals: 6,
  };
  const toTokenInfo = {
    ...fromTokenInfo,
    symbol: direct ? 'sUSDai' : 'PYUSD',
    contractAddress: target,
    decimals: direct ? 18 : 6,
  };
  const build = {
    info: { provider: 'SwapLifi', providerName: 'LI.FI' },
    fromTokenInfo,
    toTokenInfo,
    fromAmount: '1',
    toAmount: '1',
  };
  const quote = {
    ...build,
    approvedInfo: { isApproved: true },
    quoteResultCtx: {
      lifiQuoteResultCtx: {
        stepInfo: { estimate: { approvalAddress: router, toAmountMin } },
      },
    },
  };
  const data = abi.encodeFunctionData(
    legs
      ? 'swapTokensMultipleV3ERC20ToERC20'
      : 'swapTokensSingleV3ERC20ToERC20',
    [
      `0x${'ab'.repeat(32)}`,
      integrator,
      '',
      receiver,
      minimum ?? toAmountMin,
      legs ?? leg('1000000', target),
    ],
  );
  const encodedTx = { from: owner, to: router, value: '0x0', data };
  const request = {
    ...account,
    route: direct
      ? ('route_a_direct_susdai' as const)
      : ('route_c_pyusd_mint' as const),
    owner,
    amount: '1',
    quote,
    build,
    encodedTx,
  };
  const swap = {
    encodedTx: { ...encodedTx, chainId: '0xa4b1', nonce: 4 },
    swapInfo: {
      protocol: EProtocolOfExchange.SWAP,
      accountAddress: owner,
      receivingAddress: owner,
      sender: { token: fromTokenInfo, amount: '1', accountInfo: account },
      receiver: { token: toTokenInfo, amount: '1', accountInfo: account },
      swapBuildResData: { result: build },
    },
  };
  return { request, swap };
}

function approval(amount: string, spender = router) {
  return {
    approveInfo: { owner, amount: '1', spender: router },
    encodedTx: {
      from: owner,
      to: ArbitrumUSDC,
      value: '0',
      data: abi.encodeFunctionData('approve', [spender, amount]),
    },
  };
}

describe('USD.AI USDC swaps', () => {
  it('never loosens the 1% cap and keeps stricter LI.FI or build tolerances', () => {
    const { request } = fixture();
    const quote = { ...request.quote, autoSuggestedSlippage: 3 };
    expect(verifyUSDaiSwap({ ...request, quote }).spender).toBe(router);
    const { estimate } = quote.quoteResultCtx.lifiQuoteResultCtx.stepInfo;
    const stricter = {
      ...quote,
      quoteResultCtx: {
        lifiQuoteResultCtx: {
          stepInfo: { estimate, action: { slippage: 0.005 } },
        },
      },
    };
    expect(() => verifyUSDaiSwap({ ...request, quote: stricter })).toThrow();
    expect(() =>
      verifyUSDaiSwap({
        ...request,
        build: { ...request.build, slippage: 0.5 },
      }),
    ).toThrow();
    const safe = fixture({ minimum: '995000' }).request;
    expect(verifyUSDaiSwap({ ...safe, quote: stricter }).spender).toBe(router);
    const loose = fixture({ minimum: '970000' }).request;
    estimate.toAmountMin = '970000';
    expect(() => verifyUSDaiSwap({ ...loose, quote })).toThrow();
  });

  it.each([false, true])(
    'accepts both verified targets and exact approval batches (direct: %s)',
    (direct) => {
      const { request, swap } = fixture({ direct });
      const verified = verifyUSDaiSwap(request);
      expect(verified.spender).toBe(router);
      for (const approvals of [
        [],
        [approval('1000000')],
        [approval('0'), approval('1000000')],
      ]) {
        assertUSDaiSwapBatch({
          verified,
          approvalCount: approvals.length,
          unsignedTxs: [...approvals, swap],
        });
      }
    },
  );

  it('counts only deposited USDC in a split fee route', () => {
    const legs = [
      leg('1000', ArbitrumUSDC),
      leg('999000', other),
      leg('950000', ArbitrumPYUSD, other, false),
    ];
    expect(verifyUSDaiSwap(fixture({ legs }).request).spender).toBe(router);
    for (const invalid of [leg('1', ArbitrumUSDC), leg('1', other, other)]) {
      expect(() =>
        verifyUSDaiSwap(fixture({ legs: [invalid, ...legs] }).request),
      ).toThrow();
    }
  });

  it('rejects unrelated spenders in matching quotes, builds or just the LI.FI step', () => {
    const { request } = fixture();
    const allowanceResult = { allowanceTarget: other, amount: '1' };
    const build = { ...request.build, allowanceResult };
    expect(() => verifyUSDaiSwap({ ...request, build })).toThrow();
    expect(() =>
      verifyUSDaiSwap({
        ...request,
        build,
        quote: { ...request.quote, allowanceResult },
      }),
    ).toThrow();
    request.quote.quoteResultCtx.lifiQuoteResultCtx.stepInfo.estimate.approvalAddress =
      other;
    expect(() => verifyUSDaiSwap(request)).toThrow();
  });

  it('accepts empty or OneKey LI.FI calldata integrator values when all fund invariants hold (OK-70279)', () => {
    const splitFeeLegs = [
      leg('3000', ArbitrumUSDC),
      leg('997000', ArbitrumSUSDai),
    ];
    for (const integrator of ['', 'onekey']) {
      expect(
        verifyUSDaiSwap(fixture({ direct: true, integrator }).request).spender,
      ).toBe(router);
      expect(
        verifyUSDaiSwap(
          fixture({ direct: true, integrator, legs: splitFeeLegs }).request,
        ).spender,
      ).toBe(router);
      expect(verifyUSDaiSwap(fixture({ integrator }).request).spender).toBe(
        router,
      );
    }
  });

  it('checks the actual call even without approval', () => {
    const { request } = fixture();
    for (const patch of [
      { to: other },
      { from: other },
      { value: '1' },
      { chainId: '1' },
      { data: '0x12345678' },
      { input: '0x12345678' },
      { type: '0x4' },
      { authorizationList: [] },
    ]) {
      expect(() =>
        verifyUSDaiSwap({
          ...request,
          encodedTx: { ...request.encodedTx, ...patch },
        }),
      ).toThrow();
    }
    for (const args of [
      { receiver: other },
      { integrator: 'other' },
      { minimum: '989999' },
      { legs: [leg('1000000', other)] },
      { legs: [leg('999999', ArbitrumPYUSD)] },
    ]) {
      expect(() => verifyUSDaiSwap(fixture(args).request)).toThrow();
    }
    expect(() =>
      verifyUSDaiSwap({ ...request, networkId: 'evm--1' }),
    ).toThrow();
    expect(() =>
      verifyUSDaiSwap({
        ...request,
        quote: { ...request.quote, minToAmount: '0.995' },
      }),
    ).toThrow();
  });

  it('binds approved amounts and exact calldata to the final unsigned transactions', () => {
    const { request, swap } = fixture();
    const verified = verifyUSDaiSwap(request);
    const changed = fixture({ minimum: '999000' }).swap;
    for (const unsignedTxs of [
      [swap],
      [approval('1000000', other), swap],
      [approval('1000001'), swap],
      [approval('1000000'), changed],
      [swap, swap],
      [approval('0'), approval('1000000'), swap],
    ]) {
      expect(() =>
        assertUSDaiSwapBatch({ verified, approvalCount: 1, unsignedTxs }),
      ).toThrow();
    }
  });
});
