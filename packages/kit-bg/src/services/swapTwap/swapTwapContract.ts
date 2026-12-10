import { Interface, defaultAbiCoder } from '@ethersproject/abi';
import { BigNumber as EthersBigNumber } from '@ethersproject/bignumber';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  ISwapCowTwapQuoteCtx,
  ISwapTwapEvmTx,
} from '@onekeyhq/shared/types/swap/twapTypes';

// Official CoW Protocol deployments (deterministic, same on every supported
// chain): https://github.com/cowprotocol/composable-cow#deployed-contracts
export const COMPOSABLE_COW_ADDRESS =
  '0xfdaFc9d1902f4e0b84f65F49f244b32b31013b74';
export const COW_TWAP_HANDLER_ADDRESS =
  '0x6cF1e9cA41f7611dEf408122793c358a3d11E5a5';
export const EVM_NATIVE_TOKEN_ADDRESS =
  '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';

const composableCowInterface = new Interface([
  'function create((address handler, bytes32 salt, bytes staticInput) params, bool dispatch)',
  'function remove(bytes32 singleOrderHash)',
]);

const TWAP_DATA_ABI = [
  'tuple(address sellToken, address buyToken, address receiver, uint256 partSellAmount, uint256 minPartLimit, uint256 t0, uint256 n, uint256 t, uint256 span, bytes32 appData)',
];

export interface ISwapTwapStaticInput {
  sellToken: string;
  buyToken: string;
  receiver: string;
  partSellAmount: string;
  minPartLimit: string;
  t0: number;
  n: number;
  t: number;
  span: number;
  appData: string;
}

function isSameAddress(a?: string, b?: string) {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

function isZeroValue(value?: string) {
  if (!value) return true;
  try {
    return EthersBigNumber.from(value).isZero();
  } catch {
    return false;
  }
}

export function decodeTwapStaticInput(
  staticInput: string,
): ISwapTwapStaticInput {
  const [data] = defaultAbiCoder.decode(TWAP_DATA_ABI, staticInput) as [
    Record<string, unknown>,
  ];
  return {
    sellToken: String(data.sellToken),
    buyToken: String(data.buyToken),
    receiver: String(data.receiver),
    partSellAmount: String(data.partSellAmount),
    minPartLimit: String(data.minPartLimit),
    t0: Number(String(data.t0)),
    n: Number(String(data.n)),
    t: Number(String(data.t)),
    span: Number(String(data.span)),
    appData: String(data.appData),
  };
}

// Fail closed unless the create tx the server built registers exactly the
// schedule the user reviewed with the official TWAP handler.
export function assertTwapCreateTxMatchesQuote({
  tx,
  twapSalt,
  twapStaticInput,
  cowTwap,
  sellToken,
  buyToken,
  receiver,
}: {
  tx: ISwapTwapEvmTx;
  twapSalt: string;
  twapStaticInput: string;
  cowTwap: ISwapCowTwapQuoteCtx;
  sellToken: string;
  buyToken: string;
  receiver: string;
}) {
  const fail = (reason: string) => {
    throw new OneKeyLocalError(`TWAP create transaction rejected: ${reason}`);
  };
  if (!isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS)) {
    fail('unexpected contract');
  }
  if (!isZeroValue(tx.value)) {
    fail('unexpected value');
  }
  let decoded;
  try {
    decoded = composableCowInterface.decodeFunctionData('create', tx.data);
  } catch {
    fail('unexpected method');
  }
  const params = decoded?.params as
    | { handler: string; salt: string; staticInput: string }
    | undefined;
  if (!params || decoded?.dispatch !== true) {
    fail('unexpected params');
  }
  if (!isSameAddress(params?.handler, COW_TWAP_HANDLER_ADDRESS)) {
    fail('unexpected handler');
  }
  if (
    params?.salt.toLowerCase() !== twapSalt.toLowerCase() ||
    params?.staticInput.toLowerCase() !== twapStaticInput.toLowerCase()
  ) {
    fail('order identity mismatch');
  }
  const plan = decodeTwapStaticInput(twapStaticInput);
  const expectedBuyToken = buyToken || EVM_NATIVE_TOKEN_ADDRESS;
  if (
    !isSameAddress(plan.sellToken, sellToken) ||
    !isSameAddress(plan.buyToken, expectedBuyToken) ||
    !isSameAddress(plan.receiver, receiver)
  ) {
    fail('token or receiver mismatch');
  }
  if (
    plan.partSellAmount !== cowTwap.partSellAmount ||
    plan.minPartLimit !== cowTwap.minPartLimit ||
    plan.n !== cowTwap.numberOfParts ||
    plan.t !== cowTwap.timeBetweenParts ||
    plan.span !== 0 ||
    plan.appData.toLowerCase() !== cowTwap.appDataHash.toLowerCase()
  ) {
    fail('schedule mismatch');
  }
  return plan;
}

// The remove tx must target the official contract's `remove` method. The
// order hash itself comes from the server, which owns the order identity.
export function assertTwapRemoveTx(tx: ISwapTwapEvmTx) {
  const fail = (reason: string) => {
    throw new OneKeyLocalError(`TWAP remove transaction rejected: ${reason}`);
  };
  if (!isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS)) {
    fail('unexpected contract');
  }
  if (!isZeroValue(tx.value)) {
    fail('unexpected value');
  }
  try {
    composableCowInterface.decodeFunctionData('remove', tx.data);
  } catch {
    fail('unexpected method');
  }
}
