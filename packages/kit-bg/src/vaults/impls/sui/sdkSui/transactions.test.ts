import { Transaction } from '@mysten/sui/transactions';
import { SUI_TYPE_ARG, normalizeSuiAddress } from '@mysten/sui/utils';

import transactionUtils, { ESuiTransactionType } from './transactions';

import type { IOneKeySuiClient } from './ClientSui';

const SENDER = `0x${'1'.repeat(64)}`;
const RECIPIENT = `0x${'2'.repeat(64)}`;

function mockClient(
  coinBalance: string,
  addressBalance: string,
): IOneKeySuiClient {
  const totalBalance = String(BigInt(coinBalance) + BigInt(addressBalance));
  return {
    getBalance: jest.fn().mockResolvedValue({
      balance: {
        coinType: SUI_TYPE_ARG,
        balance: totalBalance,
        coinBalance,
        addressBalance,
      },
    }),
  } as unknown as IOneKeySuiClient;
}

function buildTx(opts: {
  coinBalance: string;
  addressBalance: string;
  amount: string;
  maxSendNativeToken?: boolean;
}) {
  return transactionUtils.createTokenTransaction({
    client: mockClient(opts.coinBalance, opts.addressBalance),
    sender: SENDER,
    recipient: RECIPIENT,
    amount: opts.amount,
    coinType: SUI_TYPE_ARG,
    maxSendNativeToken: opts.maxSendNativeToken,
  });
}

describe('sui createTokenTransaction native max-send', () => {
  it('Direction 1 (has coin objects): transfers the gas coin, no split', async () => {
    const tx = await buildTx({
      coinBalance: '1000',
      addressBalance: '0',
      amount: '900',
      maxSendNativeToken: true,
    });
    const { commands } = tx.getData();

    expect(commands.some((c) => c.$kind === 'SplitCoins')).toBe(false);
    const transfer = commands.find((c) => c.$kind === 'TransferObjects');
    expect(transfer?.TransferObjects?.objects?.[0]?.$kind).toBe('GasCoin');
  });

  it('Direction 2 (address balance only): withdraws via coinWithBalance, never the gas coin', async () => {
    const tx = await buildTx({
      coinBalance: '0',
      addressBalance: '1000',
      amount: '900',
      maxSendNativeToken: true,
    });
    const { commands } = tx.getData();

    expect(
      commands.some((c) => c.$kind === '$Intent'), // coinWithBalance intent
    ).toBe(true);
    const transfer = commands.find((c) => c.$kind === 'TransferObjects');
    expect(transfer?.TransferObjects?.objects?.[0]?.$kind).not.toBe('GasCoin');
  });

  it('mixed balance (coin objects + address balance): tx.gas build includes both CoinReservationRef and coin objects', async () => {
    const coinObjectId = normalizeSuiAddress('0x9');
    const coinDigest = '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
    const balancePayload = {
      balance: {
        coinType: SUI_TYPE_ARG,
        balance: '6000000000',
        coinBalance: '1000000000',
        addressBalance: '5000000000',
      },
    };
    const core = {
      getBalance: jest.fn().mockResolvedValue(balancePayload),
      listCoins: jest.fn().mockResolvedValue({
        objects: [
          {
            objectId: coinObjectId,
            version: '12',
            digest: coinDigest,
            balance: '1000000000',
          },
        ],
        hasNextPage: false,
        cursor: null,
      }),
      getCurrentSystemState: jest.fn().mockResolvedValue({
        systemState: { epoch: '1340', referenceGasPrice: '1000' },
      }),
      getChainIdentifier: jest.fn().mockResolvedValue({
        chainIdentifier: '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S',
      }),
      simulateTransaction: jest.fn().mockResolvedValue({
        $kind: 'Transaction',
        Transaction: {
          effects: {
            gasUsed: {
              computationCost: '1000000',
              storageCost: '1000000',
              storageRebate: '0',
              nonRefundableStorageFee: '0',
            },
          },
        },
      }),
      resolveTransactionPlugin: () => undefined,
    };
    const client = {
      getBalance: jest.fn().mockResolvedValue(balancePayload),
      core,
    } as unknown as IOneKeySuiClient;

    const tx = await transactionUtils.createTokenTransaction({
      client,
      sender: SENDER,
      recipient: RECIPIENT,
      amount: '5998000000',
      coinType: SUI_TYPE_ARG,
      maxSendNativeToken: true,
    });
    const builtBytes = await tx.build({ client });
    const builtData = Transaction.from(builtBytes).getData();

    // Entry 0 is the CoinReservationRef covering the 5 SUI address balance;
    // entry 1 is the owned coin object covering the 1 SUI coin balance.
    expect(builtData.gasData.payment).toHaveLength(2);
    expect(builtData.gasData.payment?.[0]?.objectId).not.toBe(coinObjectId);
    expect(builtData.gasData.payment?.[1]).toEqual({
      objectId: coinObjectId,
      version: '12',
      digest: coinDigest,
    });
  });

  it('normal (non-max) transfer: keeps the coinWithBalance split path', async () => {
    const tx = await buildTx({
      coinBalance: '1000',
      addressBalance: '0',
      amount: '100',
    });
    const { commands } = tx.getData();

    const transfer = commands.find((c) => c.$kind === 'TransferObjects');
    expect(transfer?.TransferObjects?.objects?.[0]?.$kind).not.toBe('GasCoin');
  });
});

describe('sui parseTransferDetails', () => {
  it('parses Core API balance changes for native SUI transfers', () => {
    const transfers = transactionUtils.parseTransferDetails({
      balanceChanges: [
        {
          coinType: SUI_TYPE_ARG,
          address: SENDER,
          amount: '-1001000',
        },
        {
          coinType: SUI_TYPE_ARG,
          address: RECIPIENT,
          amount: '1000000',
        },
      ],
    });

    expect(transfers).toEqual([
      {
        from: SENDER,
        to: RECIPIENT,
        amount: '1000000',
        tokenAddress: SUI_TYPE_ARG,
      },
    ]);
  });

  it('attributes sponsored SUI transfers to txSender rather than gas sponsor', () => {
    const SPONSOR = `0x${'3'.repeat(64)}`;
    const transfers = transactionUtils.parseTransferDetails({
      txSender: SENDER,
      gasOwner: SPONSOR,
      balanceChanges: [
        {
          coinType: SUI_TYPE_ARG,
          address: SPONSOR,
          amount: '-1000000', // smaller debit (gas)
        },
        {
          coinType: SUI_TYPE_ARG,
          address: SENDER,
          amount: '-50000000', // larger debit (principal)
        },
        {
          coinType: SUI_TYPE_ARG,
          address: RECIPIENT,
          amount: '50000000',
        },
      ],
    });

    expect(transfers).toEqual([
      {
        from: SENDER,
        to: RECIPIENT,
        amount: '50000000',
        tokenAddress: SUI_TYPE_ARG,
      },
    ]);
  });

  it('ignores pure gas-sponsor debits when a sponsored tx has no SUI transfer', () => {
    const SPONSOR = `0x${'3'.repeat(64)}`;
    const transfers = transactionUtils.parseTransferDetails({
      txSender: SENDER,
      gasOwner: SPONSOR,
      balanceChanges: [
        {
          coinType: SUI_TYPE_ARG,
          address: SPONSOR,
          amount: '-1000000',
        },
      ],
    });

    expect(transfers).toEqual([]);
  });

  it('does not fabricate a 0 SUI self-transfer for non-SUI token transfers paid by txSender', () => {
    const USDC_TYPE = `0x${'a'.repeat(64)}::usdc::USDC`;
    const transfers = transactionUtils.parseTransferDetails({
      txSender: SENDER,
      gasOwner: SENDER,
      balanceChanges: [
        {
          coinType: SUI_TYPE_ARG,
          address: SENDER,
          amount: '-1500000',
        },
        {
          coinType: USDC_TYPE,
          address: SENDER,
          amount: '-100000000',
        },
        {
          coinType: USDC_TYPE,
          address: RECIPIENT,
          amount: '100000000',
        },
      ],
    });

    expect(transfers).toEqual([
      {
        from: SENDER,
        to: RECIPIENT,
        amount: '100000000',
        tokenAddress: USDC_TYPE,
      },
    ]);
  });
});

describe('sui analyzeTransactionType and parseMoveCalls', () => {
  it('classifies SIP-58 address-balance redeem_funds + send_funds as TokenTransfer', () => {
    const tx = new Transaction();
    tx.setSender(SENDER);
    const withdrawal = tx.withdrawal({ amount: 1_000_000, type: SUI_TYPE_ARG });
    const bal = tx.moveCall({
      target: '0x2::balance::redeem_funds',
      typeArguments: [SUI_TYPE_ARG],
      arguments: [withdrawal],
    });
    tx.moveCall({
      target: '0x2::balance::send_funds',
      typeArguments: [SUI_TYPE_ARG],
      arguments: [bal, tx.pure.address(RECIPIENT)],
    });

    expect(transactionUtils.analyzeTransactionType(tx)).toBe(
      ESuiTransactionType.TokenTransfer,
    );
  });

  it('keeps sensitive 0x2::coin calls like burn classified as ContractInteraction', () => {
    const tx = new Transaction();
    tx.setSender(SENDER);
    tx.moveCall({
      target: '0x2::coin::burn',
      typeArguments: [SUI_TYPE_ARG],
      arguments: [],
    });

    expect(transactionUtils.analyzeTransactionType(tx)).toBe(
      ESuiTransactionType.ContractInteraction,
    );
  });

  it('skips coin helper MoveCalls in parseMoveCalls so contract interaction shows the target call', () => {
    const tx = new Transaction();
    tx.setSender(SENDER);
    const withdrawal = tx.withdrawal({ amount: 1_000_000, type: SUI_TYPE_ARG });
    const bal = tx.moveCall({
      target: '0x2::balance::redeem_funds',
      typeArguments: [SUI_TYPE_ARG],
      arguments: [withdrawal],
    });
    tx.moveCall({
      target: '0x999::dex::swap',
      arguments: [bal],
    });

    expect(transactionUtils.analyzeTransactionType(tx)).toBe(
      ESuiTransactionType.ContractInteraction,
    );
    tx.moveCall({ target: '0x777::dex::swap' });
    expect(transactionUtils.parseMoveCalls(tx)).toEqual([
      { contractName: 'dex::swap', contractTo: normalizeSuiAddress('0x999') },
      { contractName: 'dex::swap', contractTo: normalizeSuiAddress('0x777') },
    ]);
  });
});
