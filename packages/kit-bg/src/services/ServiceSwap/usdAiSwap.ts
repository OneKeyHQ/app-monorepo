import { Interface } from '@ethersproject/abi';
import BigNumber from 'bignumber.js';
import { get } from 'lodash';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { swapSlippageAutoValue } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

import {
  buildErc20ApproveEncodedTx,
  isSameEvmAddress,
} from '../../vaults/impls/evm/approveTransactionUtils';

// https://github.com/lifinance/contracts/blob/main/deployments/arbitrum.json
const ROUTER = '0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae';
const SINGLE = 'swapTokensSingleV3ERC20ToERC20';
const MULTIPLE = 'swapTokensMultipleV3ERC20ToERC20';
const SWAP = '(address,address,address,address,uint256,bytes,bool)';
// GenericSwapFacetV3 runs in the Diamond. Only these ERC-20 calls guarantee
// the receiver and minimum output in the outer call.
const router = new Interface([
  `function ${SINGLE}(bytes32,string,string,address,uint256,${SWAP})`,
  `function ${MULTIPLE}(bytes32,string,string,address,uint256,${SWAP}[])`,
]);

export type IUSDaiSwapRequest = {
  route: 'route_a_direct_susdai' | 'route_c_pyusd_mint';
  accountId: string;
  networkId: string;
  owner: string;
  amount: string;
  quote: IFetchQuoteResult;
  build: IFetchQuoteResult;
  encodedTx: unknown;
};

function rejectSwap(): never {
  throw new OneKeyLocalError('Unsupported USD.AI swap');
}

function isAddress(value: unknown, address: string) {
  return typeof value === 'string' && isSameEvmAddress(value, address);
}

function readCall(tx: unknown, owner: string, target: string) {
  if (
    !tx ||
    typeof tx !== 'object' ||
    !('from' in tx) ||
    !isAddress(tx.from, owner) ||
    !('to' in tx) ||
    !isAddress(tx.to, target) ||
    !('value' in tx) ||
    typeof tx.value !== 'string' ||
    !/^(?:0x)?0+$/i.test(tx.value) ||
    ('chainId' in tx &&
      tx.chainId !== undefined &&
      !/^(?:42161|0xa4b1)$/i.test(String(tx.chainId))) ||
    ('authorizationList' in tx && tx.authorizationList !== undefined) ||
    ('type' in tx &&
      tx.type !== undefined &&
      ![0, 1, 2].includes(Number(tx.type))) ||
    ('txType' in tx &&
      tx.txType !== undefined &&
      ![0, 1, 2].includes(Number(tx.txType))) ||
    ('customData' in tx && tx.customData !== undefined) ||
    !('data' in tx) ||
    typeof tx.data !== 'string' ||
    ('input' in tx && tx.input !== undefined && tx.input !== tx.data)
  )
    return rejectSwap();
  return tx.data.toLowerCase();
}

function minimumOutput(result: IFetchQuoteResult, decimals: number) {
  const expected = new BigNumber(result.toAmount ?? '').shiftedBy(decimals);
  const minimum = expected
    .times(100 - swapSlippageAutoValue)
    .shiftedBy(-2)
    .integerValue(BigNumber.ROUND_DOWN);
  if (!expected.isInteger() || !minimum.gt(0) || expected.gte('1e78'))
    return rejectSwap();
  if (result.minToAmount === undefined) return minimum;
  const explicit = new BigNumber(result.minToAmount).shiftedBy(decimals);
  if (!explicit.isInteger() || !explicit.gt(0) || explicit.gt(expected))
    return rejectSwap();
  return BigNumber.max(minimum, explicit);
}

function decodeSwap(data: string) {
  try {
    const parsed = router.parseTransaction({ data });
    if (
      router.encodeFunctionData(parsed.name, parsed.args).toLowerCase() === data
    )
      return parsed;
  } catch {
    // Malformed ABI errors can include the complete untrusted transaction.
  }
  return rejectSwap();
}

export function verifyUSDaiSwap({
  route,
  accountId,
  networkId,
  owner,
  amount,
  quote,
  build,
  encodedTx,
}: IUSDaiSwapRequest) {
  const direct = route === 'route_a_direct_susdai';
  const target = direct ? ArbitrumSUSDai : ArbitrumPYUSD;
  const decimals = direct ? 18 : 6;
  const input = new BigNumber(amount).shiftedBy(6);
  if (
    (!direct && route !== 'route_c_pyusd_mint') ||
    networkId !== getNetworkIdsMap().arbitrum ||
    !input.isInteger() ||
    !input.gt(0) ||
    input.gte('1e78')
  )
    return rejectSwap();

  // LI.FI returns the spender in the quote's step.estimate. A build may
  // omit allowance metadata, but may never change the approved deployment.
  const estimate: unknown = get(
    quote.quoteResultCtx,
    'lifiQuoteResultCtx.stepInfo.estimate',
  );
  if (
    !estimate ||
    typeof estimate !== 'object' ||
    !('approvalAddress' in estimate) ||
    !isAddress(estimate.approvalAddress, ROUTER) ||
    !('toAmountMin' in estimate) ||
    typeof estimate.toAmountMin !== 'string' ||
    !/^[1-9]\d{0,77}$/.test(estimate.toAmountMin)
  )
    return rejectSwap();

  const minimum = new BigNumber(estimate.toAmountMin);
  for (const result of [quote, build]) {
    const { fromTokenInfo: from, toTokenInfo: to } = result;
    if (
      !/^(?:swap)?li[.]?fi$/i.test(result.info.provider) ||
      from.networkId !== networkId ||
      to.networkId !== networkId ||
      from.isNative ||
      to.isNative ||
      from.decimals !== 6 ||
      to.decimals !== decimals ||
      !isAddress(from.contractAddress, ArbitrumUSDC) ||
      !isAddress(to.contractAddress, target) ||
      !new BigNumber(result.fromAmount ?? '').eq(amount) ||
      [
        result.allowanceResult?.allowanceTarget,
        result.approvedInfo?.allowanceTarget,
      ].some((spender) => spender !== undefined && !isAddress(spender, ROUTER))
    )
      return rejectSwap();
  }

  const data = readCall(encodedTx, owner, ROUTER);
  const { name, args } = decodeSwap(data);
  const [, integrator, , receiver, minAmountOut, swaps] = args;
  const output = new BigNumber(String(minAmountOut));
  if (
    integrator !== 'onekey' ||
    !isAddress(receiver, owner) ||
    output.lt(minimum) ||
    output.lt(minimumOutput(quote, decimals)) ||
    output.lt(minimumOutput(build, decimals))
  )
    return rejectSwap();

  // Single always pulls fromAmount. Multiple pulls only requiresDeposit
  // entries, including fee legs. Intermediate swaps use the router balance.
  const legs: readonly (readonly unknown[])[] =
    name === SINGLE ? [swaps] : swaps;
  if (!isAddress(legs.at(-1)?.[3], target)) return rejectSwap();
  let spent = new BigNumber(0);
  for (const [, , asset, , value, , deposit] of legs) {
    if (name === SINGLE || deposit === true) {
      if (!isAddress(asset, ArbitrumUSDC)) return rejectSwap();
      spent = spent.plus(String(value));
    }
  }
  if (!spent.eq(input)) return rejectSwap();
  return { accountId, owner, amount, data, spender: ROUTER };
}

export type IVerifiedUSDaiSwap = ReturnType<typeof verifyUSDaiSwap>;

export function assertUSDaiSwapBatch({
  verified,
  approvalCount,
  unsignedTxs,
}: {
  verified: IVerifiedUSDaiSwap;
  approvalCount: number;
  unsignedTxs: readonly IUnsignedTxPro[];
}) {
  const { accountId, owner, amount, data } = verified;
  if (
    ![0, 1, 2].includes(approvalCount) ||
    unsignedTxs.length !== approvalCount + 1
  )
    return rejectSwap();
  unsignedTxs.forEach((tx, index) => {
    if (
      (tx.networkId !== undefined &&
        tx.networkId !== getNetworkIdsMap().arbitrum) ||
      (tx.accountId !== undefined && tx.accountId !== accountId)
    )
      rejectSwap();
    if (index === approvalCount) {
      if (
        !tx.swapInfo ||
        tx.approveInfo ||
        readCall(tx.encodedTx, owner, ROUTER) !== data
      )
        rejectSwap();
      return;
    }
    const expected = buildErc20ApproveEncodedTx({
      owner,
      spender: ROUTER,
      amount: index === approvalCount - 1 ? amount : '0',
      tokenInfo: {
        address: ArbitrumUSDC,
        decimals: 6,
        symbol: 'USDC',
        name: 'USD Coin',
        isNative: false,
      },
    });
    if (
      !tx.approveInfo ||
      tx.swapInfo ||
      readCall(tx.encodedTx, owner, ArbitrumUSDC) !== expected.data
    )
      rejectSwap();
  });
}
