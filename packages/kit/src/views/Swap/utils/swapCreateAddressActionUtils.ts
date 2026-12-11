import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  ESwapAlertActionType,
  ESwapDirectionType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapAlertState,
  ISwapCreateAddressAction,
} from '@onekeyhq/shared/types/swap/types';

// Progress of a manually started address creation (accountManualCreatingAtom).
export interface ISwapManualCreatingState {
  isLoading: boolean;
  key?: string;
}

export interface ISwapCreateAddressSide {
  // Network the side currently trades on.
  networkId: string | undefined;
  hasAddress: boolean;
}

export interface ISwapCreateAddressReceiveSide extends ISwapCreateAddressSide {
  // The user enters the receive address ("send to another address"): the
  // wallet's own address on that network is not needed, so never created.
  usesCustomRecipient: boolean;
}

export interface IGetSwapCreateAddressActionParams {
  alerts: ISwapAlertState[];
  manualCreating: ISwapManualCreatingState;
  from: ISwapCreateAddressSide;
  to: ISwapCreateAddressReceiveSide;
}

// A missing address is created from the action button ("Enable trading on
// {network}") instead of a notice below it (OK-69130). The warning check leaves
// one marker per side that lacks an address; this picks the one the button
// offers next, the pay side first because nothing can be quoted without it.
export function getSwapCreateAddressAction({
  alerts,
  manualCreating,
  from,
  to,
}: IGetSwapCreateAddressActionParams): ISwapCreateAddressAction | undefined {
  const actions = alerts.flatMap((item): ISwapCreateAddressAction[] => {
    const { action } = item;
    const account = action?.actionData?.account;
    if (
      action?.actionType !== ESwapAlertActionType.CREATE_ADDRESS ||
      !account
    ) {
      return [];
    }
    const directionType = action.directionType ?? ESwapDirectionType.FROM;
    // Markers are refreshed by an async check, so one can outlive a token or
    // account switch: it counts only while its side still lacks an address on
    // the same network.
    const side = directionType === ESwapDirectionType.TO ? to : from;
    if (side.hasAddress || side.networkId !== account.networkId) {
      return [];
    }
    if (directionType === ESwapDirectionType.TO && to.usesCustomRecipient) {
      return [];
    }
    const key = action.actionData?.key;
    // A finished creation keeps its key until the next check drops the
    // marker; the same address is not offered again in that window.
    if (key && key === manualCreating.key && !manualCreating.isLoading) {
      return [];
    }
    return [
      {
        directionType,
        key,
        num: action.actionData?.num ?? 0,
        networkName: action.actionData?.networkName,
        account,
      },
    ];
  });
  return (
    actions.find((item) => item.directionType === ESwapDirectionType.FROM) ??
    actions[0]
  );
}

export interface ISwapMissingAddressSide {
  isAddressInfoReady: boolean;
  address: string | undefined;
  walletId: string | undefined;
}

export interface ISwapMissingAddressReceiveSide extends ISwapMissingAddressSide {
  // See ISwapCreateAddressReceiveSide.
  usesCustomRecipient: boolean;
}

export interface IGetSwapMissingAddressSidesParams {
  fromToken: { networkId: string } | undefined;
  toToken: { networkId: string } | undefined;
  from: ISwapMissingAddressSide;
  to: ISwapMissingAddressReceiveSide;
}

// Only these wallets derive their own addresses; a watched or imported
// account that lacks one is reported as unsupported instead.
function canSwapWalletCreateAddress(walletId: string | undefined): boolean {
  return (
    accountUtils.isHdWallet({ walletId }) ||
    accountUtils.isHwWallet({ walletId }) ||
    accountUtils.isQrWallet({ walletId })
  );
}

function isSwapAddressMissing({
  isAddressInfoReady,
  address,
  walletId,
}: ISwapMissingAddressSide): boolean {
  return isAddressInfoReady && !address && canSwapWalletCreateAddress(walletId);
}

// Which sides lack an address this wallet can create. The warning check turns
// each one into a marker; the action button uses the same answer to know a
// marker is on its way before that check has run.
export function getSwapMissingAddressSides({
  fromToken,
  toToken,
  from,
  to,
}: IGetSwapMissingAddressSidesParams): { from: boolean; to: boolean } {
  return {
    from: Boolean(fromToken) && isSwapAddressMissing(from),
    // On one network the receive side uses the pay side's address.
    to:
      Boolean(toToken) &&
      !to.usesCustomRecipient &&
      isSwapAddressMissing(to) &&
      fromToken?.networkId !== toToken?.networkId,
  };
}

export interface IIsSwapReceiveAddressLookupPendingParams {
  fromToken: { networkId: string } | undefined;
  toToken: { networkId: string } | undefined;
  to: ISwapMissingAddressReceiveSide & {
    // The lookup has ended, a failed one included. A failed lookup never
    // becomes ready, and nothing may wait on it.
    isLookupSettled: boolean;
  };
}

// Whether the receive side's address lookup is still running and could end
// in a missing address. The pay side needs no such answer: its balance cannot
// be verified, and so no top-up entry offered, before its own lookup is done.
export function isSwapReceiveAddressLookupPending({
  fromToken,
  toToken,
  to,
}: IIsSwapReceiveAddressLookupPendingParams): boolean {
  return (
    Boolean(toToken) &&
    !to.usesCustomRecipient &&
    !to.isAddressInfoReady &&
    !to.isLookupSettled &&
    canSwapWalletCreateAddress(to.walletId) &&
    fromToken?.networkId !== toToken?.networkId
  );
}

export interface IShouldHoldSwapDepositOfferParams {
  // A missing address may still turn up: the receive-side lookup is running
  // or a marker is pending.
  isMissingAddressUndecided: boolean;
  // Pay token and account the top-up entry would be offered for.
  offerKey: string;
  // Pay token and account whose top-up entry is on the button right now.
  shownOfferKey: string | undefined;
}

// Arriving on a pair (tab switch, screen open, new pay token) the button must
// not show the top-up entry and then swap it for "Enable trading" once the
// missing address is known. An entry already on the button stays while only
// the receive token changes, so it does not blink off and on either.
export function shouldHoldSwapDepositOffer({
  isMissingAddressUndecided,
  offerKey,
  shownOfferKey,
}: IShouldHoldSwapDepositOfferParams): boolean {
  return isMissingAddressUndecided && offerKey !== shownOfferKey;
}

export interface IIsSwapCreateAddressMarkerPendingParams {
  alerts: ISwapAlertState[];
  missing: { from: boolean; to: boolean };
  fromNetworkId: string | undefined;
  toNetworkId: string | undefined;
}

// The warning check is debounced and async, so after a token, tab or account
// switch a side can lack an address before its marker exists. In that window
// the button must not offer anything else in the marker's place: the top-up
// entry would show for a moment and then give way to "Enable trading".
export function isSwapCreateAddressMarkerPending({
  alerts,
  missing,
  fromNetworkId,
  toNetworkId,
}: IIsSwapCreateAddressMarkerPendingParams): boolean {
  const hasMarker = (
    directionType: ESwapDirectionType,
    networkId: string | undefined,
  ) =>
    alerts.some(
      ({ action }) =>
        action?.actionType === ESwapAlertActionType.CREATE_ADDRESS &&
        (action.directionType ?? ESwapDirectionType.FROM) === directionType &&
        action.actionData?.account?.networkId === networkId,
    );
  return (
    (missing.from && !hasMarker(ESwapDirectionType.FROM, fromNetworkId)) ||
    (missing.to && !hasMarker(ESwapDirectionType.TO, toNetworkId))
  );
}

export function isSwapCreateAddressActionLoading(
  action: ISwapCreateAddressAction | undefined,
  manualCreating: ISwapManualCreatingState,
): boolean {
  return Boolean(
    action?.key &&
    manualCreating.isLoading &&
    manualCreating.key === action.key,
  );
}

export interface IResolveSwapActionGateParams {
  hasCreateAddressAction: boolean;
  isCreatingAddress: boolean;
  isTradeActionDisabled: boolean;
  isTradeActionLoading: boolean;
}

// Creating an address is not a trade: the quote, the token check and whatever
// trade gate the host screen passes in do not apply to it. While the button
// offers it, only its own progress disables the button or shows the dots.
export function resolveSwapActionGate({
  hasCreateAddressAction,
  isCreatingAddress,
  isTradeActionDisabled,
  isTradeActionLoading,
}: IResolveSwapActionGateParams): { disabled: boolean; loading: boolean } {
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
