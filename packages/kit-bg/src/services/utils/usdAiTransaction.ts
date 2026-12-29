import { Interface } from '@ethersproject/abi';
import BigNumber from 'bignumber.js';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDai,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IStakeBaseParams,
  IStakeClaimBaseParams,
  IWithdrawBaseParams,
} from '@onekeyhq/shared/types/staking';

import {
  buildErc20ApproveEncodedTx,
  isSameEvmAddress,
} from '../../vaults/impls/evm/approveTransactionUtils';

const vault = ArbitrumSUSDai.toLowerCase();
const usdAi = ArbitrumUSDai.toLowerCase();
const mintCall = new Interface(['function deposit(uint256,address)']);
const staking = new Interface([
  'function deposit(uint256,address,uint256,uint16)',
  'function requestRedeem(uint256,address,address)',
  'function redeem(uint256,address,address)',
  'function maxRedeem(address) view returns (uint256)',
  'function maxWithdraw(address) view returns (uint256)',
  'function convertToShares(uint256) view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
]);

function invalid(): never {
  throw new OneKeyLocalError('Unexpected USD.AI transaction');
}

function units(amount: string, decimals = 18) {
  const raw = new BigNumber(amount).shiftedBy(decimals);
  if (!raw.isInteger() || !raw.gt(0) || raw.gte('1e78')) invalid();
  return raw.toFixed();
}

// Capture primitives before the wallet can edit gas and nonce. Fee changes
// must never change the call or attach an EIP-7702 authorization.
function readEnvelope(tx: unknown) {
  if (
    !tx ||
    typeof tx !== 'object' ||
    !('from' in tx) ||
    typeof tx.from !== 'string' ||
    !/^0x[\da-f]{40}$/i.test(tx.from) ||
    !('to' in tx) ||
    typeof tx.to !== 'string' ||
    !/^0x[\da-f]{40}$/i.test(tx.to) ||
    !('value' in tx) ||
    typeof tx.value !== 'string' ||
    !/^(?:0x)?0+$/i.test(tx.value) ||
    ('chainId' in tx &&
      tx.chainId !== undefined &&
      !/^(?:42161|0xa4b1)$/i.test(String(tx.chainId))) ||
    ('authorizationList' in tx && tx.authorizationList !== undefined) ||
    ('txType' in tx &&
      tx.txType !== undefined &&
      ![0, 1, 2].includes(Number(tx.txType))) ||
    ('customData' in tx && tx.customData !== undefined) ||
    ('type' in tx &&
      tx.type !== undefined &&
      ![0, 1, 2].includes(Number(tx.type))) ||
    !('data' in tx) ||
    typeof tx.data !== 'string' ||
    ('input' in tx && tx.input !== undefined && tx.input !== tx.data)
  )
    invalid();
  return {
    from: tx.from.toLowerCase(),
    to: tx.to.toLowerCase(),
    data: tx.data.toLowerCase(),
  };
}

export function readUSDaiCall(tx: unknown, owner: string, target: string) {
  const { from, to, data } = readEnvelope(tx);
  if (!isSameEvmAddress(from, owner) || !isSameEvmAddress(to, target))
    invalid();
  return data;
}

export function captureUSDaiCall(tx: unknown) {
  const call = readEnvelope(tx);
  if (
    (call.to !== vault && call.to !== usdAi) ||
    !/^0x[\da-f]{136,264}$/i.test(call.data)
  )
    invalid();
  return call;
}

export function verifyUSDaiApproval(
  tx: unknown,
  owner: string,
  amount: string,
  forMint: boolean,
) {
  const token = forMint ? ArbitrumPYUSD : ArbitrumUSDai;
  const decimals = forMint ? 6 : 18;
  const symbol = forMint ? 'PYUSD' : 'USDai';
  units(amount, decimals);
  const expected = buildErc20ApproveEncodedTx({
    owner,
    spender: forMint ? usdAi : vault,
    amount,
    tokenInfo: {
      address: token,
      decimals,
      symbol,
      name: symbol,
      isNative: false,
    },
  });
  if (readUSDaiCall(tx, owner, token) !== expected.data) invalid();
}

export function verifyUSDaiCall(
  tx: unknown,
  identity: { networkId: string; accountAddress: string },
  mint: boolean,
  amount: string,
  reviewedData?: string,
) {
  const { from, to, data } = captureUSDaiCall(tx);
  if (
    identity.networkId !== getNetworkIdsMap().arbitrum ||
    from !== identity.accountAddress.toLowerCase() ||
    to !== (mint ? usdAi : vault) ||
    data.length !== (mint ? 138 : 266) ||
    (reviewedData !== undefined && data !== reviewedData)
  )
    invalid();
  const raw = units(amount, mint ? 6 : 18);
  const args = [raw, from];
  if (!mint) {
    const [, , minShares, referral]: readonly unknown[] =
      staking.decodeFunctionData('deposit', data);
    if (
      !new BigNumber(String(minShares)).gt(0) ||
      typeof referral !== 'number' ||
      referral <= 0
    )
      invalid();
    args.push(String(minShares), String(referral));
  }
  if (data !== (mint ? mintCall : staking).encodeFunctionData('deposit', args))
    invalid();
  return data;
}

type IUSDaiRequest =
  | { action: 'stake'; params: IStakeBaseParams }
  | { action: 'withdraw'; params: IWithdrawBaseParams }
  | { action: 'claim'; params: IStakeClaimBaseParams };

type IVaultReader = (to: string, data: string) => Promise<unknown>;

async function readVaultAmount(
  readVault: IVaultReader,
  method: string,
  arg: string,
) {
  const result = await readVault(
    vault,
    staking.encodeFunctionData(method, [arg]),
  );
  if (typeof result !== 'string' || !/^0x[\da-f]{64}$/i.test(result)) invalid();
  const raw = new BigNumber(result);
  if (!raw.gt(0)) invalid();
  return raw;
}

export async function getUSDaiAssetsForShares(
  shares: string,
  readVault: IVaultReader,
) {
  const assets = await readVaultAmount(
    readVault,
    'convertToAssets',
    units(shares),
  );
  return assets.shiftedBy(-18).toFixed();
}

export async function verifyUSDaiTransaction(
  request: IUSDaiRequest,
  accountAddress: string,
  tx: unknown,
  readVault: IVaultReader,
) {
  const { networkId } = request.params;
  const requestedVault =
    request.action === 'claim'
      ? request.params.vault
      : request.params.protocolVault;
  const owner = accountAddress.toLowerCase();
  const call = captureUSDaiCall(tx);
  if (
    networkId !== getNetworkIdsMap().arbitrum ||
    requestedVault?.toLowerCase() !== vault ||
    call.from !== owner
  )
    invalid();

  if (request.action === 'stake') {
    const { inputTokenAddress, stakeType, amount, slippage } = request.params;
    const mint = stakeType === 'mint';
    if (
      (!mint && stakeType && stakeType !== 'normal') ||
      (inputTokenAddress &&
        inputTokenAddress.toLowerCase() !==
          (mint ? ArbitrumPYUSD.toLowerCase() : usdAi))
    )
      invalid();
    const data = verifyUSDaiCall(
      tx,
      { networkId, accountAddress },
      mint,
      amount,
    );
    if (mint) return;
    // Earn uses a 50 bps default, or the requested percentage rounded to bps.
    const bps =
      slippage === undefined
        ? 50
        : Math.round(new BigNumber(slippage).times(100).toNumber());
    if (!Number.isFinite(bps) || bps < 0 || bps >= 10_000) invalid();
    const expected = await readVaultAmount(
      readVault,
      'convertToShares',
      units(amount),
    );
    const floor = expected.times(10_000 - bps).dividedToIntegerBy(10_000);
    const [, , minimum]: readonly unknown[] = staking.decodeFunctionData(
      'deposit',
      data,
    );
    if (floor.gt(String(minimum))) invalid();
    return;
  }

  if (call.to !== vault) invalid();
  if (request.action === 'withdraw') {
    const { withdrawType, amount } = request.params;
    if (
      (withdrawType && withdrawType !== 'queued') ||
      call.data !==
        staking.encodeFunctionData('requestRedeem', [
          units(amount),
          owner,
          owner,
        ])
    )
      invalid();
    return;
  }

  // Claiming rewards uses a separate proxy. No independently pinned Arbitrum
  // deployment is available for this action.
  const { claimType, amount, claimTokenAddress } = request.params;
  if (
    (claimType && claimType !== 'normal') ||
    (claimTokenAddress && claimTokenAddress.toLowerCase() !== usdAi)
  )
    invalid();
  // A principal claim displays assets, but redeem consumes settled shares.
  const [shares, assets] = await Promise.all([
    readVaultAmount(readVault, 'maxRedeem', owner),
    readVaultAmount(readVault, 'maxWithdraw', owner),
  ]);
  if (
    (amount !== undefined && !assets.eq(units(amount))) ||
    call.data !==
      staking.encodeFunctionData('redeem', [shares.toFixed(), owner, owner])
  )
    invalid();
}
