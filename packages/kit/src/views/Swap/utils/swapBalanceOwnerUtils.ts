import type { ISwapSelectedTokenBalanceMeta } from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import { isSwapOrBridgeQuoteType } from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import type {
  ESwapTabSwitchType,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { getTokenIdentityKey } from '../hooks/swapStockChannelUtils';

/** Token metadata without the fields that belong to one account. */
export function stripSwapTokenAccountFields(token: ISwapToken): ISwapToken {
  const {
    balanceParsed: _balanceParsed,
    fiatValue: _fiatValue,
    accountAddress: _accountAddress,
    reservationValue: _reservationValue,
    ...metadata
  } = token;
  return metadata;
}

export interface ISwapBalanceOwner {
  tokenKey: string;
  // Only ever compared with itself.
  accountAddress: string;
  // Network-agnostic account identity the figure was fetched for.
  accountIdentity?: string;
}

function getBalanceOwnerAddress(accountAddress: string, networkId?: string) {
  return isXmrSwapNetwork(networkId)
    ? accountAddress
    : accountAddress.toLowerCase();
}

// Identity of the account a stored balance belongs to. Deliberately
// network-agnostic: switching the wallet network keeps the same indexed
// account and must keep its figure (the address comparison covers the
// cross-network case once it resolves), while a different wallet or indexed/db
// account must not inherit the previous account's figure before the
// cross-network lookup lands.
export function buildSwapBalanceAccountIdentity(activeAccount?: {
  wallet?: { id?: string };
  indexedAccount?: { id?: string };
  dbAccount?: { id?: string };
  account?: { id?: string };
}) {
  const walletId = activeAccount?.wallet?.id;
  const accountId =
    activeAccount?.indexedAccount?.id ??
    activeAccount?.dbAccount?.id ??
    activeAccount?.account?.id;
  const parts = [walletId, accountId].filter((part): part is string => !!part);
  if (!parts.length) return undefined;
  return parts.join('|');
}

// Identity of the balance stored for one side: the token plus the account it
// was fetched for. Any reload for the same owner is a refresh and must keep the
// current figure; a different owner is a new selection and must clear it.
export function buildSwapBalanceOwner({
  token,
  accountAddress,
  accountIdentity,
}: {
  token?: ISwapToken;
  accountAddress?: string;
  accountIdentity?: string;
}): ISwapBalanceOwner | undefined {
  const tokenKey = getTokenIdentityKey(token);
  if (!tokenKey || !accountAddress) return undefined;
  return {
    tokenKey,
    accountAddress: getBalanceOwnerAddress(accountAddress, token?.networkId),
    accountIdentity,
  };
}

export function isSameSwapBalanceOwner(
  stored: Pick<
    ISwapSelectedTokenBalanceMeta,
    'tokenKey' | 'accountAddress' | 'accountIdentity'
  >,
  owner: ISwapBalanceOwner | undefined,
): boolean {
  return (
    !!owner &&
    stored.tokenKey === owner.tokenKey &&
    stored.accountAddress === owner.accountAddress &&
    (!owner.accountIdentity || stored.accountIdentity === owner.accountIdentity)
  );
}

export interface IResolveVerifiedSwapBalanceParams {
  balance: string | undefined;
  balanceMeta: ISwapSelectedTokenBalanceMeta;
  token?: ISwapToken;
  accountAddress?: string;
  // Current active account identity (buildSwapBalanceAccountIdentity); a
  // mismatch drops the figure even while the address lookup is pending.
  accountIdentity?: string;
  isAddressInfoReady: boolean;
  // An explicit source can change addresses within the same indexed account.
  isSourceAccountUnresolved?: boolean;
}

// The stored balance as the current selection may read it, or undefined when
// it must count as "not loaded": a fetch fallback (`unverified`), or a figure
// that belongs to another token or account. Selecting a new From token only
// swaps the token atom; the balance atom keeps the previous token's figure
// until the debounced detail reload clears it, so without this check a loaded
// zero would offer "Deposit to Trade" for a token the user may well hold.
// While a cross-network account lookup is pending the current address is
// unknown (or still the previous network's), so the account identity decides
// instead: the same account keeps the figure (alternationToken carries it
// across without flickering), another account drops it.
export function resolveVerifiedSwapBalance({
  balance,
  balanceMeta,
  token,
  accountAddress,
  accountIdentity,
  isAddressInfoReady,
  isSourceAccountUnresolved,
}: IResolveVerifiedSwapBalanceParams): string | undefined {
  if (isSourceAccountUnresolved || balanceMeta.unverified) return undefined;
  const tokenKey = getTokenIdentityKey(token);
  if (!tokenKey || balanceMeta.tokenKey !== tokenKey) return undefined;
  if (accountIdentity && balanceMeta.accountIdentity !== accountIdentity) {
    return undefined;
  }
  if (
    isAddressInfoReady &&
    (!accountAddress ||
      balanceMeta.accountAddress !==
        getBalanceOwnerAddress(accountAddress, token?.networkId))
  ) {
    return undefined;
  }
  return balance;
}

// A balance is a raw amount times the token's multiplier. Only Wallet knows a
// SOL/TON contract token's multiplier, and the Swap token list may send that
// token's balance already scaled, so until the token carries a multiplier its
// display balance is unknown: the balance row shows no number and Max/stages
// have nothing to fill. Wallet's answer sets the multiplier and raw balance
// together, which is why a number on screen never has to be replaced later.
export function isSwapBalanceScaleUnknown(
  token:
    | Pick<
        ISwapToken,
        'networkId' | 'contractAddress' | 'isNative' | 'balanceMultiplier'
      >
    | undefined,
  swapType: ESwapTabSwitchType,
): boolean {
  return Boolean(
    token &&
    !token.isNative &&
    isSwapOrBridgeQuoteType(swapType) &&
    tokenRebaseUtils.needsBalanceMultiplierLookup(token),
  );
}
