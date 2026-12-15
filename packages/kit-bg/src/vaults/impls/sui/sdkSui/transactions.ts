import { bcs } from '@mysten/sui/bcs';
import { Transaction, coinWithBalance } from '@mysten/sui/transactions';
import {
  SUI_TYPE_ARG,
  fromBase64,
  normalizeSuiAddress,
} from '@mysten/sui/utils';
import BigNumber from 'bignumber.js';

import { OneKeyInternalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getProposalBytes } from './utils';

import type { IOneKeySuiClient } from './ClientSui';
import type { SuiClientTypes } from '@mysten/sui/client';
import type { TransactionData } from '@mysten/sui/transactions';

export enum ESuiTransactionType {
  ContractInteraction = 'ContractInteraction',
  TokenTransfer = 'Token Transfer',
  Unknown = 'UNKNOWN',
}

async function createTokenTransaction({
  client,
  sender,
  recipient,
  amount,
  coinType,
  maxSendNativeToken,
}: {
  client: IOneKeySuiClient;
  sender: string;
  recipient: string;
  amount: string;
  coinType: string;
  maxSendNativeToken?: boolean;
}) {
  const tx = new Transaction();
  tx.setSender(sender);

  const { balance } = await client.getBalance({
    owner: sender,
    coinType,
  });

  if (new BigNumber(balance.balance).lt(amount)) {
    throw new OneKeyInternalError({
      key: ETranslations.earn_insufficient_balance,
    });
  }

  // Native max-send: branch by fund location; splitting a fixed amount from the
  // gas coin double-books it against the gas budget.
  if (maxSendNativeToken && coinType === SUI_TYPE_ARG) {
    if (new BigNumber(balance.coinBalance).gt(0)) {
      // Have coin objects: send the whole gas coin.
      tx.transferObjects([tx.gas], recipient);
    } else {
      // Only address balance: withdraw the amount, gas paid from that balance.
      const coin = tx.add(
        coinWithBalance({
          type: coinType,
          balance: BigInt(amount),
          useGasCoin: false,
        }),
      );
      tx.transferObjects([coin], recipient);
    }
    return tx;
  }

  // coinWithBalance resolves from coin objects and address balances at build time.
  const coin = tx.add(
    coinWithBalance({
      type: coinType,
      balance: BigInt(amount),
    }),
  );
  tx.transferObjects([coin], recipient);
  return tx;
}

const COIN_OBJECT_TYPE = /^0x0*2::coin::Coin</;

// coinWithBalance and SIP-58 address-balance transfers inject 0x2::coin /
// 0x2::balance helper calls (redeem_funds, send_funds, etc.); keep an explicit
// whitelist so sensitive calls like 0x2::coin::burn remain ContractInteraction.
const COIN_TRANSFER_SEND_FUNCTIONS = new Set([
  'balance::send_funds',
  'coin::send_funds',
]);

const COIN_TRANSFER_HELPER_FUNCTIONS = new Set([
  ...COIN_TRANSFER_SEND_FUNCTIONS,
  'balance::redeem_funds',
  'coin::redeem_funds',
  'coin::from_balance',
  'coin::into_balance',
  'coin::join',
  'coin::split',
  'coin::zero',
  'coin::destroy_zero',
]);

function isCoinFrameworkMoveCall(moveCall: {
  package: string;
  module: string;
  function: string;
}) {
  return (
    normalizeSuiAddress(moveCall.package) === normalizeSuiAddress('0x2') &&
    COIN_TRANSFER_HELPER_FUNCTIONS.has(
      `${moveCall.module}::${moveCall.function}`,
    )
  );
}

function isCoinSendFundsMoveCall(moveCall: {
  package: string;
  module: string;
  function: string;
}) {
  return (
    normalizeSuiAddress(moveCall.package) === normalizeSuiAddress('0x2') &&
    COIN_TRANSFER_SEND_FUNCTIONS.has(`${moveCall.module}::${moveCall.function}`)
  );
}

function analyzeTransactionType(tx: Transaction) {
  const commands = tx.getData().commands;
  const hasMoveCall = commands.some(
    (cmd) =>
      cmd.$kind === 'MoveCall' &&
      cmd.MoveCall &&
      !isCoinFrameworkMoveCall(cmd.MoveCall),
  );
  if (hasMoveCall) {
    return ESuiTransactionType.ContractInteraction;
  }

  const hasTransfer = commands.some(
    (cmd) =>
      cmd.$kind === 'TransferObjects' ||
      (cmd.$kind === 'MoveCall' &&
        cmd.MoveCall &&
        isCoinSendFundsMoveCall(cmd.MoveCall)),
  );
  if (hasTransfer) {
    return ESuiTransactionType.TokenTransfer;
  }
  return ESuiTransactionType.Unknown;
}

// A split of the sender's gas coin followed by a transfer of that exact
// result back to the sender has a gross amount absent from balance changes.
function getSelfTransferMist({
  commands,
  inputs,
  sender,
  gasData,
}: TransactionData) {
  const [split, transfer] = commands;
  if (
    !sender ||
    gasData.owner !== sender ||
    commands.length !== 2 ||
    split?.$kind !== 'SplitCoins' ||
    transfer?.$kind !== 'TransferObjects'
  ) {
    return undefined;
  }

  const { coin, amounts } = split.SplitCoins;
  const { objects, address } = transfer.TransferObjects;
  const object = objects[0];
  // For a single output, Result(0) and NestedResult(0, 0) name the same coin.
  const transfersSplitCoin =
    (object?.$kind === 'Result' && object.Result === 0) ||
    (object?.$kind === 'NestedResult' &&
      object.NestedResult[0] === 0 &&
      object.NestedResult[1] === 0);
  const amount = amounts[0];
  if (
    coin.$kind !== 'GasCoin' ||
    amounts.length !== 1 ||
    amount?.$kind !== 'Input' ||
    objects.length !== 1 ||
    !transfersSplitCoin ||
    address.$kind !== 'Input' ||
    inputs[address.Input]?.Pure?.bytes !==
      bcs.Address.serialize(sender).toBase64()
  ) {
    return undefined;
  }

  const encodedAmount = inputs[amount.Input]?.Pure?.bytes;
  const bytes = encodedAmount && fromBase64(encodedAmount);
  return bytes && bytes.length === 8 ? bcs.U64.parse(bytes) : undefined;
}

// Balance changes only describe coins. A direct object input can be any Move
// object, while the accepted framework helpers and SplitCoins only produce
// coins as transferable results.
function getProposalCoinRecipients(
  { commands, inputs }: TransactionData,
  objectTypes: Record<string, string> | undefined,
) {
  const recipients = new Set<string>();
  for (const command of commands) {
    let address;
    if (command.$kind === 'TransferObjects') {
      for (const object of command.TransferObjects.objects) {
        if (object.$kind === 'Input') {
          const id = inputs[object.Input]?.Object?.ImmOrOwnedObject?.objectId;
          const type = id && objectTypes?.[id];
          if (!type || !COIN_OBJECT_TYPE.test(type)) {
            return undefined;
          }
        }
      }
      address = command.TransferObjects.address;
    } else if (
      command.$kind === 'MoveCall' &&
      isCoinFrameworkMoveCall(command.MoveCall)
    ) {
      if (isCoinSendFundsMoveCall(command.MoveCall)) {
        address = command.MoveCall.arguments[1];
      }
    } else if (
      command.$kind !== 'MergeCoins' &&
      command.$kind !== 'SplitCoins'
    ) {
      return undefined;
    }
    if (address) {
      const bytes =
        address.$kind === 'Input' && inputs[address.Input]?.Pure?.bytes;
      if (!bytes) return undefined;
      recipients.add(bcs.Address.parse(fromBase64(bytes)));
    }
  }
  return recipients;
}

// A sponsor who is also the only recipient sees principal minus net gas.
// Reconcile both sides against the gas actually charged by this simulation.
function getProposalCoinChanges(
  data: TransactionData,
  balanceChanges: SuiClientTypes.BalanceChange[],
  objectTypes: Record<string, string> | undefined,
  gasUsed: SuiClientTypes.GasCostSummary | undefined,
): SuiClientTypes.BalanceChange[] | undefined {
  const recipients = getProposalCoinRecipients(data, objectTypes);
  if (!recipients?.size) return undefined;
  const sponsor = data.gasData.owner;
  if (!sponsor || sponsor === data.sender || !recipients.has(sponsor)) {
    return balanceChanges;
  }
  const nativeChanges = balanceChanges.filter(
    (change) => change.coinType === SUI_TYPE_ARG,
  );
  const debit = nativeChanges.find((change) => change.address === data.sender);
  if (!debit || !new BigNumber(debit.amount).isNegative()) {
    return balanceChanges;
  }
  if (
    recipients.size !== 1 ||
    !gasUsed ||
    nativeChanges.some(
      (change) => change.address !== data.sender && change.address !== sponsor,
    )
  ) {
    return undefined;
  }
  const netCredit =
    nativeChanges.find((change) => change.address === sponsor)?.amount ?? '0';
  const principal = new BigNumber(debit.amount).negated();
  const grossCredit = new BigNumber(netCredit)
    .plus(gasUsed.computationCost)
    .plus(gasUsed.storageCost)
    .minus(gasUsed.storageRebate);
  if (!principal.eq(grossCredit)) return undefined;
  return [
    ...balanceChanges.filter(
      (change) =>
        change.coinType !== SUI_TYPE_ARG || change.address !== sponsor,
    ),
    { address: sponsor, coinType: SUI_TYPE_ARG, amount: principal.toFixed() },
  ];
}

interface ITransferDetail {
  from: string;
  to: string;
  amount: string;
  tokenAddress: string;
}

function selectPrincipalDebit(
  negativeChanges: SuiClientTypes.BalanceChange[],
  normalizedTxSender?: string,
  normalizedGasOwner?: string,
): SuiClientTypes.BalanceChange | undefined {
  if (normalizedTxSender) {
    const senderDebit = negativeChanges.find(
      (c) => normalizeSuiAddress(c.address) === normalizedTxSender,
    );
    if (senderDebit) {
      return senderDebit;
    }
  }

  const eligible =
    normalizedTxSender &&
    normalizedGasOwner &&
    normalizedGasOwner !== normalizedTxSender
      ? negativeChanges.filter(
          (c) => normalizeSuiAddress(c.address) !== normalizedGasOwner,
        )
      : negativeChanges;

  return eligible.toSorted((a, b) =>
    new BigNumber(a.amount).minus(b.amount).toNumber(),
  )[0];
}

function parseTransferDetails({
  balanceChanges,
  txSender,
  gasOwner,
}: {
  balanceChanges: SuiClientTypes.BalanceChange[];
  txSender?: string;
  gasOwner?: string;
}) {
  const transfers: ITransferDetail[] = [];
  const normalizedTxSender = txSender
    ? normalizeSuiAddress(txSender)
    : undefined;
  const normalizedGasOwner = gasOwner
    ? normalizeSuiAddress(gasOwner)
    : undefined;

  const changesByCoinType = new Map<string, SuiClientTypes.BalanceChange[]>();
  balanceChanges.forEach((change) => {
    const changes = changesByCoinType.get(change.coinType) || [];
    changes.push(change);
    changesByCoinType.set(change.coinType, changes);
  });

  const hasNonSuiTransfer = Array.from(changesByCoinType.entries()).some(
    ([tokenType, changes]) =>
      tokenType !== SUI_TYPE_ARG &&
      changes.some((c) => new BigNumber(c.amount).isGreaterThan(0)) &&
      changes.some((c) => new BigNumber(c.amount).isLessThan(0)),
  );

  changesByCoinType.forEach((changes, tokenType) => {
    const negativeChanges = changes.filter((c) =>
      new BigNumber(c.amount).isLessThan(0),
    );
    const positiveChanges = changes.filter((c) =>
      new BigNumber(c.amount).isGreaterThan(0),
    );
    if (
      !positiveChanges.length &&
      (tokenType !== SUI_TYPE_ARG || hasNonSuiTransfer)
    ) {
      return;
    }

    const sender = selectPrincipalDebit(
      negativeChanges,
      normalizedTxSender,
      normalizedGasOwner,
    );
    if (!sender) return;

    if (
      !positiveChanges.length &&
      (negativeChanges.length === 1 ||
        (normalizedTxSender &&
          normalizeSuiAddress(sender.address) === normalizedTxSender))
    ) {
      // A self-transfer has no external credit. The balance delta only contains gas.
      transfers.push({
        from: sender.address,
        to: sender.address,
        amount: '0',
        tokenAddress: tokenType,
      });
    }
    for (const credit of positiveChanges) {
      transfers.push({
        from: sender.address,
        to: credit.address,
        amount: new BigNumber(credit.amount).toFixed(),
        tokenAddress: tokenType,
      });
    }
  });

  return transfers;
}

async function simulateTransfers(
  client: IOneKeySuiClient,
  tx: Transaction,
  fixedProposalRawTx?: string,
): Promise<{
  transfers: ITransferDetail[];
  complete: boolean;
  sender?: string;
  selfTransferMist?: string;
}> {
  if (fixedProposalRawTx === undefined) {
    const result = await client.simulateTransaction({
      transaction: await tx.build({ client }),
      include: { balanceChanges: true },
    });
    return {
      transfers: parseTransferDetails({
        balanceChanges: result.Transaction?.balanceChanges ?? [],
      }),
      complete: true,
    };
  }

  const bytes = await getProposalBytes(fixedProposalRawTx);
  const data = Transaction.from(bytes).getData();
  const { Transaction: simulated, gasPaymentMocked } =
    await client.simulateTransaction({
      transaction: bytes,
      doGasSelection: false,
      include: { balanceChanges: true, effects: true, objectTypes: true },
    });
  if (!simulated) return { transfers: [], complete: false };

  const changes =
    simulated.status.success && !gasPaymentMocked
      ? getProposalCoinChanges(
          data,
          simulated.balanceChanges,
          simulated.objectTypes,
          simulated.effects?.gasUsed,
        )
      : undefined;
  const balanceChanges = changes ?? simulated.balanceChanges;
  const sender = data.sender ?? undefined;
  const [change] = balanceChanges;
  const selfTransferMist =
    simulated.status.success &&
    balanceChanges.length === 1 &&
    change.coinType === SUI_TYPE_ARG &&
    normalizeSuiAddress(change.address) === sender &&
    new BigNumber(change.amount).isNegative()
      ? getSelfTransferMist(data)
      : undefined;

  return {
    sender,
    selfTransferMist,
    complete: changes !== undefined,
    transfers: parseTransferDetails({
      balanceChanges,
      txSender: sender,
      gasOwner: data.gasData.owner ?? sender,
    }),
  };
}

function parseMoveCalls(transaction: Transaction) {
  return transaction.getData().commands.flatMap((command) => {
    if (
      command.$kind !== 'MoveCall' ||
      isCoinFrameworkMoveCall(command.MoveCall)
    ) {
      return [];
    }
    const call = command.MoveCall;
    return [
      {
        contractName: `${call.module}::${call.function}`,
        contractTo: normalizeSuiAddress(call.package),
      },
    ];
  });
}

export default {
  createTokenTransaction,
  analyzeTransactionType,
  parseTransferDetails,
  simulateTransfers,
  parseMoveCalls,
};
