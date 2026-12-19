import { Interface } from '@ethersproject/abi';
import { AddressZero, HashZero } from '@ethersproject/constants';
import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { parseNetworkId } from '@onekeyhq/shared/src/utils/networkIdUtils';
import { isValidTokenDecimals } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  type ISwapTwapLocalOrder,
  SWAP_TWAP_MAX_INTERVAL_SECONDS,
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MIN_INTERVAL_SECONDS,
  SWAP_TWAP_MIN_PARTS,
} from '@onekeyhq/shared/types/swap/twapTypes';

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

const erc20 = new Interface([
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);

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

// The same settlement contract serves the supported CoW TWAP chains.
const SETTLEMENT = '0x9008D19f58AAbD9eD0D60971565AA8510560ab41';
const settlement = new Interface([
  'function filledAmount(bytes) view returns (uint256)',
]);

function isWord(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);
}

function readQuantity(value: unknown) {
  return typeof value === 'string' && /^0x[0-9a-f]+$/i.test(value)
    ? Number(value)
    : Number.NaN;
}

function hasTwapCredit(
  receipt: unknown,
  txId: string,
  order: ISwapTwapLocalOrder,
  block: { height: number; hash: string },
) {
  if (
    !isRecord(receipt) ||
    receipt.status !== '0x1' ||
    !isWord(receipt.transactionHash) ||
    receipt.transactionHash.toLowerCase() !== txId.toLowerCase() ||
    !Array.isArray(receipt.logs)
  )
    return false;
  const height = readQuantity(receipt.blockNumber);
  if (
    !Number.isSafeInteger(height) ||
    height > block.height ||
    (height === block.height &&
      (!isWord(receipt.blockHash) ||
        receipt.blockHash.toLowerCase() !== block.hash.toLowerCase()))
  )
    return false;
  const [transfer, , destination] = erc20.encodeFilterTopics('Transfer', [
    null,
    order.userAddress,
  ]);
  const logs: unknown[] = receipt.logs;
  return logs.some(
    (log) =>
      isRecord(log) &&
      !log.removed &&
      isSameAddress(log.address, order.fromToken.contractAddress) &&
      Array.isArray(log.topics) &&
      log.topics.length === 3 &&
      log.topics[0] === transfer &&
      isWord(log.topics[1]) &&
      isWord(log.topics[2]) &&
      log.topics[2].toLowerCase() === destination &&
      isWord(log.data) &&
      log.data !== HashZero,
  );
}

export async function readTwapTopUpDeficit({
  order,
  owner,
  txIds,
  read,
}: {
  order: ISwapTwapLocalOrder;
  owner: string;
  txIds: string[];
  read: (
    method: 'eth_getBlockByNumber' | 'eth_call' | 'eth_getTransactionReceipt',
    params: unknown[],
  ) => Promise<unknown>;
}): Promise<{ blockNumber: number; deficit?: string } | undefined> {
  if (!order.twapStaticInput) return undefined;
  const plan = decodeTwapStaticInput(order.twapStaticInput);
  const { t0, t, n } = plan;
  if (
    plan.span !== 0 ||
    !t0 ||
    t < SWAP_TWAP_MIN_INTERVAL_SECONDS ||
    t > SWAP_TWAP_MAX_INTERVAL_SECONDS ||
    n < SWAP_TWAP_MIN_PARTS ||
    n > SWAP_TWAP_MAX_PARTS
  )
    return undefined;

  const [head, { computeOrderUid, domain, OrderKind }] = await Promise.all([
    read('eth_getBlockByNumber', ['latest', false]),
    import('@cowprotocol/contracts'),
  ]);
  if (!isRecord(head) || !isWord(head.hash)) return undefined;
  const height = readQuantity(head.number);
  const timestamp = readQuantity(head.timestamp);
  if (!Number.isSafeInteger(height) || !Number.isSafeInteger(timestamp))
    return undefined;

  // The handler gives each non-partial sell a unique inclusive expiry.
  // Expired parts cannot spend again and their fills may be pruned by CoW.
  const index = Math.floor((timestamp - t0) / t);
  if (index < 0 || index >= n) return undefined;
  const validTo = t0 + (index + 1) * t - 1;
  const { chainId } = parseNetworkId(order);
  const uid = computeOrderUid(
    domain(Number(chainId), SETTLEMENT),
    {
      sellToken: plan.sellToken,
      buyToken: plan.buyToken,
      receiver: plan.receiver === AddressZero ? undefined : plan.receiver,
      sellAmount: plan.partSellAmount,
      buyAmount: plan.minPartLimit,
      validTo,
      appData: plan.appData,
      feeAmount: '0',
      kind: OrderKind.SELL,
      partiallyFillable: false,
    },
    owner,
  );

  const block = { height, hash: head.hash };
  const at = { blockHash: head.hash, requireCanonical: true };
  const balanceData = erc20.encodeFunctionData('balanceOf', [
    order.userAddress,
  ]);
  const fillData = settlement.encodeFunctionData('filledAmount', [uid]);
  const [balance, filled, ...receipts] = await Promise.all([
    read('eth_call', [{ to: plan.sellToken, data: balanceData }, at]),
    read('eth_call', [{ to: SETTLEMENT, data: fillData }, at]),
    ...txIds.map((id) => read('eth_getTransactionReceipt', [id])),
  ]);

  const now = Math.floor(Date.now() / 1000);
  if (
    !receipts.every((receipt, i) =>
      hasTwapCredit(receipt, txIds[i], order, block),
    ) ||
    !isWord(balance) ||
    !isWord(filled) ||
    Math.abs(now - timestamp) > 60 ||
    now < t0 + index * t ||
    now > validTo
  )
    return undefined;
  const part = new BigNumber(plan.partSellAmount);
  const sold = new BigNumber(filled);
  if (!sold.isZero() && !sold.eq(part)) return undefined;
  const deficit = part
    .times(n - index)
    .minus(sold)
    .minus(balance);
  return {
    blockNumber: height,
    deficit: deficit.gt(0)
      ? deficit.shiftedBy(-order.fromToken.decimals).toFixed()
      : undefined,
  };
}
