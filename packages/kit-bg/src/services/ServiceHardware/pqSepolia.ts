/* oxlint-disable @cspell/spellchecker */
import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  assertPQAddress,
  computePQTokenTransferData,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import {
  PQ_DEMO_LEAN_ACCOUNT_ABI,
  PQ_DEMO_LEAN_ACCOUNT_BYTECODE,
  PQ_DEMO_MOCK_USDC_ABI,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemoArtifacts';
import {
  PQ_MUSDC_LIMIT,
  PQ_SEPOLIA_CHAIN_ID,
  PQ_SEPOLIA_NETWORK_ID,
  getPqDemoPresetDeployment,
  resolvePQHardwarePath,
} from '@onekeyhq/shared/src/config/pqDemo';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { convertDeviceResponse } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';

import { createMapStore } from '../../dbs/simple/mapStore/createMapStore';

import {
  assertPQEvmProvider,
  executeEvmPQDualSignTransaction,
  prepareSepoliaPQAccount,
  resolveLivePQFees,
} from './pqDevnetManager';

import type { ITransferInfo } from '../../vaults/types';
import type { CommonParams, CoreApi } from '@onekeyfe/hd-core';

type IDevice = {
  sdk: CoreApi;
  connectId: string;
  deviceId: string;
  deviceCommonParams: CommonParams;
};

export type IPQAccountRequest = {
  accountId: string;
  networkId: string;
  action: 'read' | 'create';
};

type ISigner = NonNullable<ITransferInfo['pqSigner']>;
export const PQ_DUAL_GAS = '700000';

export async function quoteSepoliaGas() {
  const fees = await resolveLivePQFees({
    chainId: PQ_SEPOLIA_CHAIN_ID,
    rpcUrl: deployment().rpc,
    encodedTx: { gasLimit: PQ_DUAL_GAS },
  });
  return {
    maxFeePerGas: fees.maxGasFee.toString(),
    maxPriorityFeePerGas: fees.maxPriorityFee.toString(),
  };
}

type IPayment = {
  hash: string;
  recipient: string;
  units: string;
  submittedAt: number;
};

type IRecord = {
  owner: string;
  account: string;
  payments: IPayment[];
};

const accounts = createMapStore<IRecord>({ namespace: 'pq-sepolia' });
const busy = new Set<string>();
const chainId = PQ_SEPOLIA_CHAIN_ID;
const tokenApi = new ethers.utils.Interface(PQ_DEMO_MOCK_USDC_ABI);
const accountApi = new ethers.utils.Interface(PQ_DEMO_LEAN_ACCOUNT_ABI);

function deployment() {
  const preset = getPqDemoPresetDeployment(chainId);
  if (
    !preset?.rpcUrl ||
    !preset.verifierAddress ||
    !preset.relayerAddress ||
    !preset.externalDeployerUrl ||
    !preset.tokenAddress
  ) {
    throw new OneKeyLocalError('Missing Sepolia test deployment');
  }
  return {
    token: preset.tokenAddress,
    rpc: preset.rpcUrl,
    verifier: preset.verifierAddress,
    relayer: preset.relayerAddress,
  };
}

export function sepoliaSignerPath(path: string) {
  const derived = resolvePQHardwarePath(chainId, path, 'legacy_transfer');
  if (!path || !/^m\/44'\/1'\/\d+'\/0\/\d+$/.test(derived)) {
    throw new OneKeyLocalError('Select a standard Pro 2 EVM account');
  }
  return derived;
}

export function parseSepoliaPayment(
  amount: string,
  address: string,
  account: string,
) {
  const recipient = assertPQAddress(address.trim(), 'recipient');
  if (
    [account, deployment().token].some(
      (a) => a.toLowerCase() === recipient.toLowerCase(),
    )
  ) {
    throw new OneKeyLocalError('Choose a different recipient');
  }
  if (!/^\d{1,2}(\.\d{1,6})?$/.test(amount)) {
    throw new OneKeyLocalError('Enter mUSDC with up to six decimal places');
  }
  const units = ethers.utils.parseUnits(amount, 6);
  if (units.isZero() || units.gt(ethers.utils.parseUnits(PQ_MUSDC_LIMIT, 6))) {
    throw new OneKeyLocalError('Enter more than 0 and at most 10 mUSDC');
  }
  return { recipient, units: units.toString() };
}

// Only submitted transactions can be labeled as dual-signed. A matching transfer
// log from the pinned token and a successful execution by the owner are required.
export function paymentStatus(
  record: Pick<IRecord, 'account' | 'owner'>,
  payment: Omit<IPayment, 'submittedAt'>,
  receipt: ethers.providers.TransactionReceipt | null,
) {
  if (!receipt) return 'pending';
  if (receipt.status === 0) return 'failed';
  const topic = (address: string) =>
    ethers.utils.hexZeroPad(address, 32).toLowerCase();
  const matches =
    receipt.status === 1 &&
    receipt.transactionHash.toLowerCase() === payment.hash.toLowerCase() &&
    receipt.from.toLowerCase() === record.owner.toLowerCase() &&
    receipt.to?.toLowerCase() === record.account.toLowerCase() &&
    receipt.logs.some(
      (log) =>
        !log.removed &&
        log.address.toLowerCase() === deployment().token.toLowerCase() &&
        log.topics.length === 3 &&
        log.topics[0] ===
          ethers.utils.id('Transfer(address,address,uint256)') &&
        log.topics[1]?.toLowerCase() === topic(record.account) &&
        log.topics[2]?.toLowerCase() === topic(payment.recipient) &&
        log.data.toLowerCase() ===
          ethers.utils.hexZeroPad(
            ethers.BigNumber.from(payment.units).toHexString(),
            32,
          ),
    );
  return matches ? 'verified' : 'unknown';
}

async function balances(
  record: IRecord,
  provider: ethers.providers.JsonRpcProvider,
) {
  const { owner, account } = record;
  const { token, verifier, relayer } = deployment();
  // Simulate the known constructor to obtain the runtime with the correct
  // immutable owner/verifier. An arbitrary contract can spoof the getters.
  const factory = new ethers.ContractFactory(
    accountApi,
    PQ_DEMO_LEAN_ACCOUNT_BYTECODE,
  );
  const [{ balance }, expected, code, rawBalance, gas] = await Promise.all([
    prepareSepoliaPQAccount({ owner, accountAddress: account }),
    provider.call(factory.getDeployTransaction(owner, verifier, relayer, '0x')),
    provider.getCode(account),
    provider.call({
      to: token,
      data: tokenApi.encodeFunctionData('balanceOf', [account]),
    }),
    provider.getBalance(owner),
  ]);
  if (code === '0x' || code !== expected) {
    throw new OneKeyLocalError('Unexpected Sepolia account code');
  }
  return {
    eth: ethers.utils.formatEther(balance),
    gas: ethers.utils.formatEther(gas),
    musdc: ethers.utils.formatUnits(rawBalance, 6),
  };
}

async function signPayment(
  signer: ISigner,
  device: IDevice,
  path: string,
  record: IRecord,
  payment: Pick<IPayment, 'recipient' | 'units'>,
  provider: ethers.providers.JsonRpcProvider,
) {
  const { token, rpc } = deployment();
  const { owner, account } = record;
  const { recipient, units } = payment;
  const signed = await executeEvmPQDualSignTransaction({
    ...device,
    expectedOwnerAddress: owner,
    accountPath: path,
    chainId,
    rpcUrl: rpc,
    recipientAddress: recipient,
    amount: units,
    tokenAddress: token,
    encodedTx: {
      from: owner,
      to: token,
      value: '0',
      data: computePQTokenTransferData({ recipient, amount: units }),
      gasLimit: PQ_DUAL_GAS,
      maxFeePerGas: signer.maxFeePerGas,
      maxPriorityFeePerGas: signer.maxPriorityFeePerGas,
    },
    settings: {
      protocolMode: 'legacy_transfer',
      deploymentsByChainId: {
        [chainId]: { accountAddress: account, ownerAddress: owner },
      },
    },
  });
  const tx = ethers.utils.parseTransaction(signed.rawTx);
  if (
    tx.type !== 2 ||
    tx.from !== owner ||
    tx.to !== account ||
    tx.chainId !== chainId ||
    !tx.value.isZero() ||
    !tx.gasLimit.eq(PQ_DUAL_GAS) ||
    !tx.maxFeePerGas?.eq(signer.maxFeePerGas) ||
    !tx.maxPriorityFeePerGas?.eq(signer.maxPriorityFeePerGas) ||
    tx.hash !== signed.txid ||
    !tx.hash
  ) {
    throw new OneKeyLocalError('Unexpected Sepolia transaction');
  }
  const estimated = await provider.estimateGas({
    from: owner,
    to: account,
    data: tx.data,
  });
  if (estimated.gt(tx.gasLimit))
    throw new OneKeyLocalError('Sepolia gas limit exceeded');
  return signed;
}

async function withAccount<T>(
  request: Pick<IPQAccountRequest, 'accountId' | 'networkId'>,
  mode: 'read' | 'create' | 'sign',
  source: { path: string; address: string },
  run: (key: string, path: string) => Promise<T>,
) {
  if (request.networkId !== PQ_SEPOLIA_NETWORK_ID) {
    throw new OneKeyLocalError('Ethereum Sepolia only');
  }
  const path = sepoliaSignerPath(source.path);
  const key = [request.accountId, source.address.toLowerCase(), path].join(':');
  // Reading a balance must not block the user from opening Preview.
  if (mode === 'read') return run(key, path);
  if (busy.has(key))
    throw new OneKeyLocalError('A Sepolia action is in progress');
  busy.add(key);
  try {
    return await run(key, path);
  } finally {
    busy.delete(key);
  }
}

export async function signSepoliaTransfer(
  request: Omit<IPQAccountRequest, 'action'> & {
    account: string;
    recipient: string;
    amount: string;
    units: string;
    signer: ISigner;
  },
  source: { path: string; address: string },
  getDevice: () => Promise<IDevice>,
) {
  return withAccount(request, 'sign', source, async (key, path) => {
    const record = await accounts.get(key);
    const { signer } = request;
    if (
      !record ||
      record.account !== request.account ||
      record.owner !== signer.address
    ) {
      throw new OneKeyLocalError('Account changed');
    }
    const payment = parseSepoliaPayment(
      request.amount,
      request.recipient,
      record.account,
    );
    if (payment.units !== request.units)
      throw new OneKeyLocalError('Sepolia amount changed');
    const maxFee = ethers.BigNumber.from(signer.maxFeePerGas);
    const priority = ethers.BigNumber.from(signer.maxPriorityFeePerGas);
    if (priority.lte(0) || maxFee.lt(priority))
      throw new OneKeyLocalError('Invalid Sepolia gas quote');
    const provider = await assertPQEvmProvider(deployment().rpc, chainId);
    const values = await balances(record, provider);
    if (ethers.utils.parseUnits(values.musdc, 6).lt(payment.units)) {
      throw new OneKeyLocalError('Insufficient test mUSDC');
    }
    const signed = await signPayment(
      signer,
      await getDevice(),
      path,
      record,
      payment,
      provider,
    );
    // Save the hash for receipt lookup. Only the standard Send flow broadcasts.
    record.payments = [
      { hash: signed.txid, submittedAt: Date.now(), ...payment },
      ...record.payments,
    ].slice(0, 10);
    await accounts.set(key, record);
    return signed;
  });
}

export async function sepoliaAccount(
  request: IPQAccountRequest,
  source: { path: string; address: string },
  getDevice: () => Promise<IDevice>,
) {
  return withAccount(request, request.action, source, async (key, path) => {
    let record = await accounts.get(key);
    if (!record && request.action === 'create') {
      const { sdk, connectId, deviceId, deviceCommonParams } =
        await getDevice();
      const result = await convertDeviceResponse(async () =>
        sdk.evmGetAddress(connectId, deviceId, {
          ...deviceCommonParams,
          chainId,
          path,
          showOnOneKey: true,
        }),
      );
      const owner = assertPQAddress(result.address, 'Sepolia signer');
      const { account } = await prepareSepoliaPQAccount({ owner });
      record = { owner, account, payments: [] };
      await accounts.set(key, record);
    }
    if (!record) {
      if (request.action !== 'read')
        throw new OneKeyLocalError('Create a test account first');
      return null;
    }
    const provider = await assertPQEvmProvider(deployment().rpc, chainId);
    const values = await balances(record, provider);
    const { account, owner } = record;
    const history = await Promise.all(
      record.payments.map(async (payment) => {
        const receipt = await provider
          .getTransactionReceipt(payment.hash)
          .catch(() => undefined);
        const expired = !receipt && Date.now() - payment.submittedAt > 180_000;
        return {
          ...payment,
          amount: ethers.utils.formatUnits(payment.units, 6),
          status:
            receipt === undefined || expired
              ? 'unknown'
              : paymentStatus({ account, owner }, payment, receipt),
          block: receipt?.blockNumber,
          gasUsed: receipt?.gasUsed.toString(),
        };
      }),
    );
    return { account, owner, path, ...values, history };
  });
}
