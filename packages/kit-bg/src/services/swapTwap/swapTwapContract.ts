import { Interface, defaultAbiCoder } from '@ethersproject/abi';
import { getCreate2Address } from '@ethersproject/address';
import { BigNumber as EthersBigNumber } from '@ethersproject/bignumber';
import { HashZero } from '@ethersproject/constants';
import { keccak256 } from '@ethersproject/keccak256';
import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import {
  getSwapTwapMinPartLimit,
  isSwapTwapProtectionPercentInRange,
  isValidTokenDecimals,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { wrappedTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_VAULT_RELAYER_ADDRESS,
  SWAP_TWAP_MAX_PARTS,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapCowTwapQuoteCtx,
  ISwapTwapEvmTx,
  ISwapTwapLocalOrder,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

// Official deterministic CoW Protocol deployments verified across enabled TWAP
// chains (`evm--1`, `evm--42161`, `evm--8453`):
// - https://github.com/cowprotocol/composable-cow/blob/main/networks.json
// - https://github.com/cowprotocol/contracts/blob/main/networks.json
export const COMPOSABLE_COW_ADDRESS =
  '0xfdaFc9d1902f4e0b84f65F49f244b32b31013b74';
export const COW_SHED_FACTORY_ADDRESS =
  '0x221c28Ec177CF7da6f837DfD0052Ba8F265Fb4CA';
export { COMPOSABLE_COW_POLLER_ADDRESS };
export const COW_TWAP_HANDLER_ADDRESS =
  '0x6cF1e9cA41f7611dEf408122793c358a3d11E5a5';
export const EVM_NATIVE_TOKEN_ADDRESS =
  '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
export const VERIFIED_COW_TWAP_NETWORK_IDS = new Set([
  'evm--1',
  'evm--42161',
  'evm--8453',
]);
// The native token and its wrapper are ETH and WETH on each of these networks.
const VERIFIED_ETH_DECIMALS = 18;

/** Whether the order contract treats this token as ETH. The address decides. */
export function isNativeTwapToken(token: ISwapToken) {
  return (
    !token.contractAddress ||
    isSameAddress(token.contractAddress, EVM_NATIVE_TOKEN_ADDRESS)
  );
}

/** The precision of ETH and WETH. Other tokens need a contract read. */
export function getKnownTwapDecimals(token: ISwapToken): number | undefined {
  const isEthOrWeth =
    VERIFIED_COW_TWAP_NETWORK_IDS.has(token.networkId) &&
    (isNativeTwapToken(token) ||
      wrappedTokens.some(
        (item) =>
          item.networkId === token.networkId &&
          isSameAddress(item.address, token.contractAddress),
      ));
  return isEthOrWeth ? VERIFIED_ETH_DECIMALS : undefined;
}

/**
 * Corrects what the address already tells about a token, before any amount is
 * shifted by its precision.
 */
export function withVerifiedTwapToken(token: ISwapToken): ISwapToken {
  const isNative = isNativeTwapToken(token);
  return {
    ...token,
    isNative,
    symbol: isNative ? 'ETH' : token.symbol,
    decimals: getKnownTwapDecimals(token) ?? token.decimals,
  };
}

export function assertTwapDecimalsMatch(token: ISwapToken, decimals: number) {
  if (!isValidTokenDecimals(token.decimals) || token.decimals !== decimals) {
    throw new OneKeyLocalError(
      'TWAP order rejected: unexpected token precision',
    );
  }
}

/**
 * The review already showed this token with its precision and native flag.
 * Correcting them now would sign something else, so reject instead.
 */
export function assertVerifiedTwapToken(token: ISwapToken) {
  const verified = withVerifiedTwapToken(token);
  assertTwapDecimalsMatch(token, verified.decimals);
  if (Boolean(token.isNative) !== verified.isNative) {
    throw new OneKeyLocalError('TWAP order rejected: unexpected native token');
  }
  // The review multiplies the shown amount. The order is signed without it.
  if (
    !tokenRebaseUtils.equalBalanceMultipliers(
      token.balanceMultiplier,
      undefined,
    )
  ) {
    throw new OneKeyLocalError(
      'TWAP order rejected: unexpected amount scaling',
    );
  }
}

/**
 * Whether a listed order's tokens are the ones that its contract trades. The
 * contract never sells ETH, so a native sell token means a missing address. A
 * missing buy address means ETH only if the contract or the native flag says so.
 */
export function isTwapOrderPair(
  fromToken: ISwapToken,
  toToken: ISwapToken,
  order?: Partial<Pick<ISwapTwapStaticInput, 'sellToken' | 'buyToken'>>,
) {
  const flaggedNative =
    toToken.isNative === true ? EVM_NATIVE_TOKEN_ADDRESS : undefined;
  return (
    !isNativeTwapToken(fromToken) &&
    isSameAddress(
      fromToken.contractAddress,
      order?.sellToken || fromToken.contractAddress,
    ) &&
    isSameAddress(
      toToken.contractAddress || EVM_NATIVE_TOKEN_ADDRESS,
      order?.buyToken || toToken.contractAddress || flaggedNative,
    )
  );
}

// ComposableCoW uses a different deployment from the default CoW Shed.
// CoW Shed 2.1.0, proxyOf and deployment constants from the official SDK.
// https://github.com/cowprotocol/cow-sdk/blob/c72639620732aefc79327bce10528f60f2e6e26e/packages/cow-shed/src/const.ts#L19-L41
/*
MIT License

Copyright (c) 2021 Gnosis Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
const SHED_PROXY_INIT_CODE =
  '0x60a03461009557601f61033d38819003918201601f19168301916001600160401b0383118484101761009957808492604094855283398101031261009557610052602061004b836100ad565b92016100ad565b6080527f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc5560405161027b90816100c28239608051818181608b01526101750152f35b5f80fd5b634e487b7160e01b5f52604160045260245ffd5b51906001600160a01b03821682036100955756fe60806040526004361015610018575b3661019757610197565b5f3560e01c8063025b22bc146100375763f851a4400361000e57610116565b346101125760207ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc3601126101125760043573ffffffffffffffffffffffffffffffffffffffff81169081810361011257337f000000000000000000000000000000000000000000000000000000000000000073ffffffffffffffffffffffffffffffffffffffff160361010d577f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc557fbc7cd75a20ee27fd9adebab32041f755214dbc6bffa90cc0225b39da2e5c2d3b5f80a2005b61023d565b5f80fd5b34610112575f7ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc36011261011257602061014e61016c565b73ffffffffffffffffffffffffffffffffffffffff60405191168152f35b33300361010d577f000000000000000000000000000000000000000000000000000000000000000090565b60ff7f68df44b1011761f481358c0f49a711192727fb02c377d697bcb0ea8ff8393ac0541615806101f0575b1561023d577ff92ee8a9000000000000000000000000000000000000000000000000000000005f5260045ffd5b507fc4d66de8000000000000000000000000000000000000000000000000000000007fffffffff000000000000000000000000000000000000000000000000000000005f351614156101c3565b5f807f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc54368280378136915af43d5f803e15610277573d5ff35b3d5ffd';
const SHED_IMPLEMENTATION = '0xf0d400089d5b9faca64e3422ad6614546587cffb';

export function getTwapShed(funder: string) {
  const args = defaultAbiCoder.encode(
    ['address', 'address'],
    [SHED_IMPLEMENTATION, funder],
  );
  return getCreate2Address(
    COW_SHED_FACTORY_ADDRESS,
    defaultAbiCoder.encode(['address'], [funder]),
    keccak256(SHED_PROXY_INIT_CODE + args.slice(2)),
  );
}

// ComposableCowPoller._scheduleId deliberately excludes authEpoch and staticInput.
export function getTwapScheduleId(funder: string, salt: string) {
  return keccak256(
    defaultAbiCoder.encode(
      ['address', 'address', 'address', 'bytes32'],
      [funder, COW_TWAP_HANDLER_ADDRESS, getTwapShed(funder), salt],
    ),
  );
}

export const composableCowInterface = new Interface([
  'event ConditionalOrderCreated(address indexed owner, (address handler, bytes32 salt, bytes staticInput) params)',
  'function create((address handler, bytes32 salt, bytes staticInput) params, bool dispatch)',
  'function remove(bytes32 singleOrderHash)',
]);

const shedHooksInterface = new Interface([
  'function executeOwnHooks((address target, uint256 value, bytes callData, bool allowFailure, bool isDelegateCall)[] calls)',
  'function trustedExecuteHooks((address target, uint256 value, bytes callData, bool allowFailure, bool isDelegateCall)[] calls)',
]);

const erc20ApproveInterface = new Interface([
  'function approve(address spender, uint256 amount) returns (bool)',
]);

const pollerInterface = new Interface([
  'function pollFunds(bytes32 scheduleId)',
  'function registerFromShed((address handler, uint96 authEpoch, address funder, address owner, bytes32 salt, bytes staticInput) schedule) returns (bytes32)',
  'function revokeFromShed(address handler, address funder, address owner, bytes32 salt, uint96 authEpoch) returns (bytes32)',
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

// Also compares unchecked server values, so any type is accepted.
export function isSameAddress(a: unknown, b: unknown) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a !== '' &&
    a.toLowerCase() === b.toLowerCase()
  );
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

const VERIFIED_TWAP_SPENDERS = [
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_VAULT_RELAYER_ADDRESS,
];

export function resolveVerifiedTwapSpender(
  networkId: string,
  candidateSpender?: string,
): string {
  assertVerifiedTwapNetwork(networkId);
  if (!candidateSpender) {
    return COMPOSABLE_COW_POLLER_ADDRESS;
  }
  const matched = VERIFIED_TWAP_SPENDERS.find((spender) =>
    isSameAddress(spender, candidateSpender),
  );
  if (!matched) {
    throw new OneKeyLocalError('TWAP approval rejected: unexpected spender');
  }
  return matched;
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
    logoURI: candidate?.logoURI ?? entry.logo,
    ...candidate,
    networkId,
    contractAddress: entry.address,
    decimals: VERIFIED_ETH_DECIMALS,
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

/** The terms that an order's ID was derived from, if the order has them. */
export function readVerifiedTwapPlan(
  order: ISwapTwapLocalOrder,
): ISwapTwapStaticInput | undefined {
  const { id, networkId, userAddress, twapSalt, twapStaticInput } = order;
  try {
    const singleOrderHash = computeComposableCowOrderHash({
      twapSalt,
      twapStaticInput,
    });
    return id ===
      buildSwapTwapOrderId({ networkId, userAddress, singleOrderHash })
      ? decodeTwapStaticInput(twapStaticInput)
      : undefined;
  } catch {
    return undefined;
  }
}

type IShedCall = {
  target: string;
  value: EthersBigNumber | string;
  callData: string;
  allowFailure: boolean;
  isDelegateCall: boolean;
};

type ICreateParams = {
  handler: string;
  salt: string;
  staticInput: string;
  dispatch: boolean;
};

function readShedCalls(decoded: { calls?: IShedCall[] }) {
  // ethers Result is an Array, so the named `calls` field has to be read
  // explicitly. Treating the Result itself as the list makes the first
  // element the whole bundle and every setup tx looks like an unexpected call.
  return Array.from(decoded.calls ?? []);
}

function decodeCreateCall(callData: string): ICreateParams | undefined {
  try {
    const decoded = composableCowInterface.decodeFunctionData(
      'create',
      callData,
    );
    const params = decoded?.params as
      | { handler: string; salt: string; staticInput: string }
      | undefined;
    if (!params) return undefined;
    return {
      handler: params.handler,
      salt: params.salt,
      staticInput: params.staticInput,
      dispatch: decoded.dispatch === true,
    };
  } catch {
    return undefined;
  }
}

function decodeRemoveCall(callData: string): string | undefined {
  try {
    const decoded = composableCowInterface.decodeFunctionData(
      'remove',
      callData,
    );
    return String(decoded?.singleOrderHash ?? decoded?.[0] ?? '');
  } catch {
    return undefined;
  }
}

// An EOA setup tx is a CoW Shed bundle. The ComposableCoW create sits inside it.
function readBundledCreateParams(
  tx: ISwapTwapEvmTx,
  sellToken: string,
  funder: string,
  fail: (reason: string) => never,
): ICreateParams {
  const shed = getTwapShed(funder);
  const factory = isSameAddress(tx.to, COW_SHED_FACTORY_ADDRESS);
  if (!factory && !isSameAddress(tx.to, shed)) fail('unexpected contract');
  let calls: IShedCall[];
  try {
    const decoded = factory
      ? shedHooksInterface.decodeFunctionData('executeOwnHooks', tx.data)
      : shedHooksInterface.decodeFunctionData('trustedExecuteHooks', tx.data);
    calls = readShedCalls(decoded as { calls?: IShedCall[] });
  } catch {
    fail('unexpected method');
  }
  let createParams: ICreateParams | undefined;
  let schedule:
    | {
        handler: string;
        authEpoch: EthersBigNumber;
        funder: string;
        owner: string;
        salt: string;
        staticInput: string;
      }
    | undefined;
  for (const call of calls) {
    const value = call.value?.toString?.() ?? String(call.value);
    if (!isZeroValue(value) || call.allowFailure || call.isDelegateCall) {
      fail('unexpected call');
    }
    if (isSameAddress(call.target, COMPOSABLE_COW_ADDRESS)) {
      if (createParams) {
        fail('unexpected call');
      }
      const decoded = decodeCreateCall(call.callData);
      if (!decoded) {
        fail('unexpected method');
      }
      createParams = decoded;
    } else if (isSameAddress(call.target, COMPOSABLE_COW_POLLER_ADDRESS)) {
      if (schedule) fail('unexpected call');
      try {
        const decoded = pollerInterface.decodeFunctionData(
          'registerFromShed',
          call.callData,
        );
        schedule = decoded.schedule;
      } catch {
        fail('unexpected call');
      }
    } else if (sellToken && isSameAddress(call.target, sellToken)) {
      try {
        const decoded = erc20ApproveInterface.decodeFunctionData(
          'approve',
          call.callData,
        );
        const spender = String(decoded.spender ?? decoded[0]);
        const amount = EthersBigNumber.from(decoded.amount ?? decoded[1]);
        const max = EthersBigNumber.from(2).pow(256).sub(1);
        if (
          !isSameAddress(spender, COW_VAULT_RELAYER_ADDRESS) ||
          (!amount.isZero() && !amount.eq(max))
        ) {
          fail('unexpected call');
        }
      } catch {
        fail('unexpected call');
      }
    } else {
      fail('unexpected call');
    }
  }
  if (!createParams) {
    fail('unexpected method');
  }
  if (
    !schedule ||
    !schedule.authEpoch.isZero() ||
    !isSameAddress(schedule.funder, funder) ||
    !isSameAddress(schedule.owner, shed) ||
    !isSameAddress(schedule.handler, COW_TWAP_HANDLER_ADDRESS) ||
    schedule.salt.toLowerCase() !== createParams.salt.toLowerCase() ||
    schedule.staticInput.toLowerCase() !==
      createParams.staticInput.toLowerCase()
  ) {
    fail('order identity mismatch');
  }
  return createParams;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pollFundsHook(scheduleId: string) {
  return {
    target: COMPOSABLE_COW_POLLER_ADDRESS,
    callData: pollerInterface.encodeFunctionData('pollFunds', [scheduleId]),
    gasLimit: '350000',
    dappId: 'cow-swap://libs/hook-dapp-lib/twap/eoa-poll-funds',
  };
}

// Only the pollFunds placeholder changes when the build assigns a fresh salt.
// Keep the quote's fee, referrer and all other metadata in the commitment.
function getShedAppDataHash(
  { fullAppData, appDataHash }: ISwapCowTwapQuoteCtx,
  scheduleId: string,
  fail: (reason: string) => never,
) {
  let doc: unknown;
  try {
    doc = JSON.parse(fullAppData);
  } catch {
    fail('invalid quoted app data');
  }
  if (
    !isRecord(doc) ||
    !isRecord(doc.metadata) ||
    !isRecord(doc.metadata.hooks) ||
    stringUtils.stableStringify(doc) !== fullAppData ||
    keccak256(Buffer.from(fullAppData, 'utf8')) !== appDataHash.toLowerCase() ||
    stringUtils.stableStringify(doc.metadata.hooks.pre) !==
      stringUtils.stableStringify([pollFundsHook(HashZero)])
  ) {
    fail('invalid quoted app data');
  }
  doc.metadata.hooks.pre = [pollFundsHook(scheduleId)];
  return keccak256(Buffer.from(stringUtils.stableStringify(doc), 'utf8'));
}

// The create check below compares the order with the quote's own minimum per
// part, so that minimum is checked here against what the user reviewed: at least
// what the chosen protection leaves, at most the quoted amount. A percent the
// form does not offer would only lower that bound, so it is rejected too.
export function assertTwapMinPartLimitInRange({
  cowTwap,
  toAmount,
  toDecimals,
  priceProtectionPercent,
}: {
  cowTwap: ISwapCowTwapQuoteCtx;
  toAmount: string;
  toDecimals: number;
  priceProtectionPercent: number;
}) {
  const minPartLimit = new BigNumber(cowTwap.minPartLimit);
  const limitAt = (percent: number) =>
    getSwapTwapMinPartLimit({
      toAmount,
      toDecimals,
      priceProtectionPercent: percent,
      numberOfParts: cowTwap.numberOfParts,
    });
  if (
    !isSwapTwapProtectionPercentInRange(priceProtectionPercent) ||
    !minPartLimit.gt(0) ||
    !minPartLimit.gte(limitAt(priceProtectionPercent)) ||
    !minPartLimit.lte(limitAt(0))
  ) {
    throw new OneKeyLocalError('TWAP quote rejected: minimum out of range');
  }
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
  funder,
  expectedSpender,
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
  funder: string;
  expectedSpender: string;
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
  if (!isZeroValue(tx.value)) {
    fail('unexpected value');
  }
  const isDirect = isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS);
  const params = isDirect
    ? decodeCreateCall(tx.data)
    : readBundledCreateParams(tx, sellToken, funder, fail);
  if (!params || !params.dispatch) {
    fail(params ? 'unexpected params' : 'unexpected method');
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
  if (
    !isSameAddress(
      expectedSpender,
      isDirect ? COW_VAULT_RELAYER_ADDRESS : COMPOSABLE_COW_POLLER_ADDRESS,
    )
  ) {
    fail('approval spender does not match funding route');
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
    plan.span !== 0
  ) {
    fail('schedule mismatch');
  }
  const expectedAppData = isDirect
    ? cowTwap.appDataHash
    : getShedAppDataHash(cowTwap, getTwapScheduleId(funder, twapSalt), fail);
  if (plan.appData.toLowerCase() !== expectedAppData.toLowerCase()) {
    fail('app data mismatch');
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

export const SETTLEMENT_ADDRESS = '0x9008D19f58AAbD9eD0D60971565AA8510560ab41';
const settlement = new Interface(['function invalidateOrder(bytes orderUid)']);

function readInvalidationUid(callData: string) {
  try {
    const [uid] = settlement.decodeFunctionData('invalidateOrder', callData);
    if (
      typeof uid === 'string' &&
      /^0x[0-9a-f]{112}$/i.test(uid) &&
      settlement.encodeFunctionData('invalidateOrder', [uid]) ===
        callData.toLowerCase()
    )
      return uid.toLowerCase();
  } catch {
    return undefined;
  }
  return undefined;
}

type IExpectedPollerRevoke = {
  isPartUid?: (uid: string) => boolean;
  funder: string;
  salt?: string;
  owner?: string;
  authEpoch?: string;
};

function decodeBundledRemoveHash(
  tx: ISwapTwapEvmTx,
  fail: (reason: string) => never,
  expectedPollerRevoke?: IExpectedPollerRevoke,
): string {
  if (
    !expectedPollerRevoke ||
    !isSameAddress(tx.to, getTwapShed(expectedPollerRevoke.funder))
  )
    fail('unexpected contract');
  let calls: IShedCall[];
  try {
    const decoded = shedHooksInterface.decodeFunctionData(
      'trustedExecuteHooks',
      tx.data,
    );
    calls = readShedCalls(decoded as { calls?: IShedCall[] });
  } catch {
    fail('unexpected contract');
  }
  if (calls.length < 1 || calls.length > SWAP_TWAP_MAX_PARTS + 2) {
    fail('unexpected call');
  }
  let removeHash = '';
  let sawRevoke = false;
  const invalidated = new Set<string>();
  for (const call of calls) {
    const value = call.value?.toString?.() ?? String(call.value);
    if (!isZeroValue(value) || call.allowFailure || call.isDelegateCall) {
      fail('unexpected call');
    }
    if (isSameAddress(call.target, COMPOSABLE_COW_ADDRESS)) {
      if (removeHash) {
        fail('unexpected call');
      }
      const hash = decodeRemoveCall(call.callData);
      if (!hash) {
        fail('unexpected method');
      }
      removeHash = hash;
    } else if (isSameAddress(call.target, COMPOSABLE_COW_POLLER_ADDRESS)) {
      if (sawRevoke || removeHash) {
        fail('unexpected call');
      }
      sawRevoke = true;
      let decodedRevoke;
      try {
        decodedRevoke = pollerInterface.decodeFunctionData(
          'revokeFromShed',
          call.callData,
        );
      } catch {
        fail('unexpected call');
      }
      const handler = String(decodedRevoke.handler ?? '');
      const funder = String(decodedRevoke.funder ?? '');
      const salt = String(decodedRevoke.salt ?? '');
      if (
        !isSameAddress(handler, COW_TWAP_HANDLER_ADDRESS) ||
        !isSameAddress(decodedRevoke.owner, tx.to) ||
        !isSameAddress(funder, expectedPollerRevoke.funder) ||
        String(decodedRevoke.authEpoch) !== expectedPollerRevoke.authEpoch ||
        !expectedPollerRevoke.salt ||
        salt.toLowerCase() !== expectedPollerRevoke.salt.toLowerCase()
      ) {
        fail('unexpected call');
      }
    } else if (removeHash && isSameAddress(call.target, SETTLEMENT_ADDRESS)) {
      const uid = readInvalidationUid(call.callData);
      if (
        !uid ||
        invalidated.has(uid) ||
        !expectedPollerRevoke.isPartUid?.(uid)
      )
        fail('unexpected call');
      invalidated.add(uid);
    } else {
      fail('unexpected call');
    }
  }
  if (expectedPollerRevoke.authEpoch !== undefined && !sawRevoke)
    fail('missing revoke');
  if (!removeHash) {
    fail('unexpected method');
  }
  return removeHash;
}

// Fail closed unless the remove tx calls ComposableCoW.remove with the exact
// singleOrderHash derived locally from the selected order's salt & staticInput.
// A shed bundle may also revoke the Poller schedule for that same salt.
export function assertTwapRemoveTx(
  tx: ISwapTwapEvmTx,
  expectedSingleOrderHash: string,
  expectedPollerRevoke?: IExpectedPollerRevoke,
) {
  const fail = (reason: string) => {
    throw new OneKeyLocalError(`TWAP remove transaction rejected: ${reason}`);
  };
  if (!isZeroValue(tx.value)) {
    fail('unexpected value');
  }
  const isDirect = isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS);
  if (
    expectedPollerRevoke?.owner !== undefined &&
    !isSameAddress(
      expectedPollerRevoke.owner,
      isDirect ? expectedPollerRevoke.funder : tx.to,
    )
  ) {
    fail('order owner mismatch');
  }
  const decodedHash = isDirect
    ? decodeRemoveCall(tx.data)
    : decodeBundledRemoveHash(tx, fail, expectedPollerRevoke);
  if (
    !decodedHash ||
    !expectedSingleOrderHash ||
    decodedHash.toLowerCase() !== expectedSingleOrderHash.toLowerCase()
  ) {
    fail(decodedHash ? 'order hash mismatch' : 'unexpected method');
  }
}
