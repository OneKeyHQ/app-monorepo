import type { IAccountManualCreatingAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  ESwapAlertActionType,
  ESwapDirectionType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapAlertState,
  ISwapCreateAddressAction,
} from '@onekeyhq/shared/types/swap/types';

// What these helpers read of one side's useSwapAddressInfo().
interface ISwapSideAddressInfo {
  networkId: string | undefined;
  address: string | undefined;
  isAddressInfoReady: boolean;
  // The address lookup has ended, a failed one included. A failed lookup
  // never becomes ready, and nothing may wait on it.
  isRecipientValidationReady: boolean;
  // The user enters the receive address ("send to another address"): the
  // wallet's own address on that network is not needed, so never created.
  usesCustomRecipient: boolean;
  accountInfo:
    | { wallet?: { id: string }; indexedAccount?: { id: string } }
    | undefined;
}

interface ISwapTradeSides {
  fromToken: { networkId: string } | undefined;
  toToken: { networkId: string } | undefined;
  from: ISwapSideAddressInfo;
  to: ISwapSideAddressInfo;
}

// Network a side trades on, as the warning check names it in a marker.
function getSideNetworkId(
  side: ISwapSideAddressInfo,
  token: { networkId: string } | undefined,
): string | undefined {
  return side.networkId || token?.networkId;
}

// Markers are refreshed by an async check, so one can outlive a token or
// account switch. It belongs to a side only while that side is still on the
// marker's network and account: a stale one would create the address for the
// account the user just left.
function isMarkerForSide(
  marker: ISwapCreateAddressAction,
  side: ISwapSideAddressInfo,
  token: { networkId: string } | undefined,
): boolean {
  return (
    getSideNetworkId(side, token) === marker.account.networkId &&
    side.accountInfo?.wallet?.id === marker.account.walletId &&
    side.accountInfo?.indexedAccount?.id === marker.account.indexedAccountId
  );
}

// The warning check leaves one copy-less marker per side that lacks an
// address.
function readCreateAddressMarkers(
  alerts: ISwapAlertState[],
): ISwapCreateAddressAction[] {
  return alerts.flatMap(({ action }): ISwapCreateAddressAction[] => {
    const account = action?.actionData?.account;
    if (
      action?.actionType !== ESwapAlertActionType.CREATE_ADDRESS ||
      !account
    ) {
      return [];
    }
    return [
      {
        directionType: action.directionType ?? ESwapDirectionType.FROM,
        key: action.actionData?.key,
        num: action.actionData?.num ?? 0,
        networkName: action.actionData?.networkName,
        account,
      },
    ];
  });
}

// A missing address is created from the action button ("Enable trading on
// {network}") instead of a notice below it (OK-69130). This picks the marker
// the button offers next, the pay side first because nothing can be quoted
// without it.
export function getSwapCreateAddressAction({
  alerts,
  manualCreating,
  fromToken,
  toToken,
  from,
  to,
}: ISwapTradeSides & {
  alerts: ISwapAlertState[];
  manualCreating: IAccountManualCreatingAtom;
}): ISwapCreateAddressAction | undefined {
  const actions = readCreateAddressMarkers(alerts).filter((marker) => {
    const isReceiveSide = marker.directionType === ESwapDirectionType.TO;
    const side = isReceiveSide ? to : from;
    const token = isReceiveSide ? toToken : fromToken;
    // A marker counts only while its side still lacks an address of its own
    // on the same network and account.
    if (
      side.address ||
      side.usesCustomRecipient ||
      !isMarkerForSide(marker, side, token)
    ) {
      return false;
    }
    // A finished creation keeps its key until the next check drops the
    // marker; the same address is not offered again in that window.
    return !(
      marker.key &&
      marker.key === manualCreating.key &&
      !manualCreating.isLoading
    );
  });
  return (
    actions.find((item) => item.directionType === ESwapDirectionType.FROM) ??
    actions[0]
  );
}

// Only these wallets derive their own addresses; a watched or imported
// account that lacks one is reported as unsupported instead.
function canCreateAddress(side: ISwapSideAddressInfo): boolean {
  return accountUtils.isIndexedAccountWallet({
    walletId: side.accountInfo?.wallet?.id,
  });
}

// On one network the receive side uses the pay side's address.
function receiveSideNeedsOwnAddress({
  fromToken,
  toToken,
  to,
}: ISwapTradeSides): boolean {
  return (
    Boolean(toToken) &&
    !to.usesCustomRecipient &&
    canCreateAddress(to) &&
    fromToken?.networkId !== toToken?.networkId
  );
}

// Which sides lack an address this wallet can create. The warning check turns
// each one into a marker; the action button uses the same answer to know a
// marker is on its way before that check has run.
export function getSwapMissingAddressSides(sides: ISwapTradeSides): {
  from: boolean;
  to: boolean;
} {
  const { fromToken, from, to } = sides;
  return {
    from:
      Boolean(fromToken) &&
      from.isAddressInfoReady &&
      !from.address &&
      canCreateAddress(from),
    to:
      receiveSideNeedsOwnAddress(sides) && to.isAddressInfoReady && !to.address,
  };
}

// Whether the receive side's address lookup is still running and could end
// in a missing address. The pay side needs no such answer: its balance cannot
// be verified, and so no top-up entry offered, before its own lookup is done.
export function isSwapReceiveAddressLookupPending(
  sides: ISwapTradeSides,
): boolean {
  const { to } = sides;
  return (
    receiveSideNeedsOwnAddress(sides) &&
    !to.isAddressInfoReady &&
    !to.isRecipientValidationReady
  );
}

// The warning check is debounced and async, so after a token, tab or account
// switch a side can lack an address before its marker exists. In that window
// the button must not offer anything else in the marker's place: the top-up
// entry would show for a moment and then give way to "Enable trading".
export function isSwapCreateAddressMarkerPending({
  alerts,
  ...sides
}: ISwapTradeSides & { alerts: ISwapAlertState[] }): boolean {
  const missing = getSwapMissingAddressSides(sides);
  if (!missing.from && !missing.to) {
    return false;
  }
  const markers = readCreateAddressMarkers(alerts);
  const hasMarker = (
    directionType: ESwapDirectionType,
    side: ISwapSideAddressInfo,
    token: { networkId: string } | undefined,
  ) =>
    markers.some(
      (marker) =>
        marker.directionType === directionType &&
        isMarkerForSide(marker, side, token),
    );
  return (
    (missing.from &&
      !hasMarker(ESwapDirectionType.FROM, sides.from, sides.fromToken)) ||
    (missing.to && !hasMarker(ESwapDirectionType.TO, sides.to, sides.toToken))
  );
}

// Creating an address is not a trade: the quote, the token check and whatever
// trade gate the host screen passes in do not apply to it. While the button
// offers it, only its own progress disables the button or shows the dots.
export function resolveSwapActionGate({
  hasCreateAddressAction,
  isCreatingAddress,
  isTradeActionDisabled,
  isTradeActionLoading,
}: {
  hasCreateAddressAction: boolean;
  isCreatingAddress: boolean;
  isTradeActionDisabled: boolean;
  isTradeActionLoading: boolean;
}): { disabled: boolean; loading: boolean } {
  if (hasCreateAddressAction) {
    return { disabled: isCreatingAddress, loading: isCreatingAddress };
  }
  return {
    // The entry can be withheld while its creation runs (the token-detail
    // retry holds the button): the dots stay until it finishes.
    disabled: isTradeActionDisabled || isCreatingAddress,
    loading: isTradeActionLoading || isCreatingAddress,
  };
}
