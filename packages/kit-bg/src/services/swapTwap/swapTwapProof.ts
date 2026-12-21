import { Interface } from '@ethersproject/abi';
import { AddressZero, HashZero } from '@ethersproject/constants';
import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isValidTokenDecimals } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import {
  COMPOSABLE_COW_ADDRESS,
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_SHED_FACTORY_ADDRESS,
  COW_TWAP_HANDLER_ADDRESS,
  EVM_NATIVE_TOKEN_ADDRESS,
  buildSwapTwapOrderId,
  composableCowInterface,
  computeComposableCowOrderHash,
  decodeTwapStaticInput,
  getTwapScheduleId,
  getTwapShed,
  isSameAddress,
} from './swapTwapContract';

const poller = new Interface([
  'function schedules(bytes32) view returns (address handler, uint96 authEpoch, address funder, address owner, bytes32 salt, bytes staticInput)',
]);

export function getTwapScheduleRead(funder: string, salt: string) {
  return {
    to: COMPOSABLE_COW_POLLER_ADDRESS,
    data: poller.encodeFunctionData('schedules', [
      getTwapScheduleId(funder, salt),
    ]),
  };
}

const erc20 = new Interface(['function decimals() view returns (uint8)']);

export function getTwapDecimalsRead(tokenAddress: string) {
  return { to: tokenAddress, data: erc20.encodeFunctionData('decimals') };
}

// The ABI decoder would cut a larger value down to a valid one.
export function readTwapDecimals(result: unknown) {
  const decimals =
    typeof result === 'string' && /^0x[0-9a-f]{64}$/i.test(result)
      ? new BigNumber(result).toNumber()
      : undefined;
  if (!isValidTokenDecimals(decimals)) {
    throw new OneKeyLocalError(
      'TWAP order rejected: unexpected token precision',
    );
  }
  return decimals;
}

// A new salt must have neither an active schedule nor a prior revocation.
export function assertUnusedTwapSchedule(result: unknown) {
  const empty = poller.encodeFunctionResult('schedules', [
    AddressZero,
    0,
    AddressZero,
    AddressZero,
    HashZero,
    '0x',
  ]);
  if (typeof result !== 'string' || result.toLowerCase() !== empty) {
    throw new OneKeyLocalError(
      'TWAP create transaction rejected: invalid Poller state',
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// A missing or unrelated receipt cannot authorize another native deposit.
export function readTwapWrapReceipt(
  receipt: unknown,
  txId: string,
  sender: string,
  wrapper: string,
) {
  if (
    !isRecord(receipt) ||
    typeof receipt.transactionHash !== 'string' ||
    receipt.transactionHash.toLowerCase() !== txId.toLowerCase() ||
    !isSameAddress(receipt.from, sender) ||
    !isSameAddress(receipt.to, wrapper) ||
    typeof receipt.blockHash !== 'string' ||
    !/^0x[0-9a-f]{64}$/i.test(receipt.blockHash) ||
    receipt.blockHash.toLowerCase() === HashZero ||
    typeof receipt.blockNumber !== 'string' ||
    !/^0x[1-9a-f][0-9a-f]*$/i.test(receipt.blockNumber)
  )
    return ESwapTxHistoryStatus.PENDING;
  if (receipt.status === '0x1') return ESwapTxHistoryStatus.SUCCESS;
  if (receipt.status === '0x0') return ESwapTxHistoryStatus.FAILED;
  return ESwapTxHistoryStatus.PENDING;
}

function rejectOrder(): never {
  throw new OneKeyLocalError(
    'TWAP remove transaction rejected: unverified order identity',
  );
}

type ITwapProof = Pick<ISwapTwapLocalOrder, 'twapSalt' | 'twapStaticInput'> & {
  owner: string;
};

// Verify the wallet RPC receipt independently of the Swap list/build service.
export function readTwapCreateReceipt(
  order: ISwapTwapLocalOrder,
  receipt: unknown,
): ITwapProof {
  if (
    !isRecord(receipt) ||
    receipt.status !== '0x1' ||
    typeof receipt.transactionHash !== 'string' ||
    receipt.transactionHash.toLowerCase() !== order.createTxId.toLowerCase() ||
    typeof receipt.from !== 'string' ||
    !isSameAddress(receipt.from, order.userAddress) ||
    typeof receipt.to !== 'string' ||
    !Array.isArray(receipt.logs)
  )
    return rejectOrder();
  const direct = isSameAddress(receipt.to, COMPOSABLE_COW_ADDRESS);
  const owner = direct ? order.userAddress : getTwapShed(order.userAddress);
  if (
    !direct &&
    !isSameAddress(receipt.to, COW_SHED_FACTORY_ADDRESS) &&
    !isSameAddress(receipt.to, owner)
  )
    return rejectOrder();
  const event = composableCowInterface.getEvent('ConditionalOrderCreated');
  const topic = composableCowInterface.getEventTopic(event);
  const logs: unknown[] = receipt.logs;
  const log = logs.find(
    (entry) =>
      isRecord(entry) &&
      typeof entry.address === 'string' &&
      isSameAddress(entry.address, COMPOSABLE_COW_ADDRESS) &&
      !entry.removed &&
      Array.isArray(entry.topics) &&
      entry.topics[0] === topic,
  );
  if (
    !isRecord(log) ||
    !Array.isArray(log.topics) ||
    typeof log.data !== 'string'
  )
    return rejectOrder();
  const decoded = composableCowInterface.decodeEventLog(
    event,
    log.data,
    log.topics,
  );
  if (
    !isSameAddress(decoded.owner, owner) ||
    !isSameAddress(decoded.params.handler, COW_TWAP_HANDLER_ADDRESS)
  )
    return rejectOrder();
  return {
    owner,
    twapSalt: String(decoded.params.salt),
    twapStaticInput: String(decoded.params.staticInput),
  };
}

export function verifyTwapOrder(order: ISwapTwapLocalOrder, proof: ITwapProof) {
  const { twapSalt, twapStaticInput, owner } = proof;
  const hash = computeComposableCowOrderHash({ twapSalt, twapStaticInput });
  const {
    networkId,
    userAddress,
    lastState: state,
    fromToken,
    toToken,
  } = order;
  if (
    order.id !==
      buildSwapTwapOrderId({ networkId, userAddress, singleOrderHash: hash }) ||
    (order.cowTwapHash && order.cowTwapHash.toLowerCase() !== hash) ||
    (state && state.singleOrderHash.toLowerCase() !== hash) ||
    (order.twapSalt &&
      order.twapSalt.toLowerCase() !== twapSalt.toLowerCase()) ||
    (order.twapStaticInput &&
      order.twapStaticInput.toLowerCase() !== twapStaticInput.toLowerCase())
  )
    return rejectOrder();
  const plan = decodeTwapStaticInput(twapStaticInput);
  const atoms = new BigNumber(order.fromTokenAmount).shiftedBy(
    fromToken.decimals,
  );
  const total = new BigNumber(plan.partSellAmount).times(plan.n);
  if (
    fromToken.networkId !== networkId ||
    toToken.networkId !== networkId ||
    !isSameAddress(fromToken.contractAddress, plan.sellToken) ||
    !isSameAddress(
      toToken.contractAddress || EVM_NATIVE_TOKEN_ADDRESS,
      plan.buyToken,
    ) ||
    plan.n !== order.numberOfParts ||
    plan.t !== order.timeBetweenParts ||
    plan.span !== 0 ||
    !atoms.dividedToIntegerBy(plan.n).eq(plan.partSellAmount) ||
    (state &&
      (!atoms.eq(total) ||
        !total.eq(state.totalSellAmount) ||
        !isSameAddress(state.sellToken, plan.sellToken) ||
        !isSameAddress(
          state.buyToken || EVM_NATIVE_TOKEN_ADDRESS,
          plan.buyToken,
        ) ||
        !isSameAddress(state.receiver, plan.receiver) ||
        state.numberOfParts !== plan.n ||
        state.timeBetweenParts !== plan.t ||
        state.partSellAmount !== plan.partSellAmount ||
        state.minPartLimit !== plan.minPartLimit ||
        state.t0 !== plan.t0))
  )
    return rejectOrder();
  return { hash, owner, salt: twapSalt, funder: userAddress };
}

// The RPC result determines whether to require a revoke and which epoch it can consume.
export function readTwapRevokeEpoch(
  result: unknown,
  identity: ReturnType<typeof verifyTwapOrder>,
) {
  if (typeof result !== 'string') return rejectOrder();
  const slot = poller.decodeFunctionResult('schedules', result);
  if (
    isSameAddress(slot.handler, AddressZero) &&
    isSameAddress(slot.funder, AddressZero)
  )
    return undefined;
  if (
    !isSameAddress(slot.handler, COW_TWAP_HANDLER_ADDRESS) ||
    !isSameAddress(slot.funder, identity.funder) ||
    !isSameAddress(slot.owner, identity.owner) ||
    slot.salt !== identity.salt.toLowerCase() ||
    computeComposableCowOrderHash({
      twapSalt: identity.salt,
      twapStaticInput: slot.staticInput,
    }) !== identity.hash
  )
    return rejectOrder();
  return String(slot.authEpoch);
}
