import BigNumber from 'bignumber.js';

import type { IBorrowApproveTarget } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  BinanceSmartChainUSDT,
  EthereumWETH,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EVM_ADDRESS,
  EVM_WORD,
} from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import type { IEarnRpcRead } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import { EApproveType } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

export function getLastSignedTxid(
  data: ISendTxOnSuccessData[] | undefined,
): string | undefined {
  if (!Array.isArray(data)) {
    return undefined;
  }
  for (let i = data.length - 1; i >= 0; i -= 1) {
    const txid = data[i]?.signedTx?.txid || data[i]?.decodedTx?.txid;
    if (txid) {
      return txid;
    }
  }
  return undefined;
}

export function resolveStakeInitialAllowanceTarget({
  borrowSupplyApproveTarget,
  approveType,
  spenderAddress,
  token,
}: {
  borrowSupplyApproveTarget?: IBorrowApproveTarget;
  approveType?: EApproveType;
  spenderAddress?: string;
  token?: IToken;
}) {
  if (borrowSupplyApproveTarget?.token) {
    return {
      approveType: EApproveType.Legacy,
      spenderAddress: borrowSupplyApproveTarget.spenderAddress,
      token: borrowSupplyApproveTarget.token,
    };
  }

  return {
    approveType,
    spenderAddress,
    token,
  };
}

// Unitas USDu on BSC. A missing destination balance short-circuits the
// service before its minimum and paused() checks. Never apply this exception
// to another vault or another deposit token.
export async function canFundUnitasUsdtVault({
  readRpc,
  vault,
  token,
}: {
  readRpc: IEarnRpcRead;
  vault?: string;
  token?: IToken;
}) {
  if (
    vault?.toLowerCase() !== '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae' ||
    token?.address?.toLowerCase() !== BinanceSmartChainUSDT.toLowerCase() ||
    token.decimals !== 18
  )
    return false;
  const { Interface } = await import('@ethersproject/abi');
  const contract = new Interface(['function paused() view returns (bool)']);
  const result = await readRpc('eth_call', [
    { to: vault, data: contract.encodeFunctionData('paused') },
    'latest',
  ]);
  return result === `0x${'0'.repeat(64)}`;
}

// Spark's balance check runs before maxDeposit. Until the swap settles, the
// vault limit must be checked for the destination owner in atomic asset units.
export async function canFundSparkVault({
  readRpc,
  vault,
  owner,
  amount,
  decimals,
}: {
  readRpc: IEarnRpcRead;
  vault?: string;
  owner?: string;
  amount: string;
  decimals?: number;
}) {
  if (
    !owner ||
    !vault ||
    !EVM_ADDRESS.test(owner) ||
    !EVM_ADDRESS.test(vault) ||
    decimals === undefined ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 255
  )
    return false;
  const raw = new BigNumber(amount).shiftedBy(decimals);
  if (!raw.isInteger() || !raw.gt(0)) return false;
  const { Interface } = await import('@ethersproject/abi');
  const contract = new Interface([
    'function maxDeposit(address) view returns (uint256)',
  ]);
  const result = await readRpc('eth_call', [
    { to: vault, data: contract.encodeFunctionData('maxDeposit', [owner]) },
    'latest',
  ]);
  return (
    typeof result === 'string' &&
    EVM_WORD.test(result) &&
    raw.lte(new BigNumber(result))
  );
}

const ETHER_FI_LIQUID_REFER = '0x1d536713e681b3679f6201f0ad0f83d79eff3ede';
const ETHER_FI_DEFAULT_SLIPPAGE_BPS = 10;

type IEtherFiVaultSpec = {
  vault: string;
  teller: string;
  accountant: string;
  shareDecimals: number;
  accountantVersion: 'legacy' | 'performance';
  inputs: ReadonlyArray<{ address: string; symbol: string; decimals: number }>;
};

const ETHER_FI_VAULTS: readonly IEtherFiVaultSpec[] = [
  {
    vault: '0xf0bb20865277abd641a307ece5ee04e79073416c',
    teller: '0x9aa79c84b79816ab920bbce20f8f74557b514734',
    accountant: '0x0d05d94a5f1e76c18fbeb7a13d17c8a314088198',
    shareDecimals: 18,
    accountantVersion: 'legacy',
    inputs: [
      { address: '', symbol: 'ETH', decimals: 18 },
      { address: EthereumWETH.toLowerCase(), symbol: 'WETH', decimals: 18 },
      {
        address: '0x35fa164735182de50811e8e2e824cfb9b6118ac2',
        symbol: 'eETH',
        decimals: 18,
      },
      {
        address: '0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee',
        symbol: 'weETH',
        decimals: 18,
      },
      {
        address: '0xae7ab96520de3a18e5e111b5eaab095312d7fe84',
        symbol: 'stETH',
        decimals: 18,
      },
    ],
  },
  {
    vault: '0x08c6f91e2b681faf5e17227f2a44c307b3c1364c',
    teller: '0x4de413a26fc24c3fc27cc983be70aa9c5c299387',
    accountant: '0xc315d6e14ddcdc7407784e2caf815d131bc1d3e7',
    shareDecimals: 6,
    accountantVersion: 'legacy',
    inputs: [
      {
        address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        symbol: 'USDC',
        decimals: 6,
      },
      {
        address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
        symbol: 'USDT',
        decimals: 6,
      },
    ],
  },
  {
    vault: '0x5f46d540b6ed704c3c8789105f30e075aa900726',
    teller: '0x8ea0b382d054dbebeb1d0ae47ee4ac433c730353',
    accountant: '0xea23ac6d7d11f6b181d6b98174d334478adae6b0',
    shareDecimals: 8,
    accountantVersion: 'performance',
    inputs: [
      {
        address: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
        symbol: 'WBTC',
        decimals: 8,
      },
      {
        address: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
        symbol: 'cbBTC',
        decimals: 8,
      },
      {
        address: '0x657e8c867d8b37dcc18fa4caead9c45eb088c642',
        symbol: 'eBTC',
        decimals: 8,
      },
    ],
  },
];

// EtherFi server checkAmount short-circuits with 70006 when destination
// balance is missing, before running BoringVault pause/lock/asset/minimumMint
// checks. Mirror those exact contract checks before funding moves.
export async function canFundEtherFiVault({
  readRpc,
  networkId,
  vault,
  token,
  amount,
  minimumAmount,
}: {
  readRpc: IEarnRpcRead;
  networkId: string;
  vault?: string;
  token?: IToken;
  amount: string;
  minimumAmount?: string;
}): Promise<
  | { status: 'ok' }
  | { status: 'belowMinimum'; minimumDeposit: string; symbol: string }
  | { status: 'unavailable' }
> {
  const effectiveMinAmount = minimumAmount ?? amount;
  if (
    networkId !== getNetworkIdsMap().eth ||
    !vault ||
    !EVM_ADDRESS.test(vault) ||
    !token ||
    !Number.isInteger(token.decimals) ||
    token.decimals < 0 ||
    !/^(0|[1-9]\d*)(\.\d+)?$/.test(amount ?? '') ||
    !/^(0|[1-9]\d*)(\.\d+)?$/.test(effectiveMinAmount ?? '')
  ) {
    return { status: 'unavailable' };
  }
  const config = ETHER_FI_VAULTS.find(
    (item) => item.vault === vault.toLowerCase(),
  );
  if (!config) {
    return { status: 'unavailable' };
  }
  const normalizedAddress = token.isNative
    ? ''
    : (token.address ?? '').toLowerCase();
  const inputSpec = config.inputs.find(
    (item) =>
      item.address === normalizedAddress && item.decimals === token.decimals,
  );
  if (!inputSpec) {
    return { status: 'unavailable' };
  }
  const raw = new BigNumber(amount).shiftedBy(inputSpec.decimals);
  const minRaw = new BigNumber(effectiveMinAmount).shiftedBy(
    inputSpec.decimals,
  );
  if (
    !raw.isFinite() ||
    !raw.isInteger() ||
    raw.lte(0) ||
    !minRaw.isFinite() ||
    !minRaw.isInteger() ||
    minRaw.lte(0) ||
    minRaw.gt(raw)
  ) {
    return { status: 'unavailable' };
  }
  const amountRaw = BigInt(raw.toFixed());
  const minimumAmountRaw = BigInt(minRaw.toFixed());
  const maxUint256 = 2n ** 256n;
  if (
    amountRaw <= 0n ||
    amountRaw >= maxUint256 ||
    minimumAmountRaw <= 0n ||
    minimumAmountRaw > amountRaw
  ) {
    return { status: 'unavailable' };
  }
  const depositAddress = inputSpec.address || EthereumWETH.toLowerCase();
  try {
    const { Interface } = await import('@ethersproject/abi');
    const tellerIface = new Interface([
      'function isPaused() view returns (bool)',
      'function shareLockPeriod() view returns (uint256)',
      'function assetData(address asset) view returns (bool allowDeposits, bool allowWithdraws, uint16 sharePremium)',
    ]);
    const referIface = new Interface([
      'function paused() view returns (bool)',
      'function tellerWhiteList(address teller) view returns (bool)',
    ]);
    const accountantIface = new Interface([
      'function getRateInQuoteSafe(address quote) view returns (uint256)',
      config.accountantVersion === 'legacy'
        ? 'function accountantState() view returns (address payoutAddress, uint128 feesOwedInBase, uint128 totalSharesLastUpdate, uint96 exchangeRate, uint16 allowedExchangeRateChangeUpper, uint16 allowedExchangeRateChangeLower, uint64 lastUpdateTimestamp, bool isPaused, uint32 minimumUpdateDelayInSeconds, uint16 managementFee)'
        : 'function accountantState() view returns (address payoutAddress, uint96 highwaterMark, uint128 feesOwedInBase, uint128 totalSharesLastUpdate, uint96 exchangeRate, uint16 allowedExchangeRateChangeUpper, uint16 allowedExchangeRateChangeLower, uint64 lastUpdateTimestamp, bool isPaused, uint24 minimumUpdateDelayInSeconds, uint16 platformFee, uint16 performanceFee)',
    ]);
    const erc20Iface = new Interface([
      'function decimals() view returns (uint8)',
    ]);
    const call = async (
      to: string,
      iface: InstanceType<typeof Interface>,
      fn: string,
      args: unknown[] = [],
    ): Promise<unknown[]> => {
      const hex = await readRpc('eth_call', [
        { to, data: iface.encodeFunctionData(fn, args) },
        'latest',
      ]);
      if (typeof hex !== 'string' || !hex.startsWith('0x') || hex.length < 66) {
        throw new OneKeyLocalError('Empty eth_call');
      }
      return Array.from<unknown>(iface.decodeFunctionResult(fn, hex));
    };
    const [
      [tellerPaused],
      [shareLockPeriod],
      [referPaused],
      [referWhitelisted],
      accountantState,
      assetData,
      [quoteRateBn],
      [onChainDecimals],
    ] = await Promise.all([
      call(config.teller, tellerIface, 'isPaused'),
      call(config.teller, tellerIface, 'shareLockPeriod'),
      call(ETHER_FI_LIQUID_REFER, referIface, 'paused'),
      call(ETHER_FI_LIQUID_REFER, referIface, 'tellerWhiteList', [
        config.teller,
      ]),
      call(config.accountant, accountantIface, 'accountantState'),
      call(config.teller, tellerIface, 'assetData', [depositAddress]),
      call(config.accountant, accountantIface, 'getRateInQuoteSafe', [
        depositAddress,
      ]),
      call(depositAddress, erc20Iface, 'decimals'),
    ]);
    const accountantPaused = Boolean(
      accountantState[config.accountantVersion === 'legacy' ? 7 : 8],
    );
    const lockRaw = BigInt(String(shareLockPeriod));
    const allowDeposits = Boolean(assetData[0]);
    const premiumBps = Number(assetData[2]);
    const rateRaw = BigInt(String(quoteRateBn));
    if (
      accountantPaused ||
      Boolean(tellerPaused) ||
      Boolean(referPaused) ||
      !referWhitelisted ||
      lockRaw !== 0n ||
      !allowDeposits ||
      !Number.isSafeInteger(premiumBps) ||
      premiumBps < 0 ||
      premiumBps >= 10_000 ||
      rateRaw <= 0n ||
      Number(onChainDecimals) !== inputSpec.decimals
    ) {
      return { status: 'unavailable' };
    }
    const shareScale = 10n ** BigInt(config.shareDecimals);
    const premiumFactor = BigInt(10_000 - premiumBps);
    const slippageFactor = BigInt(10_000 - ETHER_FI_DEFAULT_SLIPPAGE_BPS);
    const beforePremium = (minimumAmountRaw * shareScale) / rateRaw;
    const sharesRaw = (beforePremium * premiumFactor) / 10_000n;
    const minimumMintRaw = (sharesRaw * slippageFactor) / 10_000n;
    if (minimumMintRaw <= 0n) {
      const minimumShares = (10_000n + slippageFactor - 1n) / slippageFactor;
      const minBeforePremium =
        (minimumShares * 10_000n + premiumFactor - 1n) / premiumFactor;
      const minAmountRaw =
        (minBeforePremium * rateRaw + shareScale - 1n) / shareScale;
      if (minAmountRaw <= 0n || minAmountRaw >= maxUint256) {
        return { status: 'unavailable' };
      }
      return {
        status: 'belowMinimum',
        minimumDeposit: new BigNumber(minAmountRaw.toString())
          .shiftedBy(-inputSpec.decimals)
          .toFixed(),
        symbol: inputSpec.symbol,
      };
    }
    return { status: 'ok' };
  } catch {
    return { status: 'unavailable' };
  }
}
