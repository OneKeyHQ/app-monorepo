import { Interface } from '@ethersproject/abi';

import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';

import {
  assertUSDaiSwapBatch,
  isUSDaiSwapQuoteExpiredError,
  verifyUSDaiSwap,
} from './usdAiSwap';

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

  it('accepts sub-10 bps LI.FI build quote drift and marks larger adverse drift as quote expired (OK-69508)', () => {
    const base = fixture({ direct: true });
    // 0.0012 bps adverse drift (1.0 -> 0.99999988, 1% slippage -> 989999881200000000)
    const minorDrift = fixture({
      direct: true,
      minimum: '989999881200000000',
    });
    expect(
      verifyUSDaiSwap({
        ...minorDrift.request,
        quote: base.request.quote,
        build: { ...minorDrift.request.build, toAmount: '0.99999988' },
      }).spender,
    ).toBe(router);

    // Exactly 10 bps adverse drift (1.0 -> 0.999, 1% slippage -> 989010000000000000)
    const boundary = fixture({
      direct: true,
      minimum: '989010000000000000',
    });
    expect(
      verifyUSDaiSwap({
        ...boundary.request,
        quote: base.request.quote,
        build: { ...boundary.request.build, toAmount: '0.999' },
      }).spender,
    ).toBe(router);

    // > 10 bps adverse drift (1.0 -> 0.9989, 1% slippage -> 988911000000000000): structured expired error
    const expired = fixture({
      direct: true,
      minimum: '988911000000000000',
    });
    let caught: unknown;
    try {
      verifyUSDaiSwap({
        ...expired.request,
        quote: base.request.quote,
        build: { ...expired.request.build, toAmount: '0.9989' },
      });
    } catch (error) {
      caught = error;
    }
    expect(isUSDaiSwapQuoteExpiredError(caught)).toBe(true);

    // Malicious receiver alongside > 10 bps drift must still reject as Unsupported USD.AI swap, never expired
    const malicious = fixture({
      direct: true,
      receiver: other,
      minimum: '988911000000000000',
    });
    let maliciousError: unknown;
    try {
      verifyUSDaiSwap({
        ...malicious.request,
        quote: base.request.quote,
        build: { ...malicious.request.build, toAmount: '0.9989' },
      });
    } catch (error) {
      maliciousError = error;
    }
    expect(maliciousError).toBeDefined();
    expect(isUSDaiSwapQuoteExpiredError(maliciousError)).toBe(false);
  });

  it.each([
    {
      label: '6-decimal Route C',
      direct: false,
      strictMinToAmount: '0.995',
      strictUnits: '995000',
      oneUnitBelowStrict: '994999',
      driftedBelowStrict: '994005',
      oneUnitBelowOrdinary: '989999',
      expiredBuildAmount: '0.9989',
    },
    {
      label: '18-decimal Route A',
      direct: true,
      strictMinToAmount: '0.995',
      strictUnits: '995000000000000000',
      oneUnitBelowStrict: '994999999999999999',
      driftedBelowStrict: '994005000000000000',
      oneUnitBelowOrdinary: '989999999999999999',
      expiredBuildAmount: '0.9989',
    },
  ])(
    'preserves stricter explicit quote floors without 1-unit relaxation or drift scaling ($label)',
    ({
      direct,
      strictMinToAmount,
      strictUnits,
      oneUnitBelowStrict,
      driftedBelowStrict,
      oneUnitBelowOrdinary,
      expiredBuildAmount,
    }) => {
      // Ordinary zero-drift floor rejects 1 base unit below 1% slippage floor
      expect(() =>
        verifyUSDaiSwap(
          fixture({ direct, minimum: oneUnitBelowOrdinary }).request,
        ),
      ).toThrow('Unsupported USD.AI swap');

      const strictQuote = {
        ...fixture({ direct }).request.quote,
        minToAmount: strictMinToAmount,
      };
      const strictEstimateQuote = {
        ...fixture({ direct }).request.quote,
        quoteResultCtx: {
          lifiQuoteResultCtx: {
            stepInfo: {
              estimate: {
                approvalAddress: router,
                toAmountMin: strictUnits,
              },
            },
          },
        },
      };

      for (const quote of [strictQuote, strictEstimateQuote]) {
        // Zero drift: 1 base unit below promised strict floor MUST reject
        expect(() =>
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: oneUnitBelowStrict }).request,
            quote,
          }),
        ).toThrow('Unsupported USD.AI swap');

        // Zero drift: exact promised strict floor succeeds
        expect(
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: strictUnits }).request,
            quote,
          }).spender,
        ).toBe(router);

        // 10 bps adverse drift: calldata above ordinary slippage floor but below strict floor MUST reject
        expect(() =>
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: driftedBelowStrict }).request,
            quote,
            build: { ...fixture({ direct }).request.build, toAmount: '0.999' },
          }),
        ).toThrow('Unsupported USD.AI swap');

        // 10 bps adverse drift: calldata still honoring the strict floor succeeds
        expect(
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: strictUnits }).request,
            quote,
            build: { ...fixture({ direct }).request.build, toAmount: '0.999' },
          }).spender,
        ).toBe(router);

        // > 10 bps adverse drift: expired only if calldata honored strict floor; otherwise hard reject
        let expiredErr: unknown;
        try {
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: strictUnits }).request,
            quote,
            build: {
              ...fixture({ direct }).request.build,
              toAmount: expiredBuildAmount,
            },
          });
        } catch (err) {
          expiredErr = err;
        }
        expect(isUSDaiSwapQuoteExpiredError(expiredErr)).toBe(true);

        let hardRejectErr: unknown;
        try {
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: oneUnitBelowStrict }).request,
            quote,
            build: {
              ...fixture({ direct }).request.build,
              toAmount: expiredBuildAmount,
            },
          });
        } catch (err) {
          hardRejectErr = err;
        }
        expect(hardRejectErr).toBeDefined();
        expect(isUSDaiSwapQuoteExpiredError(hardRejectErr)).toBe(false);

        // Tighter build.slippage (0.5%) must NOT reclassify the quote's 1%-slippage strict floor as ordinary
        expect(() =>
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: driftedBelowStrict }).request,
            quote,
            build: {
              ...fixture({ direct }).request.build,
              toAmount: '0.999',
              slippage: 0.5,
            },
          }),
        ).toThrow('Unsupported USD.AI swap');

        expect(
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: strictUnits }).request,
            quote,
            build: {
              ...fixture({ direct }).request.build,
              toAmount: '0.999',
              slippage: 0.5,
            },
          }).spender,
        ).toBe(router);

        let mixedSlippageHardReject: unknown;
        try {
          verifyUSDaiSwap({
            ...fixture({ direct, minimum: driftedBelowStrict }).request,
            quote,
            build: {
              ...fixture({ direct }).request.build,
              toAmount: expiredBuildAmount,
              slippage: 0.5,
            },
          });
        } catch (err) {
          mixedSlippageHardReject = err;
        }
        expect(mixedSlippageHardReject).toBeDefined();
        expect(isUSDaiSwapQuoteExpiredError(mixedSlippageHardReject)).toBe(
          false,
        );
      }
    },
  );

  it('accepts LI.FI ceiling-rounded estimate.toAmountMin under tiny adverse build drift while preserving explicit 1-unit stricter floors (OK-69508)', () => {
    // Real 100,000 USDC -> sUSDai quote from OK-69508 retest CSV (0.5% slippage):
    // quoteExpected * 0.995 = 87490383595011452631611.445
    // App floor = ...11, LI.FI ceiling estimate.toAmountMin = ...12 (+1 wei)
    const usdcAtoms = '100000000000';
    const quoteToAmount = '87930.033763830605659911';
    const buildToAmount = '87930.033760969102659911'; // -3.25e-7 bps drift
    const lifiRoundedQuoteMin = '87490383595011452631612';
    const lifiRoundedBuildMin = '87490383592164257146612';
    const base = fixture({
      direct: true,
      minimum: lifiRoundedBuildMin,
      legs: [leg(usdcAtoms, ArbitrumSUSDai)],
    }).request;
    const roundedQuote = {
      ...base.quote,
      fromAmount: '100000',
      toAmount: quoteToAmount,
      quoteResultCtx: {
        lifiQuoteResultCtx: {
          stepInfo: {
            action: { slippage: 0.005 },
            estimate: {
              approvalAddress: router,
              toAmountMin: lifiRoundedQuoteMin,
            },
          },
        },
      },
    };
    const driftedBuild = {
      ...base.build,
      fromAmount: '100000',
      toAmount: buildToAmount,
      slippage: 0.5,
    };

    expect(
      verifyUSDaiSwap({
        ...base,
        amount: '100000',
        quote: roundedQuote,
        build: driftedBuild,
      }).spender,
    ).toBe(router);

    // Explicit quote.minToAmount at the exact same +1 wei value IS an explicit promise and MUST reject
    expect(() =>
      verifyUSDaiSwap({
        ...base,
        amount: '100000',
        quote: {
          ...roundedQuote,
          minToAmount: '87490.383595011452631612',
        },
        build: driftedBuild,
      }),
    ).toThrow('Unsupported USD.AI swap');

    // estimate.toAmountMin 1 wei ABOVE LI.FI's own slippage ceiling (...13) MUST still reject
    expect(() =>
      verifyUSDaiSwap({
        ...base,
        amount: '100000',
        quote: {
          ...roundedQuote,
          quoteResultCtx: {
            lifiQuoteResultCtx: {
              stepInfo: {
                action: { slippage: 0.005 },
                estimate: {
                  approvalAddress: router,
                  toAmountMin: '87490383595011452631613',
                },
              },
            },
          },
        },
        build: driftedBuild,
      }),
    ).toThrow('Unsupported USD.AI swap');
  });
});
