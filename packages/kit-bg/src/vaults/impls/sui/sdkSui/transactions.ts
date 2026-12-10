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

export interface ITransferDetail {
  from: string;
  to: string;
  amount: string;
  tokenAddress: string;
  gasFee?: string;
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

  // Process transfers for each token type
  for (const [tokenType, changes] of changesByCoinType.entries()) {
    const negativeChanges = changes.filter((c) =>
      new BigNumber(c.amount).isLessThan(0),
    );
    const positiveChanges = changes.filter((c) =>
      new BigNumber(c.amount).isGreaterThan(0),
    );

    if (tokenType === SUI_TYPE_ARG) {
      // Self-transfer (only debit, no external credit): ignore pure gas debits
      // when another coin is being transferred or when paid by a gas sponsor.
      if (positiveChanges.length === 0 && !hasNonSuiTransfer) {
        const sender = selectPrincipalDebit(
          negativeChanges,
          normalizedTxSender,
          normalizedGasOwner,
        );
        if (
          sender &&
          (negativeChanges.length === 1 ||
            (normalizedTxSender &&
              normalizeSuiAddress(sender.address) === normalizedTxSender))
        ) {
          transfers.push({
            from: sender.address,
            to: sender.address,
            amount: new BigNumber(0).toFixed(), // Actual transfer amount is 0
            tokenAddress: tokenType,
            gasFee: new BigNumber(sender.amount).abs().toFixed(),
          });
        }
      }
      // Regular transfer
      else if (positiveChanges.length > 0) {
        positiveChanges.forEach((posChange) => {
          const sender = selectPrincipalDebit(
            negativeChanges,
            normalizedTxSender,
            normalizedGasOwner,
          );

          if (sender) {
            const transferAmount = new BigNumber(posChange.amount);
            const negativeAmount = new BigNumber(sender.amount).abs();
            const isSeparateGasSponsor =
              normalizedGasOwner !== undefined &&
              normalizeSuiAddress(sender.address) !== normalizedGasOwner;
            const gasFee = isSeparateGasSponsor
              ? new BigNumber(0)
              : negativeAmount.minus(transferAmount);

            transfers.push({
              from: sender.address,
              to: posChange.address,
              amount: transferAmount.toFixed(),
              tokenAddress: tokenType,
              gasFee: gasFee.toFixed(),
            });
          }
        });
      }
    } else if (positiveChanges.length > 0) {
      // Transfers for other tokens
      positiveChanges.forEach((posChange) => {
        const sender = selectPrincipalDebit(
          negativeChanges,
          normalizedTxSender,
          normalizedGasOwner,
        );

        if (sender) {
          transfers.push({
            from: sender.address,
            to: posChange.address,
            amount: new BigNumber(posChange.amount).toFixed(),
            tokenAddress: tokenType,
          });
        }
      });
    }
  }

  return transfers;
}

function parseMoveCall(transaction: Transaction) {
  const tx = transaction.getData();
  if (!tx.commands || !tx.commands.length) {
    return null;
  }
  const firstMoveCallCommand =
    tx.commands.find(
      (i) =>
        i.$kind === 'MoveCall' &&
        i.MoveCall &&
        !isCoinFrameworkMoveCall(i.MoveCall),
    ) ?? tx.commands.find((i) => i.$kind === 'MoveCall');

  if (!firstMoveCallCommand?.MoveCall) {
    return null;
  }

  const functionName = firstMoveCallCommand.MoveCall.function;
  const moduleName = firstMoveCallCommand.MoveCall.module;
  return {
    contractName: functionName,
    contractTo: `${moduleName}::${functionName}`,
  };
}

export default {
  createTokenTransaction,
  analyzeTransactionType,
  parseTransferDetails,
  getSelfTransferMist,
  parseMoveCall,
};
