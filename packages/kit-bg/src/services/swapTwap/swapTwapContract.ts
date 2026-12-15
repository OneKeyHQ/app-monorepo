import { Interface, defaultAbiCoder } from '@ethersproject/abi';
import { BigNumber as EthersBigNumber } from '@ethersproject/bignumber';
import { keccak256 } from '@ethersproject/keccak256';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { wrappedTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import { COW_VAULT_RELAYER_ADDRESS } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapCowTwapQuoteCtx,
  ISwapTwapEvmTx,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

// Official deterministic CoW Protocol deployments verified across enabled TWAP
// chains (`evm--1`, `evm--42161`, `evm--8453`):
// - https://github.com/cowprotocol/composable-cow/blob/main/networks.json
// - https://github.com/cowprotocol/contracts/blob/main/networks.json
export const COMPOSABLE_COW_ADDRESS =
  '0xfdaFc9d1902f4e0b84f65F49f244b32b31013b74';
export const COW_TWAP_HANDLER_ADDRESS =
  '0x6cF1e9cA41f7611dEf408122793c358a3d11E5a5';
export const EVM_NATIVE_TOKEN_ADDRESS =
  '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
export const VERIFIED_COW_TWAP_NETWORK_IDS = new Set([
  'evm--1',
  'evm--42161',
  'evm--8453',
]);

const composableCowInterface = new Interface([
  'function create((address handler, bytes32 salt, bytes staticInput) params, bool dispatch)',
  'function remove(bytes32 singleOrderHash)',
]);

const TWAP_DATA_ABI = [
  'tuple(address sellToken, address buyToken, address receiver, uint256 partSellAmount, uint256 minPartLimit, uint256 t0, uint256 n, uint256 t, uint256 span, bytes32 appData)',
];

const CONDITIONAL_ORDER_PARAMS_ABI = [
  'tuple(address handler, bytes32 salt, bytes staticInput)',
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

export function isSameAddress(a?: string, b?: string) {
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

export function assertVerifiedTwapNetwork(networkId: string) {
  if (!VERIFIED_COW_TWAP_NETWORK_IDS.has(networkId)) {
    throw new OneKeyLocalError(`Unsupported TWAP network: ${networkId}`);
  }
}

export function resolveVerifiedTwapSpender(
  networkId: string,
  candidateSpender?: string,
): string {
  assertVerifiedTwapNetwork(networkId);
  if (
    candidateSpender &&
    !isSameAddress(candidateSpender, COW_VAULT_RELAYER_ADDRESS)
  ) {
    throw new OneKeyLocalError('TWAP approval rejected: unexpected spender');
  }
  return COW_VAULT_RELAYER_ADDRESS;
}

export function resolveVerifiedTwapWrappedToken(
  networkId: string,
  candidate?: ISwapToken,
): ISwapToken {
  assertVerifiedTwapNetwork(networkId);
  const entry = wrappedTokens.find((item) => item.networkId === networkId);
  if (!entry) {
    throw new OneKeyLocalError('TWAP wrap rejected: unsupported network');
  }
  if (
    candidate?.contractAddress &&
    !isSameAddress(candidate.contractAddress, entry.address)
  ) {
    throw new OneKeyLocalError(
      'TWAP wrap rejected: unexpected wrapper contract',
    );
  }
  return {
    name: candidate?.name ?? 'Wrapped Ether',
    symbol: candidate?.symbol ?? 'WETH',
    decimals: candidate?.decimals ?? 18,
    logoURI: candidate?.logoURI ?? entry.logo,
    ...candidate,
    networkId,
    contractAddress: entry.address,
    isNative: false,
  };
}

export function computeComposableCowOrderHash({
  handler = COW_TWAP_HANDLER_ADDRESS,
  twapSalt,
  twapStaticInput,
}: {
  handler?: string;
  twapSalt: string;
  twapStaticInput: string;
}): string {
  return keccak256(
    defaultAbiCoder.encode(CONDITIONAL_ORDER_PARAMS_ABI, [
      {
        handler,
        salt: twapSalt,
        staticInput: twapStaticInput,
      },
    ]),
  );
}

export function buildSwapTwapOrderId({
  networkId,
  userAddress,
  singleOrderHash,
}: {
  networkId: string;
  userAddress: string;
  singleOrderHash: string;
}): string {
  return `${networkId}:${userAddress.trim().toLowerCase()}:${singleOrderHash.toLowerCase()}`;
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

// Fail closed unless the create tx registers the exact locally reviewed tokens,
// total sell amount, and schedule on the verified ComposableCoW TWAP handler.
export function assertTwapCreateTxMatchesQuote({
  tx,
  twapSalt,
  twapStaticInput,
  cowTwap,
  sellToken,
  buyToken,
  receiver,
  networkId,
  expectedTotalSellBaseUnits,
  expectedNumberOfParts,
  expectedTimeBetweenParts,
}: {
  tx: ISwapTwapEvmTx;
  twapSalt: string;
  twapStaticInput: string;
  cowTwap: ISwapCowTwapQuoteCtx;
  sellToken: string;
  buyToken: string;
  receiver: string;
  networkId?: string;
  expectedTotalSellBaseUnits?: string;
  expectedNumberOfParts?: number;
  expectedTimeBetweenParts?: number;
}) {
  const fail = (reason: string) => {
    throw new OneKeyLocalError(`TWAP create transaction rejected: ${reason}`);
  };
  if (networkId) {
    assertVerifiedTwapNetwork(networkId);
  }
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
  const expectedN = expectedNumberOfParts ?? cowTwap.numberOfParts;
  const expectedT = expectedTimeBetweenParts ?? cowTwap.timeBetweenParts;
  if (
    plan.partSellAmount !== cowTwap.partSellAmount ||
    plan.minPartLimit !== cowTwap.minPartLimit ||
    plan.n !== expectedN ||
    cowTwap.numberOfParts !== expectedN ||
    plan.t !== expectedT ||
    cowTwap.timeBetweenParts !== expectedT ||
    plan.span !== 0 ||
    plan.appData.toLowerCase() !== cowTwap.appDataHash.toLowerCase()
  ) {
    fail('schedule mismatch');
  }
  if (expectedTotalSellBaseUnits !== undefined) {
    const expectedPartSell = EthersBigNumber.from(
      expectedTotalSellBaseUnits,
    ).div(expectedN);
    if (!EthersBigNumber.from(plan.partSellAmount).eq(expectedPartSell)) {
      fail('sell total mismatch');
    }
  }
  return plan;
}

// Fail closed unless the remove tx calls ComposableCoW.remove with the exact
// singleOrderHash derived locally from the selected order's salt & staticInput.
export function assertTwapRemoveTx(
  tx: ISwapTwapEvmTx,
  expectedSingleOrderHash: string,
) {
  const fail = (reason: string) => {
    throw new OneKeyLocalError(`TWAP remove transaction rejected: ${reason}`);
  };
  if (!isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS)) {
    fail('unexpected contract');
  }
  if (!isZeroValue(tx.value)) {
    fail('unexpected value');
  }
  let decoded;
  try {
    decoded = composableCowInterface.decodeFunctionData('remove', tx.data);
  } catch {
    fail('unexpected method');
  }
  const decodedHash = String(decoded?.singleOrderHash ?? decoded?.[0] ?? '');
  if (
    !expectedSingleOrderHash ||
    decodedHash.toLowerCase() !== expectedSingleOrderHash.toLowerCase()
  ) {
    fail('order hash mismatch');
  }
}
