/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.bulkSendFeeLimit.test.ts

OK-68314: a bulk send contract call was built with no fee limit, so it got the
150 TRX TronWeb gives by default. The limit caps the energy of the whole tx,
which let a USDT batch reach 9 to 15 recipients before it ended on chain in
OUT_OF_ENERGY, rented energy included.
*/
import { TRON_DEFAULT_FEE_LIMIT } from '@onekeyhq/shared/src/consts/chainConsts';

import VaultTron from './Vault';

import type { ITransferInfo } from '../../types';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const accountId = "hd-1--m/44'/195'/0'/0/0";
const networkId = 'tron--0x2b6653dc';
const sender = 'THETLy2eXqwFekgKKVsVCDCFgaZc3iq9c7';
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

type IProxyBody = {
  route: string;
  params: { method: string; params: unknown[] };
}[];

function makeVault({
  estimateFee,
  energyPrice = jest.fn().mockResolvedValue('0x64'),
}: {
  estimateFee: jest.Mock;
  energyPrice?: jest.Mock<Promise<string>, []>;
}) {
  const builds: { options: Record<string, unknown>; method: string }[] = [];
  const sendProxyRequest = jest.fn(async ({ body }: { body: IProxyBody }) => {
    const [{ route, params }] = body;
    if (route === 'rpc') {
      return [await energyPrice()];
    }
    if (params.method === 'transactionBuilder.triggerSmartContract') {
      const options = params.params[2] as Record<string, unknown>;
      builds.push({ options, method: params.params[1] as string });
      return [
        {
          result: { result: true },
          transaction: {
            txID: `tx-${builds.length}`,
            raw_data: {
              fee_limit: options.feeLimit ?? TRON_DEFAULT_FEE_LIMIT,
            },
          },
        },
      ];
    }
    // transactionBuilder.extendExpiration hands the tx back
    return [params.params[0]];
  });
  const vault = Object.assign(Object.create(VaultTron.prototype) as VaultTron, {
    accountId,
    networkId,
    backgroundApi: { serviceAccountProfile: { sendProxyRequest } },
    getNetwork: jest.fn().mockResolvedValue({ isTestnet: false, decimals: 6 }),
    estimateFee,
  });
  return { vault, builds, energyPrice };
}

const estimateOf = (requiredEnergy: number) =>
  jest.fn().mockResolvedValue({
    data: { data: { feeTron: [{ requiredEnergy }] } },
  });

const usdtTransfers = (count: number): ITransferInfo[] =>
  Array.from({ length: count }, () => ({
    from: sender,
    to: USDT,
    amount: '1',
    tokenInfo: {
      address: USDT,
      decimals: 6,
      isNative: false,
      name: 'Tether USD',
      symbol: 'USDT',
    },
  })) as unknown as ITransferInfo[];

const feeLimitOf = async (
  vault: VaultTron,
  transfersInfo: ITransferInfo[],
): Promise<unknown> =>
  (await vault._buildEncodedTxFromBatchTransfer(transfersInfo)).raw_data
    .fee_limit;

describe('VaultTron bulk send fee limit', () => {
  it('builds a batch that fits the default limit once', async () => {
    // 2 USDT recipients measured on chain
    const { vault, builds } = makeVault({ estimateFee: estimateOf(343_252) });

    await expect(feeLimitOf(vault, usdtTransfers(2))).resolves.toBe(
      TRON_DEFAULT_FEE_LIMIT,
    );
    expect(builds).toHaveLength(1);
  });

  it('builds a larger batch again with the limit its energy needs', async () => {
    // 30 USDT recipients holding none: 4,787,806 energy against the 1.5M
    // energy 150 TRX buys
    const estimateFee = estimateOf(4_787_806);
    const { vault, builds } = makeVault({ estimateFee });

    await expect(feeLimitOf(vault, usdtTransfers(30))).resolves.toBe(
      574_536_720,
    );
    expect(builds.map(({ options }) => options)).toEqual([
      {},
      { feeLimit: 574_536_720 },
    ]);
    // The simulation runs for this account on the tx as first built
    expect(estimateFee).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId,
        networkId,
        accountAddress: sender,
        encodedTx: expect.objectContaining({ txID: 'tx-1' }),
      }),
    );
  });

  it('assumes the costliest known transfer while the call cannot be simulated', async () => {
    // The approval the call spends is signed right before it, so the
    // simulation reverts and the estimate fails
    const { vault } = makeVault({
      estimateFee: jest.fn().mockRejectedValue(new Error('congested')),
    });

    // (30,000 + 160,000 * 30) * 1.2 * 100 sun
    await expect(feeLimitOf(vault, usdtTransfers(30))).resolves.toBe(
      579_600_000,
    );
  });

  it('prices the energy as the node does', async () => {
    const { vault } = makeVault({
      estimateFee: estimateOf(4_787_806),
      energyPrice: jest.fn().mockResolvedValue('0xd2'),
    });

    await expect(feeLimitOf(vault, usdtTransfers(30))).resolves.toBe(
      1_206_527_112,
    );
  });

  it('shares one energy price lookup between the txs of a list', async () => {
    const { vault, energyPrice } = makeVault({
      estimateFee: estimateOf(4_787_806),
    });

    await Promise.all([
      feeLimitOf(vault, usdtTransfers(30)),
      feeLimitOf(vault, usdtTransfers(30)),
    ]);
    expect(energyPrice).toHaveBeenCalledTimes(1);
  });

  it('falls back to the known energy price and asks again for the next tx', async () => {
    const energyPrice = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue('0xd2');
    const { vault } = makeVault({
      estimateFee: estimateOf(4_787_806),
      energyPrice,
    });
    const consoleError = jest.spyOn(console, 'error').mockImplementation();

    await expect(feeLimitOf(vault, usdtTransfers(30))).resolves.toBe(
      574_536_720,
    );
    await expect(feeLimitOf(vault, usdtTransfers(30))).resolves.toBe(
      1_206_527_112,
    );
    expect(energyPrice).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });

  it('keeps the TRX a native batch sends next to its fee limit', async () => {
    const { vault, builds } = makeVault({ estimateFee: estimateOf(2_000_000) });
    const transfersInfo = Array.from({ length: 58 }, () => ({
      from: sender,
      to: USDT,
      amount: '1',
      tokenInfo: { address: '', decimals: 6, isNative: true, symbol: 'TRX' },
    })) as unknown as ITransferInfo[];

    await expect(feeLimitOf(vault, transfersInfo)).resolves.toBe(240_000_000);
    expect(builds).toEqual([
      {
        method: 'sendTRXSameAmount(address[],uint256)',
        options: { callValue: '58000000' },
      },
      {
        method: 'sendTRXSameAmount(address[],uint256)',
        options: { callValue: '58000000', feeLimit: 240_000_000 },
      },
    ]);
  });
});
