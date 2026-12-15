import { Interface, defaultAbiCoder } from '@ethersproject/abi';
import { BigNumber as EthersBigNumber } from '@ethersproject/bignumber';
import { keccak256 } from '@ethersproject/keccak256';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { wrappedTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_VAULT_RELAYER_ADDRESS,
} from '@onekeyhq/shared/types/swap/twapTypes';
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

const composableCowInterface = new Interface([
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

const registerFromShedInterface = new Interface([
  'function registerFromShed((address handler, uint96 authEpoch, address funder, address owner, bytes32 salt, bytes staticInput) schedule) returns (bytes32)',
]);

const revokeFromShedInterface = new Interface([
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
  fail: (reason: string) => never,
): ICreateParams {
  let calls: IShedCall[];
  try {
    const decoded = isSameAddress(tx.to, COW_SHED_FACTORY_ADDRESS)
      ? shedHooksInterface.decodeFunctionData('executeOwnHooks', tx.data)
      : shedHooksInterface.decodeFunctionData('trustedExecuteHooks', tx.data);
    calls = readShedCalls(decoded as { calls?: IShedCall[] });
  } catch {
    fail(
      isSameAddress(tx.to, COW_SHED_FACTORY_ADDRESS)
        ? 'unexpected method'
        : 'unexpected contract',
    );
  }
  let createParams: ICreateParams | undefined;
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
      try {
        registerFromShedInterface.decodeFunctionData(
          'registerFromShed',
          call.callData,
        );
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
  const registerCall = calls.find((call) =>
    isSameAddress(call.target, COMPOSABLE_COW_POLLER_ADDRESS),
  );
  if (!registerCall) {
    fail('unexpected call');
  }
  const decodedRegister = registerFromShedInterface.decodeFunctionData(
    'registerFromShed',
    registerCall.callData,
  );
  const schedule = (decodedRegister.schedule ?? decodedRegister[0]) as {
    handler: string;
    salt: string;
    staticInput: string;
  };
  if (
    !isSameAddress(schedule.handler, COW_TWAP_HANDLER_ADDRESS) ||
    schedule.salt.toLowerCase() !== createParams.salt.toLowerCase() ||
    schedule.staticInput.toLowerCase() !==
      createParams.staticInput.toLowerCase()
  ) {
    fail('order identity mismatch');
  }
  return createParams;
}
// total sell amount, and schedule on the verified ComposableCoW TWAP handler.
// Build-tx replaces the quote's placeholder pollFunds hook, so appData is only
// required to be a bytes32. The other schedule fields still have to match.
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
  if (!isZeroValue(tx.value)) {
    fail('unexpected value');
  }
  const params = isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS)
    ? decodeCreateCall(tx.data)
    : readBundledCreateParams(tx, sellToken, fail);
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
    !/^0x[0-9a-fA-F]{64}$/.test(plan.appData)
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

function decodeBundledRemoveHash(
  tx: ISwapTwapEvmTx,
  fail: (reason: string) => never,
  expectedPollerRevoke?: { funder: string; salt: string },
): string {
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
  if (calls.length < 1 || calls.length > 2) {
    fail('unexpected call');
  }
  let removeHash = '';
  let sawRevoke = false;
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
      if (sawRevoke) {
        fail('unexpected call');
      }
      sawRevoke = true;
      let decodedRevoke: {
        handler?: string;
        funder?: string;
        salt?: string;
      };
      try {
        decodedRevoke = revokeFromShedInterface.decodeFunctionData(
          'revokeFromShed',
          call.callData,
        ) as {
          handler?: string;
          funder?: string;
          salt?: string;
        };
      } catch {
        fail('unexpected call');
      }
      const handler = String(decodedRevoke.handler ?? '');
      const funder = String(decodedRevoke.funder ?? '');
      const salt = String(decodedRevoke.salt ?? '');
      if (
        !isSameAddress(handler, COW_TWAP_HANDLER_ADDRESS) ||
        (expectedPollerRevoke &&
          (!isSameAddress(funder, expectedPollerRevoke.funder) ||
            salt.toLowerCase() !== expectedPollerRevoke.salt.toLowerCase()))
      ) {
        fail('unexpected call');
      }
    } else {
      fail('unexpected call');
    }
  }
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
  expectedPollerRevoke?: { funder: string; salt: string },
) {
  const fail = (reason: string) => {
    throw new OneKeyLocalError(`TWAP remove transaction rejected: ${reason}`);
  };
  if (!isZeroValue(tx.value)) {
    fail('unexpected value');
  }
  const decodedHash = isSameAddress(tx.to, COMPOSABLE_COW_ADDRESS)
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
