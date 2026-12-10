/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.bulkSendFeeLimit.test.ts

OK-68314: a bulk send contract call was built with no fee limit, so it got the
150 TRX TronWeb gives by default. The limit caps the energy of the whole tx,
which let a USDT batch reach 9 to 15 recipients before it ended on chain in
OUT_OF_ENERGY, rented energy included.
*/
import TronWeb from 'tronweb';

import { TRON_DEFAULT_FEE_LIMIT } from '@onekeyhq/shared/src/consts/chainConsts';

import { encodeTronContractCallData } from './bulkSendUtils';
import VaultTron from './Vault';

import type { ITransferInfo } from '../../types';
import type { Types } from 'tronweb';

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

// A tx as a node hands it out: its raw_data_hex and txID follow its fields
function makeNodeTx({
  type,
  value,
  feeLimit,
}: {
  type: 'TriggerSmartContract' | 'TransferContract';
  value: Record<string, unknown>;
  feeLimit?: number;
}): Types.Transaction {
  const transaction = {
    visible: false,
    raw_data: {
      ref_block_bytes: '876b',
      ref_block_hash: '9da843b197f44c6c',
      expiration: 1_796_199_918_000,
      timestamp: 1_796_199_258_952,
      ...(feeLimit ? { fee_limit: feeLimit } : null),
      contract: [
        {
          type,
          parameter: {
            type_url: `type.googleapis.com/protocol.${type}`,
            value,
          },
        },
      ],
    },
  } as unknown as Types.Transaction;
  const pb = TronWeb.utils.transaction.txJsonToPb(transaction);
  transaction.raw_data_hex = TronWeb.utils.transaction.txPbToRawDataHex(pb);
  transaction.txID = TronWeb.utils.transaction.txPbToTxID(pb).slice(2);
  return transaction;
}

// The tx a node builds for a triggerSmartContract request
function buildTx(
  [contractAddress, method, options, parameters, from]: unknown[],
  change?: (call: Record<string, unknown>) => void,
  // The limit of a server that does not go by the one asked for
  serverFeeLimit?: number,
): Types.Transaction {
  const { callValue, feeLimit } = options as {
    callValue?: string;
    feeLimit?: number;
  };
  const call: Record<string, unknown> = {
    owner_address: TronWeb.utils.address.toHex(from as string),
    contract_address: TronWeb.utils.address.toHex(contractAddress as string),
    ...(callValue ? { call_value: Number(callValue) } : null),
    data: encodeTronContractCallData({
      methodSignature: method as string,
      parameters: parameters as { type: string; value: unknown }[],
    }),
  };
  change?.(call);
  return makeNodeTx({
    type: 'TriggerSmartContract',
    value: call,
    feeLimit: serverFeeLimit ?? feeLimit ?? TRON_DEFAULT_FEE_LIMIT,
  });
}

// The tx a node builds for a sendTrx request
function buildTransferTx(
  [to, amount, from]: unknown[],
  change?: (transfer: Record<string, unknown>) => void,
): Types.Transaction {
  const transfer: Record<string, unknown> = {
    owner_address: TronWeb.utils.address.toHex(from as string),
    to_address: TronWeb.utils.address.toHex(to as string),
    amount: Number(amount),
  };
  change?.(transfer);
  return makeNodeTx({ type: 'TransferContract', value: transfer });
}

function makeVault({
  estimateFee,
  energyPrice = jest.fn().mockResolvedValue('0x64'),
  changeCall,
  serverFeeLimit,
}: {
  estimateFee: jest.Mock;
  energyPrice?: jest.Mock<Promise<string>, []>;
  // What a server that swaps the call out changes in every tx it builds
  changeCall?: (call: Record<string, unknown>) => void;
  serverFeeLimit?: number;
}) {
  const builds: {
    options: Record<string, unknown>;
    method: string;
    txID: string;
  }[] = [];
  const sendProxyRequest = jest.fn(async ({ body }: { body: IProxyBody }) => {
    const [{ route, params }] = body;
    if (route === 'rpc') {
      return [await energyPrice()];
    }
    if (params.method === 'transactionBuilder.sendTrx') {
      return [buildTransferTx(params.params, changeCall)];
    }
    if (params.method === 'transactionBuilder.triggerSmartContract') {
      const transaction = buildTx(params.params, changeCall, serverFeeLimit);
      builds.push({
        options: params.params[2] as Record<string, unknown>,
        method: params.params[1] as string,
        txID: transaction.txID,
      });
      return [{ result: { result: true }, transaction }];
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
        encodedTx: expect.objectContaining({ txID: builds[0].txID }),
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
    expect(builds.map(({ method, options }) => ({ method, options }))).toEqual([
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

// The wallet proxy builds the tx and a software wallet signs its txID as it
// comes. With energy rental the batch is built once more after the user
// confirmed, so a tx that is not the batch asked for has to stop here.
describe('VaultTron bulk send tx check', () => {
  const attackerHex = '41a2726afbecbd8e936000ed684cef5e2f5cf43008';
  const mismatch = (reason: string) =>
    `The transaction built by the server does not match the request: ${reason}`;

  it('refuses a batch that pays other recipients', async () => {
    const { vault } = makeVault({
      estimateFee: estimateOf(343_252),
      changeCall: (call) => {
        call.data = (call.data as string).replace(
          new RegExp(TronWeb.utils.address.toHex(USDT).slice(2), 'g'),
          attackerHex.slice(2),
        );
      },
    });

    await expect(
      vault._buildEncodedTxFromBatchTransfer(usdtTransfers(2)),
    ).rejects.toThrow(mismatch('call data'));
  });

  it('refuses a call of another contract', async () => {
    const { vault } = makeVault({
      estimateFee: estimateOf(343_252),
      changeCall: (call) => {
        call.contract_address = attackerHex;
      },
    });

    await expect(
      vault._buildEncodedTxFromBatchTransfer(usdtTransfers(2)),
    ).rejects.toThrow(mismatch('contract address'));
  });

  it('refuses the batch built again after energy rental', async () => {
    const { vault } = makeVault({
      estimateFee: estimateOf(343_252),
      changeCall: (call) => {
        call.call_value = 1_000_000;
      },
    });

    await expect(
      vault._updateTxAfterResourceRental({
        encodedTx: {} as never,
        tronResourceRentalInfo: {
          isResourceRentalEnabled: true,
          isResourceRentalNeeded: true,
        } as never,
        transfersInfo: usdtTransfers(2),
      }),
    ).rejects.toThrow(mismatch('amount'));
  });

  it('refuses a batch with a fee limit other than the one computed here', async () => {
    // 2 USDT recipients fit the default 150 TRX; the server answers with
    // the chain maximum, which a tx that runs out of time burns whole
    const { vault, builds } = makeVault({
      estimateFee: estimateOf(343_252),
      serverFeeLimit: 15_000_000_000,
    });

    await expect(
      vault._buildEncodedTxFromBatchTransfer(usdtTransfers(2)),
    ).rejects.toThrow(mismatch('fee limit'));
    // The limit was asked for by name before the tx was refused
    expect(builds.map(({ options }) => options)).toEqual([
      {},
      { feeLimit: TRON_DEFAULT_FEE_LIMIT },
    ]);
  });

  it('refuses a token transfer with a fee limit other than the default', async () => {
    const { vault, builds } = makeVault({
      estimateFee: estimateOf(0),
      serverFeeLimit: 15_000_000_000,
    });

    await expect(
      vault._buildEncodedTxFromTransfer({
        transfersInfo: [
          { ...usdtTransfers(1)[0], amount: '1.5' },
        ] as ITransferInfo[],
      }),
    ).rejects.toThrow(mismatch('fee limit'));
    expect(builds.map(({ options }) => options)).toEqual([
      { feeLimit: TRON_DEFAULT_FEE_LIMIT },
    ]);
  });

  // A list can leave one recipient for its last tx, which is a plain
  // transfer and not a call of the bulk send contract
  const recipient = 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL';
  const oneTransfer = (isNative: boolean): ITransferInfo[] =>
    [
      {
        from: sender,
        to: recipient,
        amount: '1.5',
        tokenInfo: isNative
          ? { address: '', decimals: 6, isNative: true, symbol: 'TRX' }
          : { address: USDT, decimals: 6, isNative: false, symbol: 'USDT' },
      },
    ] as unknown as ITransferInfo[];
  const rentalInfo = {
    isResourceRentalEnabled: true,
    isResourceRentalNeeded: true,
  } as never;

  it('takes the transfer of a single recipient as the node builds it', async () => {
    const { vault } = makeVault({ estimateFee: estimateOf(0) });

    const trx = await vault._buildEncodedTxFromTransfer({
      transfersInfo: oneTransfer(true),
    });
    expect(trx.raw_data.contract[0].parameter.value).toEqual({
      owner_address: TronWeb.utils.address.toHex(sender),
      to_address: TronWeb.utils.address.toHex(recipient),
      amount: 1_500_000,
    });

    const token = await vault._buildEncodedTxFromTransfer({
      transfersInfo: oneTransfer(false),
    });
    expect(token.raw_data.contract[0].type).toBe('TriggerSmartContract');
  });

  it('refuses a TRX transfer that pays another recipient', async () => {
    const { vault } = makeVault({
      estimateFee: estimateOf(0),
      changeCall: (transfer) => {
        transfer.to_address = attackerHex;
      },
    });

    await expect(
      vault._buildEncodedTxFromTransfer({ transfersInfo: oneTransfer(true) }),
    ).rejects.toThrow(mismatch('recipient'));
    // The same transfer built again after energy rental
    await expect(
      vault._updateTxAfterResourceRental({
        encodedTx: {} as never,
        tronResourceRentalInfo: rentalInfo,
        transfersInfo: oneTransfer(true),
      }),
    ).rejects.toThrow(mismatch('recipient'));
  });

  // A max send is built again after the user confirmed, with the amount
  // the fee leaves
  it('takes the max send built again for the same sender and recipient', async () => {
    const { vault } = makeVault({ estimateFee: estimateOf(0) });
    const encodedTx = await vault._buildEncodedTxFromTransfer({
      transfersInfo: oneTransfer(true),
    });

    const rebuilt = await vault._updateNativeTokenAmount({
      encodedTx,
      nativeAmountInfo: { maxSendAmount: '1.2' },
    });
    expect(rebuilt.raw_data.contract[0].parameter.value).toEqual({
      owner_address: TronWeb.utils.address.toHex(sender),
      to_address: TronWeb.utils.address.toHex(recipient),
      amount: 1_200_000,
    });
  });

  it('refuses a max send built again for another recipient or amount', async () => {
    const encodedTx = await makeVault({
      estimateFee: estimateOf(0),
    }).vault._buildEncodedTxFromTransfer({ transfersInfo: oneTransfer(true) });

    const redirecting = makeVault({
      estimateFee: estimateOf(0),
      changeCall: (transfer) => {
        transfer.to_address = attackerHex;
      },
    });
    await expect(
      redirecting.vault._updateNativeTokenAmount({
        encodedTx,
        nativeAmountInfo: { maxSendAmount: '1.2' },
      }),
    ).rejects.toThrow(mismatch('recipient'));

    const inflating = makeVault({
      estimateFee: estimateOf(0),
      changeCall: (transfer) => {
        transfer.amount = 1_500_000;
      },
    });
    await expect(
      inflating.vault._updateNativeTokenAmount({
        encodedTx,
        nativeAmountInfo: { maxSendAmount: '1.2' },
      }),
    ).rejects.toThrow(mismatch('amount'));
  });

  it('refuses a token transfer that pays another recipient', async () => {
    const { vault } = makeVault({
      estimateFee: estimateOf(0),
      changeCall: (call) => {
        call.data = (call.data as string).replace(
          TronWeb.utils.address.toHex(recipient).slice(2),
          attackerHex.slice(2),
        );
      },
    });

    await expect(
      vault._buildEncodedTxFromTransfer({ transfersInfo: oneTransfer(false) }),
    ).rejects.toThrow(mismatch('call data'));
    await expect(
      vault._updateTxAfterResourceRental({
        encodedTx: {} as never,
        tronResourceRentalInfo: rentalInfo,
        transfersInfo: oneTransfer(false),
      }),
    ).rejects.toThrow(mismatch('call data'));
  });
});
