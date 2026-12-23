/* oxlint-disable @cspell/spellchecker */
import axios from 'axios';

import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  PQ_DEMO_ACCOUNT_NONCE,
  PQ_DEMO_ALGORITHM,
  PQ_DEMO_AMOUNT,
  PQ_DEMO_CHAIN_ID,
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_DEFAULT_RPC_URL,
  PQ_DEMO_GAS_LIMIT,
  PQ_DEMO_MAX_FEE_PER_GAS,
  PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
  PQ_DEMO_PATH,
  PQ_DEMO_PUBLIC_KEY_BYTES,
  assertPQAddress,
  assertPQFixedHexBytes,
  buildPQUnsignedEip1559Tx,
  computePQAccountExecuteData,
  computePQTokenTransferData,
  finalizePQSignedEip1559Tx,
  predictCreateAddress,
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
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { convertDeviceResponse } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';

import {
  type IPQDemoSettingsAtom,
  PQ_DEMO_SETTINGS_DEFAULT,
} from '../../states/jotai/atoms/hardware';

import type { CommonParams, CoreApi } from '@onekeyfe/hd-core';

const MIN_OWNER_ETH_BALANCE = ethers.utils.parseEther('0.01');
const TOP_UP_OWNER_ETH_AMOUNT = ethers.utils.parseEther('0.5');
const REQUIRED_MAX_TX_FEE = ethers.BigNumber.from(PQ_DEMO_GAS_LIMIT).mul(
  PQ_DEMO_MAX_FEE_PER_GAS,
);
const DEFAULT_MINT_MUSDC_AMOUNT = 10_000_000; // 10 mUSDC (6 decimals)

const cachedVerifiersByRpc = new Map<string, string>();

type IPQLeanAccountContract = ethers.Contract & {
  owner: () => Promise<string>;
  verifier: () => Promise<string>;
  publicKey: () => Promise<string>;
  nonce: () => Promise<ethers.BigNumber>;
};

type IPQMockUsdcContract = ethers.Contract & {
  balanceOf: (account: string) => Promise<ethers.BigNumber>;
  mint: (
    to: string,
    amount: ethers.BigNumberish,
    overrides?: ethers.Overrides,
  ) => Promise<ethers.ContractTransaction>;
};

export type IPQDevnetPreparedPlan = {
  rpcUrl: string;
  owner: string;
  verifier: string;
  token: string;
  account: string;
  deployerAddress: string;
  expectedBaseNonce: number;
  shouldDeployToken: boolean;
  shouldDeployAccount: boolean;
  externalDeployerUrl?: string;
};

export type IPQDevnetPreparedEnvStatus = {
  rpcUrl: string;
  chainId: number;
  deployerAddress: string;
  verifier: string;
  token: string;
  ownerAddress?: string;
  ownerEthBalanceWei?: string;
};

export function createPQJsonRpcProvider(rpcUrl: string) {
  return new ethers.providers.JsonRpcProvider({ url: rpcUrl });
}

export function resolvePQDemoConfig(settings?: Partial<IPQDemoSettingsAtom>) {
  const rpcUrl = (settings?.rpcUrl ?? PQ_DEMO_SETTINGS_DEFAULT.rpcUrl).trim();
  const deployerPrivateKey = (
    settings?.deployerPrivateKey ?? PQ_DEMO_SETTINGS_DEFAULT.deployerPrivateKey
  ).trim();
  return {
    rpcUrl: rpcUrl || PQ_DEMO_DEFAULT_RPC_URL,
    deployerPrivateKey:
      deployerPrivateKey || PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
    verifierOverride: (settings?.verifierAddress ?? '').trim(),
    tokenOverride: (settings?.tokenAddress ?? '').trim(),
    accountOverride: (settings?.accountAddress ?? '').trim(),
    externalDeployerUrl: (settings?.externalDeployerUrl ?? '')
      .trim()
      .replace(/\/+$/, ''),
  };
}

export function assertPQDistinctNonZeroAddresses(
  owner: string,
  account: string,
  token: string,
): { owner: string; account: string; token: string } {
  const normOwner = assertPQAddress(owner, 'owner');
  const normAccount = assertPQAddress(account, 'account');
  const normToken = assertPQAddress(token, 'token');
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

export async function assertDevnet31337Provider(rpcUrl: string) {
  const provider = createPQJsonRpcProvider(rpcUrl);
  let network: ethers.providers.Network;
  try {
    network = await provider.getNetwork();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new OneKeyLocalError(
      `Failed to connect to local Devnet 31337 RPC (${rpcUrl}): ${msg}`,
    );
  }
  if (network.chainId !== PQ_DEMO_CHAIN_ID) {
    throw new OneKeyLocalError(
      `Devnet RPC ${rpcUrl} returned chainId ${network.chainId}, expected ${PQ_DEMO_CHAIN_ID}`,
    );
  }
  return provider;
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

async function ensureLeanSphincsVerifier({
  provider,
  deployer,
  rpcUrl,
  verifierOverride,
}: {
  provider: ethers.providers.JsonRpcProvider;
  deployer: ethers.Wallet;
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

  const cached = cachedVerifiersByRpc.get(rpcUrl);
  if (cached && (await verifyLeanSphincsAt(provider, cached))) {
    return cached;
  }

  const tx = await deployer.sendTransaction({
    data: PQ_DEMO_LEANSPHINCS_INITCODE,
    gasLimit: 3_000_000,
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
  cachedVerifiersByRpc.set(rpcUrl, deployed);
  return deployed;
}

async function ensureOwnerGasBalance({
  provider,
  deployer,
  owner,
}: {
  provider: ethers.providers.JsonRpcProvider;
  deployer: ethers.Wallet;
  owner: string;
}) {
  const balance = await provider.getBalance(owner);
  if (balance.gte(MIN_OWNER_ETH_BALANCE)) {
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

export async function prepareDevnetEnvironment({
  settings,
  ownerAddress,
}: {
  settings?: Partial<IPQDemoSettingsAtom>;
  ownerAddress?: string;
}): Promise<IPQDevnetPreparedEnvStatus> {
  const config = resolvePQDemoConfig(settings);
  const provider = await assertDevnet31337Provider(config.rpcUrl);
  const deployer = new ethers.Wallet(config.deployerPrivateKey, provider);

  const verifier = await ensureLeanSphincsVerifier({
    provider,
    deployer,
    rpcUrl: config.rpcUrl,
    verifierOverride: config.verifierOverride,
  });

  let token = config.tokenOverride
    ? assertPQAddress(config.tokenOverride, 'tokenAddress')
    : '';
  if (token) {
    const tokenCode = await provider.getCode(token);
    if (!tokenCode || tokenCode === '0x') {
      throw new OneKeyLocalError(
        `Configured mUSDC token ${token} has no contract code on devnet 31337`,
      );
    }
  } else {
    const factory = new ethers.ContractFactory(
      PQ_DEMO_MOCK_USDC_ABI,
      PQ_DEMO_MOCK_USDC_BYTECODE,
      deployer,
    );
    const contract = await factory.deploy();
    await contract.deployed();
    token = ethers.utils.getAddress(contract.address);
  }

  let ownerBalanceWei: string | undefined;
  if (ownerAddress) {
    const normalizedOwner = assertPQAddress(ownerAddress, 'ownerAddress');
    const bal = await ensureOwnerGasBalance({
      provider,
      deployer,
      owner: normalizedOwner,
    });
    ownerBalanceWei = bal.toString();
  }

  return {
    rpcUrl: config.rpcUrl,
    chainId: PQ_DEMO_CHAIN_ID,
    deployerAddress: deployer.address,
    verifier,
    token,
    ownerAddress,
    ownerEthBalanceWei: ownerBalanceWei,
  };
}

export async function preparePQDeploymentPlan({
  settings,
  owner,
}: {
  settings?: Partial<IPQDemoSettingsAtom>;
  owner: string;
}): Promise<IPQDevnetPreparedPlan> {
  const config = resolvePQDemoConfig(settings);
  const normOwner = assertPQAddress(owner, 'owner');
  const provider = await assertDevnet31337Provider(config.rpcUrl);

  if (config.externalDeployerUrl) {
    let account = config.accountOverride;
    let token = config.tokenOverride;
    let verifier = config.verifierOverride;

    if (!account || !token) {
      const resp = await axios.post<{
        account?: string;
        token?: string;
        verifier?: string;
      }>(`${config.externalDeployerUrl}/prepare`, {
        owner: normOwner,
        chainId: PQ_DEMO_CHAIN_ID,
        rpcUrl: config.rpcUrl,
      });
      account = account || resp.data?.account || '';
      token = token || resp.data?.token || '';
      verifier = verifier || resp.data?.verifier || '';
    }

    const checked = assertPQDistinctNonZeroAddresses(normOwner, account, token);
    return {
      rpcUrl: config.rpcUrl,
      owner: checked.owner,
      verifier: verifier ? assertPQAddress(verifier, 'verifier') : '',
      token: checked.token,
      account: checked.account,
      deployerAddress: '',
      expectedBaseNonce: 0,
      shouldDeployToken: false,
      shouldDeployAccount: false,
      externalDeployerUrl: config.externalDeployerUrl,
    };
  }

  const deployer = new ethers.Wallet(config.deployerPrivateKey, provider);
  await ensureOwnerGasBalance({
    provider,
    deployer,
    owner: normOwner,
  });

  const verifier = await ensureLeanSphincsVerifier({
    provider,
    deployer,
    rpcUrl: config.rpcUrl,
    verifierOverride: config.verifierOverride,
  });

  const expectedBaseNonce = await provider.getTransactionCount(
    deployer.address,
    'pending',
  );
  let nextNonce = expectedBaseNonce;

  let token: string;
  let shouldDeployToken = true;
  if (config.tokenOverride) {
    token = assertPQAddress(config.tokenOverride, 'tokenAddress');
    const tokenCode = await provider.getCode(token);
    if (!tokenCode || tokenCode === '0x') {
      throw new OneKeyLocalError(
        `Configured mUSDC token ${token} is not deployed at chainId ${PQ_DEMO_CHAIN_ID}`,
      );
    }
    shouldDeployToken = false;
  } else {
    token = predictCreateAddress(deployer.address, nextNonce);
    nextNonce += 1;
  }

  let account: string;
  let shouldDeployAccount = true;
  if (config.accountOverride) {
    account = assertPQAddress(config.accountOverride, 'accountAddress');
    const accountCode = await provider.getCode(account);
    if (accountCode && accountCode !== '0x') {
      shouldDeployAccount = false;
    } else {
      throw new OneKeyLocalError(
        `Configured LeanAccount override ${account} has no deployed contract code (leave blank for automatic per-session deployment)`,
      );
    }
  } else {
    account = predictCreateAddress(deployer.address, nextNonce);
  }

  const checked = assertPQDistinctNonZeroAddresses(normOwner, account, token);
  return {
    rpcUrl: config.rpcUrl,
    owner: checked.owner,
    verifier,
    token: checked.token,
    account: checked.account,
    deployerAddress: deployer.address,
    expectedBaseNonce,
    shouldDeployToken,
    shouldDeployAccount,
  };
}

export async function verifyOnChainPQDeployment({
  provider,
  owner,
  verifier,
  account,
  token,
  expectedPublicKey,
}: {
  provider: ethers.providers.JsonRpcProvider;
  owner: string;
  verifier?: string;
  account: string;
  token: string;
  expectedPublicKey: string;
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
  const tokenCode = await provider.getCode(token);
  if (!tokenCode || tokenCode === '0x') {
    throw new OneKeyLocalError(`MockUSDC ${token} has no deployed code`);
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
  if (!onchainNonce.eq(PQ_DEMO_ACCOUNT_NONCE)) {
    throw new OneKeyLocalError(
      `LeanAccount nonce must be ${PQ_DEMO_ACCOUNT_NONCE}, got ${onchainNonce.toString()}`,
    );
  }

  const usdc = new ethers.Contract(
    token,
    PQ_DEMO_MOCK_USDC_ABI,
    provider,
  ) as IPQMockUsdcContract;
  const tokenBalance = await usdc.balanceOf(account);
  if (tokenBalance.lt(PQ_DEMO_AMOUNT)) {
    throw new OneKeyLocalError(
      `LeanAccount ${account} mUSDC balance ${tokenBalance.toString()} is below ${PQ_DEMO_AMOUNT}`,
    );
  }

  const ownerBalance = await provider.getBalance(owner);
  if (ownerBalance.lt(REQUIRED_MAX_TX_FEE)) {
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
}: {
  plan: IPQDevnetPreparedPlan;
  settings?: Partial<IPQDemoSettingsAtom>;
  sessionId: string;
  publicKey: string;
}): Promise<{ eoaNonce: number }> {
  const normPk = assertPQFixedHexBytes(
    publicKey,
    PQ_DEMO_PUBLIC_KEY_BYTES,
    'publicKey',
  );
  const config = resolvePQDemoConfig(settings);
  const provider = await assertDevnet31337Provider(plan.rpcUrl);

  if (plan.externalDeployerUrl) {
    await axios.post(`${plan.externalDeployerUrl}/deploy`, {
      owner: plan.owner,
      publicKey: normPk,
      account: plan.account,
      token: plan.token,
      verifier: plan.verifier || undefined,
      sessionId,
      chainId: PQ_DEMO_CHAIN_ID,
      rpcUrl: plan.rpcUrl,
    });
    const eoaNonce = await verifyOnChainPQDeployment({
      provider,
      owner: plan.owner,
      verifier: plan.verifier || undefined,
      account: plan.account,
      token: plan.token,
      expectedPublicKey: normPk,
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
      `Devnet deployer nonce changed between CreateSession and deploy (${plan.expectedBaseNonce} -> ${nextNonce}); aborting before signing`,
    );
  }

  if (plan.shouldDeployToken) {
    const usdcFactory = new ethers.ContractFactory(
      PQ_DEMO_MOCK_USDC_ABI,
      PQ_DEMO_MOCK_USDC_BYTECODE,
      deployer,
    );
    const usdc = await usdcFactory.deploy({
      nonce: nextNonce,
      gasLimit: 1_500_000,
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
    const account = await accountFactory.deploy(
      plan.owner,
      plan.verifier,
      normPk,
      { nonce: nextNonce, gasLimit: 2_500_000 },
    );
    await account.deployed();
    nextNonce += 1;
    if (account.address.toLowerCase() !== plan.account.toLowerCase()) {
      throw new OneKeyLocalError(
        `LeanAccount deployed at ${account.address}, expected predicted ${plan.account}`,
      );
    }
  }

  const usdc = new ethers.Contract(
    plan.token,
    PQ_DEMO_MOCK_USDC_ABI,
    deployer,
  ) as IPQMockUsdcContract;
  const currentBalance = await usdc.balanceOf(plan.account);
  if (currentBalance.lt(PQ_DEMO_AMOUNT)) {
    const mintTx = await usdc.mint(plan.account, DEFAULT_MINT_MUSDC_AMOUNT, {
      nonce: nextNonce,
      gasLimit: 200_000,
    });
    await mintTx.wait(1);
  }

  const eoaNonce = await verifyOnChainPQDeployment({
    provider,
    owner: plan.owner,
    verifier: plan.verifier,
    account: plan.account,
    token: plan.token,
    expectedPublicKey: normPk,
  });

  return { eoaNonce };
}

export async function simulatePQExecuteCall({
  rpcUrl,
  owner,
  account,
  executeData,
}: {
  rpcUrl: string;
  owner: string;
  account: string;
  executeData: string;
}): Promise<void> {
  const provider = await assertDevnet31337Provider(rpcUrl);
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
      `PQ transfer pre-broadcast simulation failed on devnet: ${msg}`,
    );
  }
}

export async function executeEvmPQDualSignTransaction({
  sdk,
  connectId,
  deviceId,
  expectedOwnerAddress,
  encodedTx,
  settings,
  deviceCommonParams,
}: {
  sdk: CoreApi;
  connectId: string;
  deviceId: string;
  expectedOwnerAddress: string;
  encodedTx: IEncodedTxEvm;
  settings?: Partial<IPQDemoSettingsAtom>;
  deviceCommonParams?: CommonParams;
}): Promise<ISignedTxPro> {
  const expectedOwner = assertPQAddress(expectedOwnerAddress, 'owner');

  const derivedAddressResult = await convertDeviceResponse(async () =>
    sdk.evmGetAddress(connectId, deviceId, {
      path: PQ_DEMO_PATH,
      chainId: PQ_DEMO_CHAIN_ID,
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
      `Hardware account #0 address (${hardwareOwner}) does not match active account (${expectedOwner})`,
    );
  }

  const plan = await preparePQDeploymentPlan({
    settings,
    owner: hardwareOwner,
  });

  const session = await convertDeviceResponse(async () =>
    sdk.evmPQCreateSession(connectId, deviceId, {
      path: PQ_DEMO_PATH,
      expectedAddress: hardwareOwner,
      chainId: PQ_DEMO_CHAIN_ID,
      account: plan.account,
      token: plan.token,
      ...deviceCommonParams,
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
    });

    const signed = await convertDeviceResponse(async () =>
      sdk.evmPQSignTransfer(connectId, deviceId, {
        path: PQ_DEMO_PATH,
        expectedAddress: hardwareOwner,
        chainId: PQ_DEMO_CHAIN_ID,
        account: plan.account,
        token: plan.token,
        sessionId: session.sessionId,
        recipient: hardwareOwner,
        amount: PQ_DEMO_AMOUNT,
        accountNonce: PQ_DEMO_ACCOUNT_NONCE,
        nonce: eoaNonce,
        gasLimit: PQ_DEMO_GAS_LIMIT,
        maxGasFee: PQ_DEMO_MAX_FEE_PER_GAS,
        maxPriorityFee: PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS,
      }),
    );
    sessionActive = false;

    const transferData = computePQTokenTransferData({
      recipient: hardwareOwner,
      amount: PQ_DEMO_AMOUNT,
    });
    const executeData = computePQAccountExecuteData({
      token: plan.token,
      transferData,
      pqSignature: signed.pqSignature,
    });
    const unsignedTx = buildPQUnsignedEip1559Tx({
      account: plan.account,
      nonce: eoaNonce,
      executeData,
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
        gasLimit: String(PQ_DEMO_GAS_LIMIT),
        maxFeePerGas: String(PQ_DEMO_MAX_FEE_PER_GAS),
        maxPriorityFeePerGas: String(PQ_DEMO_MAX_PRIORITY_FEE_PER_GAS),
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
