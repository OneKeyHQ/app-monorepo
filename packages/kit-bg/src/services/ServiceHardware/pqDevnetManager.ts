/* oxlint-disable @cspell/spellchecker */
import axios from 'axios';

import {
  buildHardwareEvmTransaction,
  buildSignedTxFromSignatureEvm,
} from '@onekeyhq/core/src/chains/evm/sdkEvm';
import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  type IPQDemoProtocolMode,
  PQ_DEMO_ACCOUNT_NONCE,
  PQ_DEMO_ALGORITHM,
  PQ_DEMO_AMOUNT,
  PQ_DEMO_CHAIN_ID,
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_DEFAULT_RPC_URL,
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_MAX_FEE_PER_GAS,
  PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
  PQ_DEMO_MIN_GAS_LIMIT,
  PQ_DEMO_PATH,
  PQ_DEMO_PUBLIC_KEY_BYTES,
  assertPQAddress,
  assertPQFixedHexBytes,
  buildPQUnsignedEip1559Tx,
  computePQAccountExecuteData,
  computePQInnerDigest,
  computePQTokenTransferData,
  finalizePQSignedEip1559Tx,
  predictCreateAddress,
  resolvePQHardwarePath,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import {
  PQ_DEMO_LEANSPHINCS_INITCODE,
  PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH,
  PQ_DEMO_LEAN_ACCOUNT_ABI,
  PQ_DEMO_LEAN_ACCOUNT_BYTECODE,
  PQ_DEMO_MOCK_USDC_ABI,
  PQ_DEMO_MOCK_USDC_BYTECODE,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemoArtifacts';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { ISignedTxPro } from '@onekeyhq/core/src/types';
import {
  PQ_SEPOLIA_CHAIN_ID,
  getDefaultPQRpcUrl,
  getPqDemoPresetDeployment,
} from '@onekeyhq/shared/src/config/pqDemo';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { convertDeviceResponse } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';

import { type IPQDemoSettingsAtom } from '../../states/jotai/atoms/hardware';

import type { CommonParams, CoreApi } from '@onekeyfe/hd-core';

const MIN_OWNER_ETH_BALANCE = ethers.utils.parseEther('0.01');
const TOP_UP_OWNER_ETH_AMOUNT = ethers.utils.parseEther('0.5');
const DEFAULT_MINT_MUSDC_AMOUNT = 10_000_000; // 10 mUSDC (6 decimals)

const cachedVerifiersByChainRpc = new Map<string, string>();

type IPQLeanAccountContract = ethers.Contract & {
  owner: () => Promise<string>;
  verifier: () => Promise<string>;
  relayer?: () => Promise<string>;
  publicKey: () => Promise<string>;
  nonce: () => Promise<ethers.BigNumber>;
  setSessionPublicKey: (
    publicKey: string,
    overrides?: ethers.Overrides,
  ) => Promise<ethers.ContractTransaction>;
};

type IPQMockUsdcContract = ethers.Contract & {
  balanceOf: (account: string) => Promise<ethers.BigNumber>;
  decimals?: () => Promise<number>;
  symbol?: () => Promise<string>;
  name?: () => Promise<string>;
  mint: (
    to: string,
    amount: ethers.BigNumberish,
    overrides?: ethers.Overrides,
  ) => Promise<ethers.ContractTransaction>;
};

export type IPQDevnetPreparedPlan = {
  chainId: number;
  rpcUrl: string;
  path: string;
  protocolMode: IPQDemoProtocolMode;
  transferKind: 'erc20' | 'native';
  owner: string;
  verifier: string;
  token: string;
  account: string;
  deployerAddress: string;
  expectedBaseNonce: number;
  accountNonce: number;
  shouldDeployToken: boolean;
  shouldDeployAccount: boolean;
  shouldSetSessionKey: boolean;
  isPersistentAccount: boolean;
  externalDeployerUrl?: string;
};

export type IPQDevnetPreparedEnvStatus = {
  rpcUrl: string;
  chainId: number;
  hardwarePath: string;
  deployerAddress: string;
  deployerEthBalanceWei?: string;
  verifier: string;
  token: string;
  account?: string;
  accountNonce?: number;
  ownerAddress?: string;
  ownerEthBalanceWei?: string;
  accountEthBalanceWei?: string;
  accountTokenBalance?: string;
  ownerTokenBalance?: string;
};

export type IPQChainStatusSummary = {
  chainId: number;
  rpcUrl: string;
  hardwarePath: string;
  ownerAddress?: string;
  ownerEthBalanceWei?: string;
  deployerAddress?: string;
  deployerEthBalanceWei?: string;
  externalDeployerUrl?: string;
  verifierAddress?: string;
  verifierValid?: boolean;
  tokenAddress?: string;
  accountAddress?: string;
  accountDeployed?: boolean;
  accountOwner?: string;
  accountVerifier?: string;
  accountRelayer?: string;
  accountNonce?: number;
  accountEthBalanceWei?: string;
  accountTokenBalance?: string;
  ownerTokenBalance?: string;
  rpcError?: string;
};

export type IPQFeeResolution = {
  gasLimit: ethers.BigNumber;
  maxGasFee: ethers.BigNumber;
  maxPriorityFee: ethers.BigNumber;
};

function normalizePositiveChainId(chainId?: number | string | null): number {
  if (chainId === null || chainId === undefined || chainId === '') {
    return PQ_DEMO_CHAIN_ID;
  }
  const numeric = Number(chainId);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new OneKeyLocalError(`Invalid EVM chainId: ${String(chainId)}`);
  }
  return numeric;
}

function isLocalhostRpcUrl(url?: string): boolean {
  if (!url) return false;
  return /(?:127\.0\.0\.1|localhost)/i.test(url);
}

function parseOptionalBigNumber(
  value?: string | number | null,
): ethers.BigNumber | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const bn = ethers.BigNumber.from(value);
  return bn.gt(0) ? bn : undefined;
}

const MAX_SAFE_INTEGER_BN = ethers.BigNumber.from(
  String(Number.MAX_SAFE_INTEGER),
);

function toSDKUintParam(value: ethers.BigNumberish): number | string {
  const bn = ethers.BigNumber.from(value);
  if (bn.lte(MAX_SAFE_INTEGER_BN)) {
    return bn.toNumber();
  }
  return bn.toString();
}

export function createPQJsonRpcProvider(rpcUrl: string) {
  return new ethers.providers.JsonRpcProvider({ url: rpcUrl });
}

export function resolveEffectiveRpcUrl({
  chainId,
  rpcUrlOverride,
  customRpcUrl,
  settings,
}: {
  chainId?: number | string | null;
  rpcUrlOverride?: string;
  customRpcUrl?: string;
  settings?: Partial<IPQDemoSettingsAtom>;
}): string {
  const numericChainId = normalizePositiveChainId(chainId);
  const chainDeployment =
    settings?.deploymentsByChainId?.[String(numericChainId)];
  const legacyRpc = (settings?.rpcUrl ?? '').trim();
  const candidates = [
    (rpcUrlOverride ?? '').trim(),
    (chainDeployment?.rpcUrl ?? '').trim(),
    (customRpcUrl ?? '').trim(),
    numericChainId === PQ_DEMO_CHAIN_ID || !isLocalhostRpcUrl(legacyRpc)
      ? legacyRpc
      : '',
    getDefaultPQRpcUrl(numericChainId),
    numericChainId === PQ_DEMO_CHAIN_ID ? PQ_DEMO_DEFAULT_RPC_URL : '',
  ];
  return candidates.find(Boolean) ?? '';
}

export function resolvePQDemoConfig(
  settings?: Partial<IPQDemoSettingsAtom>,
  options?: {
    chainId?: number | string | null;
    rpcUrl?: string;
    customRpcUrl?: string;
    verifierAddress?: string;
    tokenAddress?: string;
    accountAddress?: string;
  },
) {
  const chainId = normalizePositiveChainId(options?.chainId);
  const chainDep = settings?.deploymentsByChainId?.[String(chainId)];
  const presetDep = getPqDemoPresetDeployment(chainId);
  const useLegacyTopLevel = chainId === PQ_DEMO_CHAIN_ID;

  const rpcUrl = resolveEffectiveRpcUrl({
    chainId,
    rpcUrlOverride: options?.rpcUrl,
    customRpcUrl: options?.customRpcUrl,
    settings,
  });

  const rawKey = (settings?.deployerPrivateKey ?? '').trim();
  const deployerPrivateKey =
    rawKey ||
    (chainId === PQ_DEMO_CHAIN_ID ? PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY : '');

  const verifierOverride =
    options?.verifierAddress !== undefined
      ? options.verifierAddress.trim()
      : (chainDep?.verifierAddress ?? '').trim() ||
        (useLegacyTopLevel ? (settings?.verifierAddress ?? '').trim() : '') ||
        (presetDep?.verifierAddress ?? '').trim();

  const tokenOverride =
    options?.tokenAddress !== undefined
      ? options.tokenAddress.trim()
      : (chainDep?.tokenAddress ?? '').trim() ||
        (useLegacyTopLevel ? (settings?.tokenAddress ?? '').trim() : '') ||
        (presetDep?.tokenAddress ?? '').trim();

  const accountOverride =
    options?.accountAddress !== undefined
      ? options.accountAddress.trim()
      : (chainDep?.accountAddress ?? '').trim() ||
        (useLegacyTopLevel ? (settings?.accountAddress ?? '').trim() : '') ||
        (presetDep?.accountAddress ?? '').trim();

  const explicitExternalDeployerUrl = (
    (chainDep?.externalDeployerUrl ?? '').trim() ||
    (settings?.externalDeployerUrl ?? '').trim()
  ).replace(/\/+$/, '');
  const externalDeployerUrl =
    explicitExternalDeployerUrl ||
    (rawKey
      ? ''
      : (presetDep?.externalDeployerUrl ?? '').trim().replace(/\/+$/, ''));

  return {
    chainId,
    protocolMode: (settings?.protocolMode ??
      'pq_digest') as IPQDemoProtocolMode,
    rpcUrl,
    deployerPrivateKey,
    verifierOverride,
    tokenOverride,
    accountOverride,
    externalDeployerUrl,
  };
}

export function generateRandomPQRelayerWallet(): {
  address: string;
  privateKey: string;
} {
  const wallet = ethers.Wallet.createRandom();
  return {
    address: wallet.address,
    privateKey: wallet.privateKey,
  };
}

export function assertPQDistinctNonZeroAddresses(
  owner: string,
  account: string,
  token: string,
  options?: { allowZeroToken?: boolean },
): { owner: string; account: string; token: string } {
  const normOwner = assertPQAddress(owner, 'owner');
  const normAccount = assertPQAddress(account, 'account');
  const normToken = assertPQAddress(token, 'token', {
    nonZero: !options?.allowZeroToken,
  });
  if (
    normOwner === normAccount ||
    normOwner === normToken ||
    normAccount === normToken
  ) {
    throw new OneKeyLocalError(
      'PQ demo requires distinct non-zero owner, account, and token addresses',
    );
  }
  return { owner: normOwner, account: normAccount, token: normToken };
}

export async function assertPQEvmProvider(
  rpcUrl: string,
  expectedChainId: number = PQ_DEMO_CHAIN_ID,
) {
  if (!rpcUrl) {
    throw new OneKeyLocalError(
      `No RPC URL configured for chainId ${expectedChainId}. Add a Custom RPC or set an RPC URL in PQ Demo settings.`,
    );
  }
  const provider = createPQJsonRpcProvider(rpcUrl);
  let network: ethers.providers.Network;
  try {
    network = await provider.getNetwork();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new OneKeyLocalError(
      `Failed to connect to EVM RPC (${rpcUrl}) for chainId ${expectedChainId}: ${msg}`,
    );
  }
  if (network.chainId !== expectedChainId) {
    throw new OneKeyLocalError(
      `RPC ${rpcUrl} returned chainId ${network.chainId}, expected ${expectedChainId}`,
    );
  }
  return provider;
}

export async function assertDevnet31337Provider(rpcUrl: string) {
  return assertPQEvmProvider(rpcUrl, PQ_DEMO_CHAIN_ID);
}

async function verifyLeanSphincsAt(
  provider: ethers.providers.JsonRpcProvider,
  address: string,
): Promise<boolean> {
  const code = await provider.getCode(address);
  if (!code || code === '0x') {
    return false;
  }
  return (
    ethers.utils.keccak256(code).toLowerCase() ===
    PQ_DEMO_LEANSPHINCS_RUNTIME_CODEHASH
  );
}

const PQ_EIP7825_TX_GAS_CAP = ethers.BigNumber.from(16_777_216);
const PQ_SAFE_DEPLOY_MAX_GAS = ethers.BigNumber.from(16_600_000);
const DEFAULT_VERIFIER_DEPLOY_GAS_LIMIT = 16_600_000;
const DEFAULT_MOCK_USDC_DEPLOY_GAS_LIMIT = 3_500_000;
const DEFAULT_LEAN_ACCOUNT_DEPLOY_GAS_LIMIT = 8_000_000;
const DEFAULT_MINT_GAS_LIMIT = 350_000;
const DEFAULT_SET_KEY_GAS_LIMIT = 200_000;
const MIN_LIVE_PRIORITY_FEE_WEI = ethers.BigNumber.from('50000000'); // 0.05 gwei

function computeBufferedGasLimit(
  estimated: ethers.BigNumber,
): ethers.BigNumber {
  const buffered = estimated.lt(1_000_000)
    ? (() => {
        const pct = estimated.mul(125).div(100);
        const plusMargin = estimated.add(30_000);
        return pct.gt(plusMargin) ? pct : plusMargin;
      })()
    : estimated.mul(120).div(100);
  if (
    estimated.lte(PQ_SAFE_DEPLOY_MAX_GAS) &&
    buffered.gt(PQ_SAFE_DEPLOY_MAX_GAS)
  ) {
    return PQ_SAFE_DEPLOY_MAX_GAS;
  }
  if (
    estimated.lte(PQ_EIP7825_TX_GAS_CAP) &&
    buffered.gt(PQ_EIP7825_TX_GAS_CAP)
  ) {
    return PQ_EIP7825_TX_GAS_CAP;
  }
  return buffered;
}

async function fetchPreferredFeeData(
  provider: ethers.providers.JsonRpcProvider,
): Promise<{
  maxFeePerGas: ethers.BigNumber | null;
  maxPriorityFeePerGas: ethers.BigNumber | null;
  lastBaseFeePerGas: ethers.BigNumber | null;
  gasPrice: ethers.BigNumber | null;
}> {
  const feeData = await provider.getFeeData();
  let rpcPriority: ethers.BigNumber | undefined;
  if (typeof provider.send === 'function') {
    try {
      const hex = await provider.send('eth_maxPriorityFeePerGas', []);
      if (hex !== undefined && hex !== null) {
        const parsed = ethers.BigNumber.from(hex);
        if (parsed.gte(0)) {
          rpcPriority = parsed;
        }
      }
    } catch {
      // Ignore RPCs that do not implement eth_maxPriorityFeePerGas.
    }
  }
  if (!rpcPriority) {
    return feeData;
  }

  // Avoid ethers v5's hardcoded 1.5 gwei priority fallback inflating high-gas deployments on low-fee testnets.
  const effectivePriority = rpcPriority.gt(MIN_LIVE_PRIORITY_FEE_WEI)
    ? rpcPriority
    : MIN_LIVE_PRIORITY_FEE_WEI;
  const baseFee = feeData.lastBaseFeePerGas;
  const effectiveMaxFee =
    baseFee && baseFee.gt(0)
      ? baseFee.mul(2).add(effectivePriority)
      : effectivePriority.mul(2);

  return {
    ...feeData,
    maxPriorityFeePerGas: effectivePriority,
    maxFeePerGas: effectiveMaxFee,
  };
}

async function buildRelayerTxOverrides({
  provider,
  chainId,
  deployerAddress,
  txRequest,
  fallbackGasLimit,
  nonce,
}: {
  provider: ethers.providers.JsonRpcProvider;
  chainId: number;
  deployerAddress: string;
  txRequest?: ethers.providers.TransactionRequest;
  fallbackGasLimit: number;
  nonce?: number;
}): Promise<ethers.providers.TransactionRequest> {
  let gasLimit = ethers.BigNumber.from(fallbackGasLimit);
  if (txRequest && typeof provider.estimateGas === 'function') {
    const estimated = await provider.estimateGas({
      from: deployerAddress,
      ...txRequest,
    });
    if (ethers.BigNumber.isBigNumber(estimated) && estimated.gt(0)) {
      gasLimit = computeBufferedGasLimit(estimated);
    }
  }

  const overrides: ethers.providers.TransactionRequest = {
    gasLimit,
    ...(nonce !== undefined ? { nonce } : {}),
  };
  if (
    chainId !== PQ_DEMO_CHAIN_ID &&
    typeof provider.getFeeData === 'function'
  ) {
    try {
      const fees = await fetchPreferredFeeData(provider);
      if (fees.maxPriorityFeePerGas && fees.maxPriorityFeePerGas.gt(0)) {
        overrides.maxPriorityFeePerGas = fees.maxPriorityFeePerGas;
      }
      if (fees.maxFeePerGas && fees.maxFeePerGas.gt(0)) {
        overrides.maxFeePerGas = fees.maxFeePerGas;
      }
    } catch {
      // Fallback to provider defaults when fee oracle query is unavailable.
    }
  }
  return overrides;
}

async function deployContractWithEstimatedGas({
  factory,
  deployArgs,
  provider,
  chainId,
  deployerAddress,
  fallbackGasLimit,
  nonce,
}: {
  factory: ethers.ContractFactory;
  deployArgs: unknown[];
  provider: ethers.providers.JsonRpcProvider;
  chainId: number;
  deployerAddress: string;
  fallbackGasLimit: number;
  nonce?: number;
}) {
  const txRequest =
    typeof factory.getDeployTransaction === 'function'
      ? factory.getDeployTransaction(...deployArgs)
      : undefined;
  const overrides = await buildRelayerTxOverrides({
    provider,
    chainId,
    deployerAddress,
    txRequest,
    fallbackGasLimit,
    nonce,
  });
  return factory.deploy(...deployArgs, overrides);
}

async function sendContractMethodWithEstimatedGas({
  contract,
  methodName,
  args,
  provider,
  chainId,
  deployerAddress,
  fallbackGasLimit,
  nonce,
}: {
  contract: ethers.Contract;
  methodName: string;
  args: unknown[];
  provider: ethers.providers.JsonRpcProvider;
  chainId: number;
  deployerAddress: string;
  fallbackGasLimit: number;
  nonce?: number;
}): Promise<ethers.ContractTransaction> {
  const populateFn = contract.populateTransaction?.[methodName];
  const txRequest =
    typeof populateFn === 'function' ? await populateFn(...args) : undefined;
  const overrides = await buildRelayerTxOverrides({
    provider,
    chainId,
    deployerAddress,
    txRequest,
    fallbackGasLimit,
    nonce,
  });
  const methodFn = (
    contract as unknown as Record<
      string,
      (...callArgs: unknown[]) => Promise<ethers.ContractTransaction>
    >
  )[methodName];
  return methodFn(...args, overrides);
}

async function ensureLeanSphincsVerifier({
  provider,
  deployer,
  chainId,
  rpcUrl,
  verifierOverride,
}: {
  provider: ethers.providers.JsonRpcProvider;
  deployer: ethers.Wallet;
  chainId: number;
  rpcUrl: string;
  verifierOverride?: string;
}): Promise<string> {
  if (verifierOverride) {
    const normalized = assertPQAddress(verifierOverride, 'verifierAddress');
    const valid = await verifyLeanSphincsAt(provider, normalized);
    if (!valid) {
      throw new OneKeyLocalError(
        `Configured LeanSphincs verifier ${normalized} has missing or unexpected runtime codehash`,
      );
    }
    return normalized;
  }

  const cacheKey = `${chainId}:${rpcUrl}`;
  const cached = cachedVerifiersByChainRpc.get(cacheKey);
  if (cached && (await verifyLeanSphincsAt(provider, cached))) {
    return cached;
  }

  const txOverrides = await buildRelayerTxOverrides({
    provider,
    chainId,
    deployerAddress: deployer.address,
    txRequest: { data: PQ_DEMO_LEANSPHINCS_INITCODE },
    fallbackGasLimit: DEFAULT_VERIFIER_DEPLOY_GAS_LIMIT,
  });
  const tx = await deployer.sendTransaction({
    data: PQ_DEMO_LEANSPHINCS_INITCODE,
    ...txOverrides,
  });
  const receipt = await tx.wait(1);
  if (!receipt.contractAddress || receipt.status !== 1) {
    throw new OneKeyLocalError('Failed to deploy LeanSphincs verifier');
  }
  const deployed = ethers.utils.getAddress(receipt.contractAddress);
  if (!(await verifyLeanSphincsAt(provider, deployed))) {
    throw new OneKeyLocalError(
      `Deployed LeanSphincs at ${deployed} did not match expected runtime codehash`,
    );
  }
  cachedVerifiersByChainRpc.set(cacheKey, deployed);
  return deployed;
}

async function ensureOwnerGasBalance({
  provider,
  deployer,
  owner,
  chainId,
  requiredWei,
}: {
  provider: ethers.providers.JsonRpcProvider;
  deployer?: ethers.Wallet;
  owner: string;
  chainId: number;
  requiredWei?: ethers.BigNumber;
}): Promise<ethers.BigNumber> {
  const balance = await provider.getBalance(owner);
  const minimum = requiredWei ?? MIN_OWNER_ETH_BALANCE;
  if (balance.gte(minimum)) {
    return balance;
  }
  if (chainId !== PQ_DEMO_CHAIN_ID || !deployer) {
    return balance;
  }
  const deployerBalance = await deployer.getBalance();
  if (deployerBalance.lt(TOP_UP_OWNER_ETH_AMOUNT)) {
    throw new OneKeyLocalError(
      `Devnet deployer ${deployer.address} lacks ETH to fund ${owner}`,
    );
  }
  const tx = await deployer.sendTransaction({
    to: owner,
    value: TOP_UP_OWNER_ETH_AMOUNT,
  });
  await tx.wait(1);
  return provider.getBalance(owner);
}

async function isMockUsdcContract(
  provider: ethers.providers.JsonRpcProvider,
  tokenAddress: string,
): Promise<boolean> {
  try {
    const token = new ethers.Contract(
      tokenAddress,
      PQ_DEMO_MOCK_USDC_ABI,
      provider,
    ) as IPQMockUsdcContract;
    const [symbol, name] = await Promise.all([
      token.symbol?.() ?? Promise.resolve(''),
      token.name?.() ?? Promise.resolve(''),
    ]);
    return symbol === 'mUSDC' && name === 'Mock USD Coin';
  } catch {
    return false;
  }
}

export async function getPQChainStatusSummary({
  settings,
  chainId,
  rpcUrl,
  customRpcUrl,
  ownerAddress,
  accountPath,
  tokenAddress,
}: {
  settings?: Partial<IPQDemoSettingsAtom>;
  chainId?: number | string | null;
  rpcUrl?: string;
  customRpcUrl?: string;
  ownerAddress?: string;
  accountPath?: string;
  tokenAddress?: string;
}): Promise<IPQChainStatusSummary> {
  const config = resolvePQDemoConfig(settings, {
    chainId,
    rpcUrl,
    customRpcUrl,
    tokenAddress,
  });
  const hardwarePath = resolvePQHardwarePath(
    config.chainId,
    accountPath,
    config.protocolMode,
  );
  const normOwner = ownerAddress
    ? assertPQAddress(ownerAddress, 'ownerAddress')
    : undefined;

  let deployerAddress: string | undefined;
  if (config.deployerPrivateKey) {
    try {
      deployerAddress = new ethers.Wallet(config.deployerPrivateKey).address;
    } catch {
      deployerAddress = undefined;
    }
  }

  const summary: IPQChainStatusSummary = {
    chainId: config.chainId,
    rpcUrl: config.rpcUrl,
    hardwarePath,
    ownerAddress: normOwner,
    deployerAddress,
    externalDeployerUrl: config.externalDeployerUrl || undefined,
    verifierAddress: config.verifierOverride || undefined,
    tokenAddress: config.tokenOverride || undefined,
    accountAddress: config.accountOverride || undefined,
  };

  if (!summary.deployerAddress && config.externalDeployerUrl) {
    try {
      const resp = await axios.get<{
        relayerAddress?: string;
        deployerEthBalanceWei?: string;
      }>(`${config.externalDeployerUrl}/health`, { timeout: 2500 });
      if (resp.data?.relayerAddress) {
        summary.deployerAddress = assertPQAddress(
          resp.data.relayerAddress,
          'relayerAddress',
        );
      }
      if (resp.data?.deployerEthBalanceWei) {
        summary.deployerEthBalanceWei = resp.data.deployerEthBalanceWei;
      }
    } catch {
      // Ignore health probe failures; RPC summary below still runs.
    }
  }

  if (!config.rpcUrl) {
    summary.rpcError = `No RPC URL resolved for chainId ${config.chainId}`;
    return summary;
  }

  try {
    const provider = await assertPQEvmProvider(config.rpcUrl, config.chainId);

    const [ownerEth, deployerEth] = await Promise.all([
      normOwner ? provider.getBalance(normOwner) : Promise.resolve(undefined),
      deployerAddress
        ? provider.getBalance(deployerAddress)
        : Promise.resolve(undefined),
    ]);
    summary.ownerEthBalanceWei = ownerEth?.toString();
    summary.deployerEthBalanceWei = deployerEth?.toString();

    if (config.verifierOverride) {
      summary.verifierValid = await verifyLeanSphincsAt(
        provider,
        config.verifierOverride,
      );
    }

    if (config.accountOverride) {
      const [accountCode, accEth] = await Promise.all([
        provider.getCode(config.accountOverride),
        provider.getBalance(config.accountOverride),
      ]);
      summary.accountDeployed = Boolean(accountCode && accountCode !== '0x');
      summary.accountEthBalanceWei = accEth?.toString();
      if (summary.accountDeployed) {
        const leanAccount = new ethers.Contract(
          config.accountOverride,
          PQ_DEMO_LEAN_ACCOUNT_ABI,
          provider,
        ) as IPQLeanAccountContract;
        const [accOwner, accVerifier, accNonce, accRelayer] = await Promise.all(
          [
            leanAccount.owner(),
            leanAccount.verifier(),
            leanAccount.nonce(),
            leanAccount.relayer?.().catch(() => ''),
          ],
        );
        summary.accountOwner = accOwner;
        summary.accountVerifier = accVerifier;
        summary.accountRelayer = accRelayer || undefined;
        summary.accountNonce = accNonce.toNumber();
      }
    }

    if (config.tokenOverride) {
      const tokenCode = await provider.getCode(config.tokenOverride);
      if (tokenCode && tokenCode !== '0x') {
        const erc20 = new ethers.Contract(
          config.tokenOverride,
          PQ_DEMO_MOCK_USDC_ABI,
          provider,
        ) as IPQMockUsdcContract;
        const [accBal, ownBal] = await Promise.all([
          config.accountOverride
            ? erc20.balanceOf(config.accountOverride)
            : Promise.resolve(undefined),
          normOwner ? erc20.balanceOf(normOwner) : Promise.resolve(undefined),
        ]);
        summary.accountTokenBalance = accBal?.toString();
        summary.ownerTokenBalance = ownBal?.toString();
      }
    }
  } catch (error) {
    summary.rpcError = error instanceof Error ? error.message : String(error);
  }

  return summary;
}

export async function prepareSepoliaPQAccount({
  owner,
  accountAddress,
}: {
  owner: string;
  accountAddress?: string;
}) {
  const chainId = PQ_SEPOLIA_CHAIN_ID;
  const preset = getPqDemoPresetDeployment(chainId);
  if (
    !preset?.rpcUrl ||
    !preset.tokenAddress ||
    !preset.verifierAddress ||
    !preset.relayerAddress
  ) {
    throw new OneKeyLocalError('Missing Sepolia PQ deployment');
  }
  const provider = await assertPQEvmProvider(preset.rpcUrl, chainId);
  const account = assertPQAddress(
    accountAddress ||
      (
        await prepareDevnetEnvironment({
          ownerAddress: owner,
          chainId,
          deployAccount: true,
        })
      ).account ||
      '',
    'PQ account',
  );
  const contract = new ethers.Contract(
    account,
    PQ_DEMO_LEAN_ACCOUNT_ABI,
    provider,
  ) as IPQLeanAccountContract;
  // Check the account independently before presenting a funding transaction.
  const [actualOwner, verifier, relayer, balance, validVerifier] =
    await Promise.all([
      contract.owner(),
      contract.verifier(),
      contract.relayer?.(),
      provider.getBalance(account),
      verifyLeanSphincsAt(provider, preset.verifierAddress),
    ]);
  if (
    !validVerifier ||
    actualOwner.toLowerCase() !== owner.toLowerCase() ||
    verifier.toLowerCase() !== preset.verifierAddress.toLowerCase() ||
    relayer?.toLowerCase() !== preset.relayerAddress.toLowerCase()
  ) {
    throw new OneKeyLocalError('Sepolia PQ account verification failed');
  }
  return { account, balance };
}

export async function prepareDevnetEnvironment({
  settings,
  chainId,
  rpcUrl,
  customRpcUrl,
  ownerAddress,
  accountPath,
  tokenAddress,
  deployAccount,
  forceNewAccount = false,
}: {
  settings?: Partial<IPQDemoSettingsAtom>;
  chainId?: number | string | null;
  rpcUrl?: string;
  customRpcUrl?: string;
  ownerAddress?: string;
  accountPath?: string;
  tokenAddress?: string;
  deployAccount?: boolean;
  forceNewAccount?: boolean;
}): Promise<IPQDevnetPreparedEnvStatus> {
  const config = resolvePQDemoConfig(settings, {
    chainId,
    rpcUrl,
    customRpcUrl,
    tokenAddress,
  });
  const hardwarePath = resolvePQHardwarePath(
    config.chainId,
    accountPath,
    config.protocolMode,
  );
  if (!config.deployerPrivateKey && config.externalDeployerUrl) {
    const normalizedOwner = ownerAddress
      ? assertPQAddress(ownerAddress, 'ownerAddress')
      : undefined;
    if (!normalizedOwner) {
      throw new OneKeyLocalError(
        'Connect and select a Pro 2 EVM account before preparing hosted contracts',
      );
    }
    const resp = await axios.post<{
      verifier?: string;
      token?: string;
      account?: string;
      accountNonce?: number;
      relayerAddress?: string;
      deployerAddress?: string;
      deployerEthBalanceWei?: string;
      ownerEthBalanceWei?: string;
      accountEthBalanceWei?: string;
      accountTokenBalance?: string;
      ownerTokenBalance?: string;
    }>(`${config.externalDeployerUrl}/prepare`, {
      owner: normalizedOwner,
      chainId: config.chainId,
      rpcUrl: config.rpcUrl,
      path: hardwarePath,
      verifier: config.verifierOverride || undefined,
      token: config.tokenOverride || undefined,
      account: config.accountOverride || undefined,
      deployAccount: deployAccount ?? config.chainId !== PQ_DEMO_CHAIN_ID,
      forceNewAccount,
    });
    const verifier = assertPQAddress(
      resp.data?.verifier || config.verifierOverride,
      'verifier',
    );
    const token = assertPQAddress(
      resp.data?.token || config.tokenOverride,
      'token',
    );
    const account = resp.data?.account
      ? assertPQAddress(resp.data.account, 'account')
      : config.accountOverride || undefined;
    const deployerAddress =
      resp.data?.relayerAddress || resp.data?.deployerAddress || '';
    return {
      rpcUrl: config.rpcUrl,
      chainId: config.chainId,
      hardwarePath,
      deployerAddress: deployerAddress
        ? assertPQAddress(deployerAddress, 'relayerAddress')
        : '',
      deployerEthBalanceWei: resp.data?.deployerEthBalanceWei,
      verifier,
      token,
      account,
      accountNonce: resp.data?.accountNonce,
      ownerAddress: normalizedOwner,
      ownerEthBalanceWei: resp.data?.ownerEthBalanceWei,
      accountEthBalanceWei: resp.data?.accountEthBalanceWei,
      accountTokenBalance: resp.data?.accountTokenBalance,
      ownerTokenBalance: resp.data?.ownerTokenBalance,
    };
  }
  if (!config.deployerPrivateKey) {
    throw new OneKeyLocalError(
      'No Local Relayer private key configured. Generate or paste a test Relayer key in Settings -> Pro 2 PQ Dual-Sign Demo.',
    );
  }

  const provider = await assertPQEvmProvider(config.rpcUrl, config.chainId);
  const deployer = new ethers.Wallet(config.deployerPrivateKey, provider);
  const deployerBalance = await deployer.getBalance();
  if (deployerBalance.isZero()) {
    throw new OneKeyLocalError(
      `Local Relayer ${deployer.address} has 0 native gas balance on chainId ${config.chainId}. Fund it with test ETH first.`,
    );
  }

  const verifier = await ensureLeanSphincsVerifier({
    provider,
    deployer,
    chainId: config.chainId,
    rpcUrl: config.rpcUrl,
    verifierOverride: config.verifierOverride,
  });

  let token = config.tokenOverride
    ? assertPQAddress(config.tokenOverride, 'tokenAddress')
    : '';
  let deployedNewToken = false;
  if (token) {
    const tokenCode = await provider.getCode(token);
    if (!tokenCode || tokenCode === '0x') {
      throw new OneKeyLocalError(
        `Configured ERC-20 token ${token} has no contract code on chainId ${config.chainId}`,
      );
    }
  } else {
    const factory = new ethers.ContractFactory(
      PQ_DEMO_MOCK_USDC_ABI,
      PQ_DEMO_MOCK_USDC_BYTECODE,
      deployer,
    );
    const contract = await deployContractWithEstimatedGas({
      factory,
      deployArgs: [],
      provider,
      chainId: config.chainId,
      deployerAddress: deployer.address,
      fallbackGasLimit: DEFAULT_MOCK_USDC_DEPLOY_GAS_LIMIT,
    });
    await contract.deployed();
    token = ethers.utils.getAddress(contract.address);
    deployedNewToken = true;
  }

  const normalizedOwner = ownerAddress
    ? assertPQAddress(ownerAddress, 'ownerAddress')
    : undefined;
  let ownerBalanceWei: string | undefined;
  if (normalizedOwner) {
    const bal = await ensureOwnerGasBalance({
      provider,
      deployer,
      owner: normalizedOwner,
      chainId: config.chainId,
    });
    ownerBalanceWei = bal.toString();
  }

  const shouldDeployPersistentAccount =
    Boolean(normalizedOwner) &&
    (deployAccount ?? config.chainId !== PQ_DEMO_CHAIN_ID);

  let account = config.accountOverride
    ? assertPQAddress(config.accountOverride, 'accountAddress')
    : '';
  let accountNonce: number | undefined;

  if (shouldDeployPersistentAccount && normalizedOwner) {
    let reuseExisting = false;
    if (account && !forceNewAccount) {
      const code = await provider.getCode(account);
      if (code && code !== '0x') {
        const contract = new ethers.Contract(
          account,
          PQ_DEMO_LEAN_ACCOUNT_ABI,
          provider,
        ) as IPQLeanAccountContract;
        const [accOwner, accVerifier, accRelayer, accNonce] = await Promise.all(
          [
            contract.owner(),
            contract.verifier(),
            contract.relayer?.().catch(() => ''),
            contract.nonce(),
          ],
        );
        if (
          accOwner.toLowerCase() === normalizedOwner.toLowerCase() &&
          accVerifier.toLowerCase() === verifier.toLowerCase() &&
          Boolean(accRelayer) &&
          (accRelayer || '').toLowerCase() === deployer.address.toLowerCase()
        ) {
          reuseExisting = true;
          accountNonce = accNonce.toNumber();
        }
      }
    }

    if (!reuseExisting) {
      const accountFactory = new ethers.ContractFactory(
        PQ_DEMO_LEAN_ACCOUNT_ABI,
        PQ_DEMO_LEAN_ACCOUNT_BYTECODE,
        deployer,
      );
      const deployedAccount = await deployContractWithEstimatedGas({
        factory: accountFactory,
        deployArgs: [normalizedOwner, verifier, deployer.address, '0x'],
        provider,
        chainId: config.chainId,
        deployerAddress: deployer.address,
        fallbackGasLimit: DEFAULT_LEAN_ACCOUNT_DEPLOY_GAS_LIMIT,
      });
      await deployedAccount.deployed();
      account = ethers.utils.getAddress(deployedAccount.address);
      accountNonce = 0;
    }

    const canMint =
      deployedNewToken || (await isMockUsdcContract(provider, token));
    if (canMint) {
      const usdc = new ethers.Contract(
        token,
        PQ_DEMO_MOCK_USDC_ABI,
        deployer,
      ) as IPQMockUsdcContract;
      const [accBal, ownerBal] = await Promise.all([
        usdc.balanceOf(account),
        usdc.balanceOf(normalizedOwner),
      ]);
      if (accBal.lt(DEFAULT_MINT_MUSDC_AMOUNT)) {
        const tx = await sendContractMethodWithEstimatedGas({
          contract: usdc as unknown as ethers.Contract,
          methodName: 'mint',
          args: [account, DEFAULT_MINT_MUSDC_AMOUNT],
          provider,
          chainId: config.chainId,
          deployerAddress: deployer.address,
          fallbackGasLimit: DEFAULT_MINT_GAS_LIMIT,
        });
        await tx.wait(1);
      }
      if (ownerBal.lt(DEFAULT_MINT_MUSDC_AMOUNT)) {
        const tx = await sendContractMethodWithEstimatedGas({
          contract: usdc as unknown as ethers.Contract,
          methodName: 'mint',
          args: [normalizedOwner, DEFAULT_MINT_MUSDC_AMOUNT],
          provider,
          chainId: config.chainId,
          deployerAddress: deployer.address,
          fallbackGasLimit: DEFAULT_MINT_GAS_LIMIT,
        });
        await tx.wait(1);
      }
    }

    if (config.chainId === PQ_DEMO_CHAIN_ID) {
      const accEthBal = await provider.getBalance(account);
      const seedEthWei = ethers.utils.parseEther('0.05');
      if (accEthBal.lt(seedEthWei)) {
        const ethTx = await deployer.sendTransaction({
          to: account,
          value: seedEthWei.sub(accEthBal),
        });
        await ethTx.wait(1);
      }
    }
  }

  let accountEthBalanceWei: string | undefined;
  if (account) {
    accountEthBalanceWei = (await provider.getBalance(account)).toString();
  }

  let accountTokenBalance: string | undefined;
  let ownerTokenBalance: string | undefined;
  if (token) {
    const erc20 = new ethers.Contract(
      token,
      PQ_DEMO_MOCK_USDC_ABI,
      provider,
    ) as IPQMockUsdcContract;
    const [accBal, ownBal] = await Promise.all([
      account ? erc20.balanceOf(account) : Promise.resolve(undefined),
      normalizedOwner
        ? erc20.balanceOf(normalizedOwner)
        : Promise.resolve(undefined),
    ]);
    accountTokenBalance = accBal?.toString();
    ownerTokenBalance = ownBal?.toString();
  }

  const finalDeployerBalance = await provider.getBalance(deployer.address);
  return {
    rpcUrl: config.rpcUrl,
    chainId: config.chainId,
    hardwarePath,
    deployerAddress: deployer.address,
    deployerEthBalanceWei: finalDeployerBalance.toString(),
    verifier,
    token,
    account: account || undefined,
    accountNonce,
    ownerAddress: normalizedOwner,
    ownerEthBalanceWei: ownerBalanceWei,
    accountEthBalanceWei,
    accountTokenBalance,
    ownerTokenBalance,
  };
}

export async function preparePQDeploymentPlan({
  settings,
  owner,
  chainId,
  rpcUrl,
  customRpcUrl,
  accountPath,
  tokenAddress,
  transferKind = 'erc20',
  requiredMaxTxFee,
  requiredAmount = PQ_DEMO_AMOUNT,
}: {
  settings?: Partial<IPQDemoSettingsAtom>;
  owner: string;
  chainId?: number | string | null;
  rpcUrl?: string;
  customRpcUrl?: string;
  accountPath?: string;
  tokenAddress?: string;
  transferKind?: 'erc20' | 'native';
  requiredMaxTxFee?: ethers.BigNumber;
  requiredAmount?: ethers.BigNumberish;
}): Promise<IPQDevnetPreparedPlan> {
  const config = resolvePQDemoConfig(settings, {
    chainId,
    rpcUrl,
    customRpcUrl,
    tokenAddress,
  });
  if (transferKind === 'native' && config.protocolMode !== 'pq_digest') {
    throw new OneKeyLocalError(
      'Native ETH PQ transfers require Protocol Mode: Generic PQ Digest (20140/20141)',
    );
  }
  const normOwner = assertPQAddress(owner, 'owner');
  const provider = await assertPQEvmProvider(config.rpcUrl, config.chainId);
  const path = resolvePQHardwarePath(
    config.chainId,
    accountPath,
    config.protocolMode,
  );

  if (config.externalDeployerUrl) {
    let account = config.accountOverride;
    let token = config.tokenOverride;
    let verifier = config.verifierOverride;

    if (!account || (transferKind === 'erc20' && !token)) {
      const resp = await axios.post<{
        account?: string;
        token?: string;
        verifier?: string;
        relayerAddress?: string;
      }>(`${config.externalDeployerUrl}/prepare`, {
        owner: normOwner,
        chainId: config.chainId,
        rpcUrl: config.rpcUrl,
        path,
        account: account || undefined,
        token: token || undefined,
        verifier: verifier || undefined,
        transferKind,
        requiredAmount: ethers.BigNumber.from(requiredAmount).toString(),
        requiredMaxTxFee: requiredMaxTxFee?.toString(),
      });
      account = account || resp.data?.account || '';
      token = token || resp.data?.token || '';
      verifier = verifier || resp.data?.verifier || '';
    }

    const effectiveToken = token || ethers.constants.AddressZero;
    const checked = assertPQDistinctNonZeroAddresses(
      normOwner,
      account,
      effectiveToken,
      { allowZeroToken: transferKind === 'native' },
    );
    let accountNonce = PQ_DEMO_ACCOUNT_NONCE;
    let isPersistentAccount = false;
    const code = await provider.getCode(checked.account).catch(() => '0x');
    if (code && code !== '0x') {
      const leanAccount = new ethers.Contract(
        checked.account,
        PQ_DEMO_LEAN_ACCOUNT_ABI,
        provider,
      ) as IPQLeanAccountContract;
      accountNonce = (await leanAccount.nonce()).toNumber();
      isPersistentAccount = true;
    }

    return {
      chainId: config.chainId,
      rpcUrl: config.rpcUrl,
      path,
      protocolMode: config.protocolMode,
      transferKind,
      owner: checked.owner,
      verifier: verifier ? assertPQAddress(verifier, 'verifier') : '',
      token: checked.token,
      account: checked.account,
      deployerAddress: '',
      expectedBaseNonce: 0,
      accountNonce,
      shouldDeployToken: false,
      shouldDeployAccount: false,
      shouldSetSessionKey: false,
      isPersistentAccount,
      externalDeployerUrl: config.externalDeployerUrl,
    };
  }

  if (!config.deployerPrivateKey) {
    throw new OneKeyLocalError(
      'No Local Relayer private key configured. Generate or paste a funded test Relayer key in Settings -> Pro 2 PQ Dual-Sign Demo.',
    );
  }
  const deployer = new ethers.Wallet(config.deployerPrivateKey, provider);
  await ensureOwnerGasBalance({
    provider,
    deployer,
    owner: normOwner,
    chainId: config.chainId,
    requiredWei: requiredMaxTxFee,
  });

  if (requiredMaxTxFee) {
    const ownerBalance = await provider.getBalance(normOwner);
    if (ownerBalance.lt(requiredMaxTxFee)) {
      throw new OneKeyLocalError(
        `Owner EOA ${normOwner} balance (${ethers.utils.formatEther(ownerBalance)} ETH) is below required max tx fee (${ethers.utils.formatEther(requiredMaxTxFee)} ETH) on chainId ${config.chainId}`,
      );
    }
  }

  const verifier = await ensureLeanSphincsVerifier({
    provider,
    deployer,
    chainId: config.chainId,
    rpcUrl: config.rpcUrl,
    verifierOverride: config.verifierOverride,
  });

  const expectedBaseNonce = await provider.getTransactionCount(
    deployer.address,
    'pending',
  );
  let nextNonce = expectedBaseNonce;

  let token: string;
  let shouldDeployToken = transferKind === 'erc20';
  if (transferKind === 'native') {
    token = config.tokenOverride
      ? assertPQAddress(config.tokenOverride, 'tokenAddress')
      : ethers.constants.AddressZero;
    shouldDeployToken = false;
  } else if (config.tokenOverride) {
    token = assertPQAddress(config.tokenOverride, 'tokenAddress');
    const tokenCode = await provider.getCode(token);
    if (!tokenCode || tokenCode === '0x') {
      throw new OneKeyLocalError(
        `Configured ERC-20 token ${token} is not deployed at chainId ${config.chainId}`,
      );
    }
    shouldDeployToken = false;
  } else {
    token = predictCreateAddress(deployer.address, nextNonce);
    nextNonce += 1;
  }

  let account: string;
  let shouldDeployAccount = true;
  let shouldSetSessionKey = false;
  let isPersistentAccount = false;
  let accountNonce = PQ_DEMO_ACCOUNT_NONCE;

  if (config.accountOverride) {
    account = assertPQAddress(config.accountOverride, 'accountAddress');
    const accountCode = await provider.getCode(account);
    if (!accountCode || accountCode === '0x') {
      throw new OneKeyLocalError(
        `Configured LeanAccount override ${account} has no deployed contract code (run Prepare PQ Contracts or leave blank)`,
      );
    }
    const leanAccount = new ethers.Contract(
      account,
      PQ_DEMO_LEAN_ACCOUNT_ABI,
      provider,
    ) as IPQLeanAccountContract;
    const [onchainOwner, onchainRelayer, onchainNonce] = await Promise.all([
      leanAccount.owner(),
      leanAccount.relayer?.().catch(() => ''),
      leanAccount.nonce(),
    ]);
    if (onchainOwner.toLowerCase() !== normOwner.toLowerCase()) {
      throw new OneKeyLocalError(
        `Persistent LeanAccount ${account} owner (${onchainOwner}) does not match active Pro 2 address (${normOwner})`,
      );
    }
    if (
      !onchainRelayer ||
      onchainRelayer.toLowerCase() !== deployer.address.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        `Persistent LeanAccount ${account} relayer (${onchainRelayer || 'none'}) does not match Local Relayer (${deployer.address}). Re-prepare contracts in Settings -> PQ Demo.`,
      );
    }
    shouldDeployAccount = false;
    shouldSetSessionKey = true;
    isPersistentAccount = true;
    accountNonce = onchainNonce.toNumber();

    if (transferKind === 'native' && config.chainId !== PQ_DEMO_CHAIN_ID) {
      const accEthBalance = await provider.getBalance(account);
      if (accEthBalance.lt(requiredAmount)) {
        throw new OneKeyLocalError(
          `LeanAccount ${account} holds ${ethers.utils.formatEther(accEthBalance)} ETH, below transfer amount ${ethers.utils.formatEther(requiredAmount)} ETH. Deposit native ETH to ${account} first.`,
        );
      }
    } else if (transferKind === 'erc20' && !shouldDeployToken) {
      const erc20 = new ethers.Contract(
        token,
        PQ_DEMO_MOCK_USDC_ABI,
        provider,
      ) as IPQMockUsdcContract;
      const accBalance = await erc20.balanceOf(account);
      if (accBalance.lt(requiredAmount)) {
        const canMint = await isMockUsdcContract(provider, token);
        if (!canMint) {
          throw new OneKeyLocalError(
            `LeanAccount ${account} holds ${accBalance.toString()} token units, below transfer amount ${ethers.BigNumber.from(requiredAmount).toString()}. Transfer tokens to ${account} first.`,
          );
        }
      }
    }
  } else {
    account = predictCreateAddress(deployer.address, nextNonce);
  }

  const checked = assertPQDistinctNonZeroAddresses(normOwner, account, token, {
    allowZeroToken: transferKind === 'native',
  });
  return {
    chainId: config.chainId,
    rpcUrl: config.rpcUrl,
    path,
    protocolMode: config.protocolMode,
    transferKind,
    owner: checked.owner,
    verifier,
    token: checked.token,
    account: checked.account,
    deployerAddress: deployer.address,
    expectedBaseNonce,
    accountNonce,
    shouldDeployToken,
    shouldDeployAccount,
    shouldSetSessionKey,
    isPersistentAccount,
  };
}

export async function verifyOnChainPQDeployment({
  provider,
  owner,
  verifier,
  account,
  token,
  expectedPublicKey,
  expectedAccountNonce = PQ_DEMO_ACCOUNT_NONCE,
  transferKind = 'erc20',
  requiredAmount = PQ_DEMO_AMOUNT,
  requiredMaxTxFee,
}: {
  provider: ethers.providers.JsonRpcProvider;
  owner: string;
  verifier?: string;
  account: string;
  token: string;
  expectedPublicKey: string;
  expectedAccountNonce?: number;
  transferKind?: 'erc20' | 'native';
  requiredAmount?: ethers.BigNumberish;
  requiredMaxTxFee?: ethers.BigNumber;
}): Promise<number> {
  const normPk = assertPQFixedHexBytes(
    expectedPublicKey,
    PQ_DEMO_PUBLIC_KEY_BYTES,
    'publicKey',
  );
  const accountCode = await provider.getCode(account);
  if (!accountCode || accountCode === '0x') {
    throw new OneKeyLocalError(`LeanAccount ${account} has no deployed code`);
  }
  if (transferKind === 'erc20') {
    const tokenCode = await provider.getCode(token);
    if (!tokenCode || tokenCode === '0x') {
      throw new OneKeyLocalError(`ERC-20 token ${token} has no deployed code`);
    }
  }

  const leanAccount = new ethers.Contract(
    account,
    PQ_DEMO_LEAN_ACCOUNT_ABI,
    provider,
  ) as IPQLeanAccountContract;
  const [onchainOwner, onchainVerifier, onchainPk, onchainNonce] =
    await Promise.all([
      leanAccount.owner(),
      leanAccount.verifier(),
      leanAccount.publicKey(),
      leanAccount.nonce(),
    ]);

  if (onchainOwner.toLowerCase() !== owner.toLowerCase()) {
    throw new OneKeyLocalError(
      `LeanAccount owner mismatch: ${onchainOwner} != ${owner}`,
    );
  }
  const effectiveVerifier = verifier || onchainVerifier;
  if (onchainVerifier.toLowerCase() !== effectiveVerifier.toLowerCase()) {
    throw new OneKeyLocalError(
      `LeanAccount verifier mismatch: ${onchainVerifier} != ${effectiveVerifier}`,
    );
  }
  if (!(await verifyLeanSphincsAt(provider, onchainVerifier))) {
    throw new OneKeyLocalError(
      `LeanSphincs verifier ${onchainVerifier} failed runtime codehash check`,
    );
  }
  if (onchainPk.toLowerCase() !== normPk) {
    throw new OneKeyLocalError(
      'LeanAccount publicKey does not match session key from hardware',
    );
  }
  if (!onchainNonce.eq(expectedAccountNonce)) {
    throw new OneKeyLocalError(
      `LeanAccount nonce must be ${expectedAccountNonce}, got ${onchainNonce.toString()}`,
    );
  }

  const reqAmountBn = ethers.BigNumber.from(requiredAmount);
  if (transferKind === 'native') {
    const ethBalance = await provider.getBalance(account);
    if (ethBalance.lt(reqAmountBn)) {
      throw new OneKeyLocalError(
        `LeanAccount ${account} ETH balance ${ethers.utils.formatEther(ethBalance)} is below ${ethers.utils.formatEther(reqAmountBn)} ETH`,
      );
    }
  } else {
    const erc20 = new ethers.Contract(
      token,
      PQ_DEMO_MOCK_USDC_ABI,
      provider,
    ) as IPQMockUsdcContract;
    const tokenBalance = await erc20.balanceOf(account);
    if (tokenBalance.lt(reqAmountBn)) {
      throw new OneKeyLocalError(
        `LeanAccount ${account} token balance ${tokenBalance.toString()} is below ${reqAmountBn.toString()}`,
      );
    }
  }

  const minOwnerWei =
    requiredMaxTxFee ??
    ethers.BigNumber.from(PQ_DEMO_GAS_LIMIT).mul(PQ_DEMO_MAX_FEE_PER_GAS);
  const ownerBalance = await provider.getBalance(owner);
  if (ownerBalance.lt(minOwnerWei)) {
    throw new OneKeyLocalError(
      `Owner EOA ${owner} ETH balance is below required max fee`,
    );
  }

  return provider.getTransactionCount(owner, 'pending');
}

export async function deployAndVerifyPQContracts({
  plan,
  settings,
  sessionId,
  publicKey,
  requiredAmount = PQ_DEMO_AMOUNT,
  requiredMaxTxFee,
}: {
  plan: IPQDevnetPreparedPlan;
  settings?: Partial<IPQDemoSettingsAtom>;
  sessionId: string;
  publicKey: string;
  requiredAmount?: ethers.BigNumberish;
  requiredMaxTxFee?: ethers.BigNumber;
}): Promise<{ eoaNonce: number }> {
  const normPk = assertPQFixedHexBytes(
    publicKey,
    PQ_DEMO_PUBLIC_KEY_BYTES,
    'publicKey',
  );
  const config = resolvePQDemoConfig(settings, {
    chainId: plan.chainId,
    rpcUrl: plan.rpcUrl,
    verifierAddress: plan.verifier,
    tokenAddress: plan.token,
    accountAddress: plan.account,
  });
  const provider = await assertPQEvmProvider(plan.rpcUrl, plan.chainId);

  if (plan.externalDeployerUrl) {
    if (plan.chainId === PQ_SEPOLIA_CHAIN_ID && plan.isPersistentAccount) {
      // A new session key invalidates an earlier execute still in the mempool.
      // Check immediately before asking the relayer to replace the key.
      const [confirmed, pending] = await Promise.all([
        provider.getTransactionCount(plan.owner, 'latest'),
        provider.getTransactionCount(plan.owner, 'pending'),
      ]);
      if (pending > confirmed) {
        throw new OneKeyLocalError(
          'Wait for the pending Sepolia transaction to confirm before starting a new PQ payment.',
        );
      }
    }
    await axios.post(`${plan.externalDeployerUrl}/deploy`, {
      owner: plan.owner,
      publicKey: normPk,
      account: plan.account,
      token: plan.token,
      verifier: plan.verifier || undefined,
      sessionId,
      chainId: plan.chainId,
      rpcUrl: plan.rpcUrl,
      accountNonce: plan.accountNonce,
      transferKind: plan.transferKind,
      mode: plan.isPersistentAccount ? 'setSessionKey' : 'deploy',
      requiredAmount: ethers.BigNumber.from(requiredAmount).toString(),
      requiredMaxTxFee: requiredMaxTxFee?.toString(),
    });
    const eoaNonce = await verifyOnChainPQDeployment({
      provider,
      owner: plan.owner,
      verifier: plan.verifier || undefined,
      account: plan.account,
      token: plan.token,
      expectedPublicKey: normPk,
      expectedAccountNonce: plan.accountNonce,
      transferKind: plan.transferKind,
      requiredAmount,
      requiredMaxTxFee,
    });
    return { eoaNonce };
  }

  const deployer = new ethers.Wallet(config.deployerPrivateKey, provider);
  let nextNonce = await provider.getTransactionCount(
    deployer.address,
    'pending',
  );
  if (nextNonce !== plan.expectedBaseNonce) {
    throw new OneKeyLocalError(
      `Relayer nonce changed between CreateSession and prepare (${plan.expectedBaseNonce} -> ${nextNonce}); aborting before signing`,
    );
  }

  if (plan.shouldDeployToken) {
    const usdcFactory = new ethers.ContractFactory(
      PQ_DEMO_MOCK_USDC_ABI,
      PQ_DEMO_MOCK_USDC_BYTECODE,
      deployer,
    );
    const usdc = await deployContractWithEstimatedGas({
      factory: usdcFactory,
      deployArgs: [],
      provider,
      chainId: plan.chainId,
      deployerAddress: deployer.address,
      fallbackGasLimit: DEFAULT_MOCK_USDC_DEPLOY_GAS_LIMIT,
      nonce: nextNonce,
    });
    await usdc.deployed();
    nextNonce += 1;
    if (usdc.address.toLowerCase() !== plan.token.toLowerCase()) {
      throw new OneKeyLocalError(
        `MockUSDC deployed at ${usdc.address}, expected predicted ${plan.token}`,
      );
    }
  }

  if (plan.shouldDeployAccount) {
    const accountFactory = new ethers.ContractFactory(
      PQ_DEMO_LEAN_ACCOUNT_ABI,
      PQ_DEMO_LEAN_ACCOUNT_BYTECODE,
      deployer,
    );
    const account = await deployContractWithEstimatedGas({
      factory: accountFactory,
      deployArgs: [plan.owner, plan.verifier, deployer.address, normPk],
      provider,
      chainId: plan.chainId,
      deployerAddress: deployer.address,
      fallbackGasLimit: DEFAULT_LEAN_ACCOUNT_DEPLOY_GAS_LIMIT,
      nonce: nextNonce,
    });
    await account.deployed();
    nextNonce += 1;
    if (account.address.toLowerCase() !== plan.account.toLowerCase()) {
      throw new OneKeyLocalError(
        `LeanAccount deployed at ${account.address}, expected predicted ${plan.account}`,
      );
    }
  } else if (plan.shouldSetSessionKey) {
    const leanAccount = new ethers.Contract(
      plan.account,
      PQ_DEMO_LEAN_ACCOUNT_ABI,
      deployer,
    ) as IPQLeanAccountContract;
    const setKeyTx = await sendContractMethodWithEstimatedGas({
      contract: leanAccount as unknown as ethers.Contract,
      methodName: 'setSessionPublicKey',
      args: [normPk],
      provider,
      chainId: plan.chainId,
      deployerAddress: deployer.address,
      fallbackGasLimit: DEFAULT_SET_KEY_GAS_LIMIT,
      nonce: nextNonce,
    });
    await setKeyTx.wait(1);
    nextNonce += 1;
  }

  const reqAmountBn = ethers.BigNumber.from(requiredAmount);
  if (plan.transferKind === 'native') {
    const currentEth = await provider.getBalance(plan.account);
    if (currentEth.lt(reqAmountBn)) {
      if (plan.chainId !== PQ_DEMO_CHAIN_ID) {
        throw new OneKeyLocalError(
          `LeanAccount ${plan.account} ETH balance ${ethers.utils.formatEther(currentEth)} is below ${ethers.utils.formatEther(reqAmountBn)} ETH. Deposit ETH first.`,
        );
      }
      const fundAmount = reqAmountBn.sub(currentEth);
      const fundTx = await deployer.sendTransaction({
        to: plan.account,
        value: fundAmount,
        nonce: nextNonce,
        gasLimit: 21_000,
      });
      await fundTx.wait(1);
      nextNonce += 1;
    }
  } else {
    const erc20 = new ethers.Contract(
      plan.token,
      PQ_DEMO_MOCK_USDC_ABI,
      deployer,
    ) as IPQMockUsdcContract;
    const currentBalance = await erc20.balanceOf(plan.account);
    if (currentBalance.lt(reqAmountBn)) {
      const canMint =
        plan.shouldDeployToken ||
        (await isMockUsdcContract(provider, plan.token));
      if (!canMint) {
        throw new OneKeyLocalError(
          `LeanAccount ${plan.account} token balance ${currentBalance.toString()} is below ${reqAmountBn.toString()}`,
        );
      }
      const mintTarget = reqAmountBn.gt(DEFAULT_MINT_MUSDC_AMOUNT)
        ? reqAmountBn
        : ethers.BigNumber.from(DEFAULT_MINT_MUSDC_AMOUNT);
      const mintTx = await sendContractMethodWithEstimatedGas({
        contract: erc20 as unknown as ethers.Contract,
        methodName: 'mint',
        args: [plan.account, mintTarget],
        provider,
        chainId: plan.chainId,
        deployerAddress: deployer.address,
        fallbackGasLimit: DEFAULT_MINT_GAS_LIMIT,
        nonce: nextNonce,
      });
      await mintTx.wait(1);
    }
  }

  const eoaNonce = await verifyOnChainPQDeployment({
    provider,
    owner: plan.owner,
    verifier: plan.verifier,
    account: plan.account,
    token: plan.token,
    expectedPublicKey: normPk,
    expectedAccountNonce: plan.accountNonce,
    transferKind: plan.transferKind,
    requiredAmount,
    requiredMaxTxFee,
  });

  return { eoaNonce };
}

export async function resolveLivePQFees({
  rpcUrl,
  chainId,
  encodedTx,
}: {
  rpcUrl: string;
  chainId: number;
  encodedTx?: Partial<IEncodedTxEvm>;
}): Promise<IPQFeeResolution> {
  const requestedGas = parseOptionalBigNumber(encodedTx?.gasLimit);
  const gasLimit =
    requestedGas && requestedGas.gte(PQ_DEMO_MIN_GAS_LIMIT)
      ? requestedGas
      : ethers.BigNumber.from(PQ_DEMO_GAS_LIMIT);

  const encodedMaxFee =
    parseOptionalBigNumber(encodedTx?.maxFeePerGas) ??
    parseOptionalBigNumber(encodedTx?.gasPrice);
  const encodedPriority = parseOptionalBigNumber(
    encodedTx?.maxPriorityFeePerGas,
  );

  if (encodedMaxFee && encodedPriority && encodedMaxFee.gte(encodedPriority)) {
    return {
      gasLimit,
      maxGasFee: encodedMaxFee,
      maxPriorityFee: encodedPriority,
    };
  }

  if (chainId === PQ_DEMO_CHAIN_ID && !encodedMaxFee) {
    return {
      gasLimit,
      maxGasFee: ethers.BigNumber.from(PQ_DEMO_MAX_FEE_PER_GAS),
      maxPriorityFee: ethers.BigNumber.from(PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS),
    };
  }

  const provider = await assertPQEvmProvider(rpcUrl, chainId);
  const feeData = await fetchPreferredFeeData(provider);
  const priority =
    encodedPriority ??
    (feeData.maxPriorityFeePerGas && feeData.maxPriorityFeePerGas.gt(0)
      ? feeData.maxPriorityFeePerGas
      : ethers.utils.parseUnits('1', 'gwei'));
  let maxFee =
    encodedMaxFee ??
    (feeData.maxFeePerGas && feeData.maxFeePerGas.gt(0)
      ? feeData.maxFeePerGas
      : undefined) ??
    (feeData.lastBaseFeePerGas && feeData.lastBaseFeePerGas.gt(0)
      ? feeData.lastBaseFeePerGas.mul(2).add(priority)
      : undefined) ??
    (feeData.gasPrice && feeData.gasPrice.gt(0)
      ? feeData.gasPrice.mul(2)
      : ethers.BigNumber.from(PQ_DEMO_MAX_FEE_PER_GAS));

  if (maxFee.lt(priority)) {
    maxFee = priority.mul(2);
  }

  return {
    gasLimit,
    maxGasFee: maxFee,
    maxPriorityFee: priority,
  };
}

export async function simulatePQExecuteCall({
  rpcUrl,
  chainId = PQ_DEMO_CHAIN_ID,
  owner,
  account,
  executeData,
}: {
  rpcUrl: string;
  chainId?: number;
  owner: string;
  account: string;
  executeData: string;
}): Promise<void> {
  const provider = await assertPQEvmProvider(rpcUrl, chainId);
  try {
    await provider.call({
      from: owner,
      to: account,
      data: executeData,
      value: 0,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new OneKeyLocalError(
      `PQ transfer pre-broadcast simulation failed on chainId ${chainId}: ${msg}`,
    );
  }
}

export type IPQDeploymentPreparedSummary = {
  chainId: number;
  rpcUrl: string;
  verifierAddress: string;
  tokenAddress: string;
  accountAddress: string;
  ownerAddress: string;
  relayerAddress: string;
};

async function resolveExecuteGasLimit({
  rpcUrl,
  chainId,
  owner,
  account,
  executeData,
  baseGasLimit,
}: {
  rpcUrl: string;
  chainId: number;
  owner: string;
  account: string;
  executeData: string;
  baseGasLimit: ethers.BigNumber;
}): Promise<ethers.BigNumber> {
  if (chainId === PQ_DEMO_CHAIN_ID) {
    return baseGasLimit;
  }
  try {
    const provider = await assertPQEvmProvider(rpcUrl, chainId);
    if (typeof provider.estimateGas !== 'function') {
      return baseGasLimit;
    }
    const estimated = await provider.estimateGas({
      from: owner,
      to: account,
      data: executeData,
      value: 0,
    });
    if (ethers.BigNumber.isBigNumber(estimated) && estimated.gt(0)) {
      const buffered = computeBufferedGasLimit(estimated);
      return buffered.gt(baseGasLimit) ? buffered : baseGasLimit;
    }
  } catch {
    // Call simulation already validated execution; fall back to baseGasLimit.
  }
  return baseGasLimit;
}

export async function executeEvmPQDualSignTransaction({
  sdk,
  connectId,
  deviceId,
  expectedOwnerAddress,
  accountPath = PQ_DEMO_PATH,
  chainId = PQ_DEMO_CHAIN_ID,
  rpcUrl,
  customRpcUrl,
  tokenAddress,
  isNativeTransfer = false,
  recipientAddress,
  amount = PQ_DEMO_AMOUNT,
  encodedTx,
  settings,
  deviceCommonParams,
  onDeploymentPrepared,
}: {
  sdk: CoreApi;
  connectId: string;
  deviceId: string;
  expectedOwnerAddress: string;
  accountPath?: string;
  chainId?: number | string;
  rpcUrl?: string;
  customRpcUrl?: string;
  tokenAddress?: string;
  isNativeTransfer?: boolean;
  recipientAddress?: string;
  amount?: ethers.BigNumberish;
  encodedTx: IEncodedTxEvm;
  settings?: Partial<IPQDemoSettingsAtom>;
  deviceCommonParams?: CommonParams;
  onDeploymentPrepared?: (
    prepared: IPQDeploymentPreparedSummary,
  ) => Promise<void> | void;
}): Promise<ISignedTxPro> {
  const effectiveChainId = normalizePositiveChainId(chainId);
  const expectedOwner = assertPQAddress(expectedOwnerAddress, 'owner');
  const effectiveRecipient = recipientAddress
    ? assertPQAddress(recipientAddress, 'recipient', { nonZero: false })
    : expectedOwner;
  const effectiveAmount = ethers.BigNumber.from(amount);
  const transferKind: 'erc20' | 'native' = isNativeTransfer
    ? 'native'
    : 'erc20';

  const resolvedConfig = resolvePQDemoConfig(settings, {
    chainId: effectiveChainId,
    rpcUrl,
    customRpcUrl,
    tokenAddress,
  });
  const hardwarePath = resolvePQHardwarePath(
    effectiveChainId,
    accountPath,
    resolvedConfig.protocolMode,
  );

  if (
    !resolvedConfig.deployerPrivateKey &&
    !resolvedConfig.externalDeployerUrl
  ) {
    throw new OneKeyLocalError(
      'No Local Relayer private key configured. Generate or paste a funded test Relayer key in Settings -> Pro 2 PQ Dual-Sign Demo.',
    );
  }

  const derivedAddressResult = await convertDeviceResponse(async () =>
    sdk.evmGetAddress(connectId, deviceId, {
      path: hardwarePath,
      chainId: effectiveChainId,
      showOnOneKey: false,
      ...deviceCommonParams,
    }),
  );
  const hardwareOwner = assertPQAddress(
    derivedAddressResult.address,
    'hardwareOwner',
  );
  if (hardwareOwner.toLowerCase() !== expectedOwner.toLowerCase()) {
    throw new OneKeyLocalError(
      `Hardware address (${hardwareOwner}) at ${hardwarePath} does not match active account (${expectedOwner})`,
    );
  }

  const fees = await resolveLivePQFees({
    rpcUrl: resolvedConfig.rpcUrl,
    chainId: effectiveChainId,
    encodedTx,
  });
  const requiredMaxTxFee = fees.gasLimit.mul(fees.maxGasFee);

  const plan = await preparePQDeploymentPlan({
    settings,
    owner: hardwareOwner,
    chainId: effectiveChainId,
    rpcUrl: resolvedConfig.rpcUrl,
    customRpcUrl,
    accountPath: hardwarePath,
    tokenAddress: tokenAddress || undefined,
    transferKind,
    requiredMaxTxFee,
    requiredAmount: effectiveAmount,
  });

  if (plan.protocolMode === 'pq_digest') {
    const pubKeyRes = await convertDeviceResponse(async () =>
      sdk.pqGetPublicKey(connectId, deviceId, {
        ...deviceCommonParams,
      }),
    );

    let sessionActive = true;
    try {
      if (pubKeyRes.algorithm !== PQ_DEMO_ALGORITHM) {
        throw new OneKeyLocalError(
          `Unexpected PQ algorithm: ${String(pubKeyRes.algorithm)}`,
        );
      }

      const { eoaNonce } = await deployAndVerifyPQContracts({
        plan,
        settings,
        sessionId: pubKeyRes.sessionId,
        publicKey: pubKeyRes.publicKey,
        requiredAmount: effectiveAmount,
        requiredMaxTxFee,
      });
      await onDeploymentPrepared?.({
        chainId: plan.chainId,
        rpcUrl: plan.rpcUrl,
        verifierAddress: plan.verifier,
        tokenAddress: plan.token,
        accountAddress: plan.account,
        ownerAddress: plan.owner,
        relayerAddress: plan.deployerAddress,
      });

      const innerTo =
        transferKind === 'native' ? effectiveRecipient : plan.token;
      const innerValue =
        transferKind === 'native' ? effectiveAmount : ethers.BigNumber.from(0);
      const innerData =
        transferKind === 'native'
          ? '0x'
          : computePQTokenTransferData({
              recipient: effectiveRecipient,
              amount: effectiveAmount,
            });
      const innerDigest = computePQInnerDigest({
        account: plan.account,
        to: innerTo,
        value: innerValue,
        data: innerData,
        accountNonce: plan.accountNonce,
        chainId: plan.chainId,
      });

      const pqSigned = await convertDeviceResponse(async () =>
        sdk.pqSignDigest(connectId, deviceId, {
          sessionId: pubKeyRes.sessionId,
          digest: innerDigest,
          ...deviceCommonParams,
        }),
      );
      sessionActive = false;

      if (pqSigned.algorithm !== PQ_DEMO_ALGORITHM) {
        throw new OneKeyLocalError(
          `Unexpected PQ algorithm: ${String(pqSigned.algorithm)}`,
        );
      }
      const reqSid = assertPQFixedHexBytes(
        pubKeyRes.sessionId,
        16,
        'pubKeyRes.sessionId',
      );
      const signedSid = assertPQFixedHexBytes(
        pqSigned.sessionId,
        16,
        'pqSigned.sessionId',
      );
      if (reqSid !== signedSid) {
        throw new OneKeyLocalError(
          'PQSignDigest returned mismatched sessionId',
        );
      }

      const executeData = computePQAccountExecuteData({
        to: innerTo,
        value: innerValue,
        data: innerData,
        pqSignature: pqSigned.signature,
      });

      await simulatePQExecuteCall({
        rpcUrl: plan.rpcUrl,
        chainId: plan.chainId,
        owner: hardwareOwner,
        account: plan.account,
        executeData,
      });

      const effectiveGasLimit = await resolveExecuteGasLimit({
        rpcUrl: plan.rpcUrl,
        chainId: plan.chainId,
        owner: hardwareOwner,
        account: plan.account,
        executeData,
        baseGasLimit: fees.gasLimit,
      });

      const outerEncodedTx = {
        from: hardwareOwner,
        to: plan.account,
        value: '0x0',
        data: executeData,
        chainId: plan.chainId,
        nonce: eoaNonce,
        gasLimit: effectiveGasLimit.toString(),
        maxFeePerGas: fees.maxGasFee.toString(),
        maxPriorityFeePerGas: fees.maxPriorityFee.toString(),
      };
      const { hwTransaction, unsignedTx } =
        buildHardwareEvmTransaction(outerEncodedTx);
      const ecSig = await convertDeviceResponse(async () =>
        sdk.evmSignTransaction(connectId, deviceId, {
          path: plan.path,
          transaction: hwTransaction,
          ...deviceCommonParams,
        }),
      );
      const { rawTx, txid } = buildSignedTxFromSignatureEvm({
        tx: unsignedTx,
        signature: ecSig,
      });
      const parsedOuter = ethers.utils.parseTransaction(rawTx);
      if (
        !parsedOuter.from ||
        parsedOuter.from.toLowerCase() !== hardwareOwner.toLowerCase()
      ) {
        throw new OneKeyLocalError(
          'Hardware outer ECDSA signature did not recover expected owner address',
        );
      }

      return {
        rawTx,
        txid,
        encodedTx: {
          ...encodedTx,
          ...outerEncodedTx,
          value: '0',
        },
      };
    } catch (error) {
      if (sessionActive) {
        try {
          sdk.cancel(connectId);
        } catch {
          // Ignore cleanup errors and propagate original failure without auto-retry.
        }
      }
      throw error;
    }
  }

  const hostedSepolia =
    plan.chainId === PQ_SEPOLIA_CHAIN_ID && !!plan.externalDeployerUrl;
  const started = Date.now();
  const session = await convertDeviceResponse(async () =>
    sdk.evmPQCreateSession(connectId, deviceId, {
      path: plan.path,
      expectedAddress: hardwareOwner,
      chainId: plan.chainId,
      account: plan.account,
      token: plan.token,
      ...deviceCommonParams,
      ...(hostedSepolia ? { keepSession: true } : {}),
    }),
  );

  let sessionActive = true;
  try {
    if (session.owner.toLowerCase() !== hardwareOwner.toLowerCase()) {
      throw new OneKeyLocalError(
        'PQ CreateSession owner does not match expected hardware owner',
      );
    }
    if (session.algorithm !== PQ_DEMO_ALGORITHM) {
      throw new OneKeyLocalError(
        `Unexpected PQ algorithm: ${String(session.algorithm)}`,
      );
    }

    const { eoaNonce } = await deployAndVerifyPQContracts({
      plan,
      settings,
      sessionId: session.sessionId,
      publicKey: session.publicKey,
      requiredAmount: effectiveAmount,
      requiredMaxTxFee,
    });
    await onDeploymentPrepared?.({
      chainId: plan.chainId,
      rpcUrl: plan.rpcUrl,
      verifierAddress: plan.verifier,
      tokenAddress: plan.token,
      accountAddress: plan.account,
      ownerAddress: plan.owner,
      relayerAddress: plan.deployerAddress,
    });

    const transferData = computePQTokenTransferData({
      recipient: effectiveRecipient,
      amount: effectiveAmount,
    });
    if (hostedSepolia) {
      const provider = await assertPQEvmProvider(plan.rpcUrl, plan.chainId);
      const api = new ethers.utils.Interface(PQ_DEMO_LEAN_ACCOUNT_ABI);
      const digest = computePQInnerDigest({
        account: plan.account,
        token: plan.token,
        data: transferData,
        accountNonce: plan.accountNonce,
        chainId: plan.chainId,
      });
      const onChain = await provider.call({
        to: plan.account,
        data: api.encodeFunctionData('computeDigest', [
          plan.token,
          0,
          transferData,
          plan.accountNonce,
        ]),
      });
      if (onChain !== digest)
        throw new OneKeyLocalError('Sepolia PQ digest mismatch');
      // Reserve 45 s for device review and signing within the 120 s session.
      if (Date.now() - started >= 75_000) {
        throw new OneKeyLocalError(
          'PQ registration timed out. Start a new session.',
        );
      }
    }
    const signed = await convertDeviceResponse(async () =>
      sdk.evmPQSignTransfer(connectId, deviceId, {
        path: plan.path,
        expectedAddress: hardwareOwner,
        chainId: plan.chainId,
        account: plan.account,
        token: plan.token,
        sessionId: session.sessionId,
        recipient: effectiveRecipient,
        amount: toSDKUintParam(effectiveAmount),
        accountNonce: toSDKUintParam(plan.accountNonce),
        nonce: eoaNonce,
        gasLimit: toSDKUintParam(fees.gasLimit),
        maxGasFee: toSDKUintParam(fees.maxGasFee),
        maxPriorityFee: toSDKUintParam(fees.maxPriorityFee),
      }),
    );
    sessionActive = false;

    if (
      signed.algorithm !== PQ_DEMO_ALGORITHM ||
      signed.owner.toLowerCase() !== hardwareOwner.toLowerCase() ||
      assertPQFixedHexBytes(signed.sessionId, 16, 'signed.sessionId') !==
        assertPQFixedHexBytes(session.sessionId, 16, 'session.sessionId')
    ) {
      throw new OneKeyLocalError('Unexpected PQ signing session');
    }
    const executeData = computePQAccountExecuteData({
      token: plan.token,
      transferData,
      pqSignature: signed.pqSignature,
    });
    const unsignedTx = buildPQUnsignedEip1559Tx({
      chainId: plan.chainId,
      account: plan.account,
      nonce: eoaNonce,
      executeData,
      gasLimit: fees.gasLimit,
      maxFeePerGas: fees.maxGasFee,
      maxPriorityFeePerGas: fees.maxPriorityFee,
    });
    const finalized = finalizePQSignedEip1559Tx({
      unsignedTx,
      expectedOwner: hardwareOwner,
      expectedUnsignedHash: signed.unsignedHash,
      r: signed.r,
      s: signed.s,
      yParity: signed.yParity,
    });

    await simulatePQExecuteCall({
      rpcUrl: plan.rpcUrl,
      chainId: plan.chainId,
      owner: hardwareOwner,
      account: plan.account,
      executeData,
    });

    return {
      rawTx: finalized.rawTx,
      txid: finalized.txid,
      encodedTx: {
        ...encodedTx,
        from: hardwareOwner,
        to: plan.account,
        value: '0',
        data: executeData,
        nonce: eoaNonce,
        gasLimit: fees.gasLimit.toString(),
        maxFeePerGas: fees.maxGasFee.toString(),
        maxPriorityFeePerGas: fees.maxPriorityFee.toString(),
      },
    };
  } catch (error) {
    if (sessionActive) {
      try {
        sdk.cancel(connectId);
      } catch {
        // Ignore cleanup errors and propagate original failure without auto-retry.
      }
    }
    throw error;
  }
}

export async function executeAndBroadcastPQTransfer(params: {
  sdk: CoreApi;
  connectId: string;
  deviceId: string;
  expectedOwnerAddress: string;
  accountPath?: string;
  chainId?: number | string;
  rpcUrl?: string;
  customRpcUrl?: string;
  assetType?: 'erc20' | 'native';
  tokenAddress?: string;
  recipientAddress: string;
  amount: ethers.BigNumberish;
  settings?: Partial<IPQDemoSettingsAtom>;
  deviceCommonParams?: CommonParams;
}): Promise<{
  txid: string;
  rawTx: string;
  accountAddress: string;
  chainId: number;
  rpcUrl: string;
  verifierAddress?: string;
  tokenAddress?: string;
  ownerAddress?: string;
  relayerAddress?: string;
}> {
  const effectiveChainId = normalizePositiveChainId(params.chainId);
  const resolvedConfig = resolvePQDemoConfig(params.settings, {
    chainId: effectiveChainId,
    rpcUrl: params.rpcUrl,
    customRpcUrl: params.customRpcUrl,
    tokenAddress: params.tokenAddress,
  });

  let preparedDeployment: IPQDeploymentPreparedSummary | undefined;
  const signed = await executeEvmPQDualSignTransaction({
    ...params,
    chainId: effectiveChainId,
    rpcUrl: resolvedConfig.rpcUrl,
    isNativeTransfer: params.assetType === 'native',
    encodedTx: {
      from: params.expectedOwnerAddress,
      to: '',
      value: params.assetType === 'native' ? String(params.amount) : '0',
      data: '0x',
    },
    onDeploymentPrepared: (prepared) => {
      preparedDeployment = prepared;
    },
  });

  const provider = await assertPQEvmProvider(
    resolvedConfig.rpcUrl,
    effectiveChainId,
  );
  const txResponse = await provider.sendTransaction(signed.rawTx);
  return {
    txid: txResponse.hash || signed.txid,
    rawTx: signed.rawTx,
    accountAddress: (signed.encodedTx as IEncodedTxEvm).to,
    chainId: effectiveChainId,
    rpcUrl: resolvedConfig.rpcUrl,
    verifierAddress: preparedDeployment?.verifierAddress,
    tokenAddress:
      preparedDeployment?.tokenAddress &&
      preparedDeployment.tokenAddress !== ethers.constants.AddressZero
        ? preparedDeployment.tokenAddress
        : undefined,
    ownerAddress: preparedDeployment?.ownerAddress,
    relayerAddress: preparedDeployment?.relayerAddress,
  };
}

export async function executeAndBroadcastPQERC20Transfer(params: {
  sdk: CoreApi;
  connectId: string;
  deviceId: string;
  expectedOwnerAddress: string;
  accountPath?: string;
  chainId?: number | string;
  rpcUrl?: string;
  customRpcUrl?: string;
  assetType?: 'erc20' | 'native';
  tokenAddress?: string;
  recipientAddress: string;
  amount: ethers.BigNumberish;
  settings?: Partial<IPQDemoSettingsAtom>;
  deviceCommonParams?: CommonParams;
}) {
  return executeAndBroadcastPQTransfer(params);
}
