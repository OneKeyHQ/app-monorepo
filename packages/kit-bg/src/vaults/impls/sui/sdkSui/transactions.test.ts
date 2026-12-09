import { SUI_TYPE_ARG } from '@mysten/sui/utils';

import transactionUtils from './transactions';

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
        gasFee: '1000',
      },
    ]);
  });
});
