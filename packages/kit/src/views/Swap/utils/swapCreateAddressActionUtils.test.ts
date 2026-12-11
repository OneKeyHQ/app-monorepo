import {
  ESwapAlertActionType,
  ESwapAlertLevel,
  ESwapDirectionType,
  type ISwapAlertState,
} from '@onekeyhq/shared/types/swap/types';

import {
  getSwapCreateAddressAction,
  getSwapMissingAddressSides,
  isSwapCreateAddressActionLoading,
  isSwapCreateAddressMarkerPending,
  isSwapReceiveAddressLookupPending,
  resolveSwapActionGate,
  shouldHoldSwapDepositOffer,
} from './swapCreateAddressActionUtils';

const idle = { isLoading: false };

function buildMarker(
  directionType: ESwapDirectionType,
  networkId: string,
  networkName: string,
): ISwapAlertState {
  return {
    alertLevel: ESwapAlertLevel.INFO,
    action: {
      actionType: ESwapAlertActionType.CREATE_ADDRESS,
      directionType,
      actionData: {
        num: 0,
        key: `${networkId}-default-hd-1-hd-1--0`,
        networkName,
        account: {
          walletId: 'hd-1',
          indexedAccountId: 'hd-1--0',
          deriveType: 'default',
          networkId,
        },
      },
    },
  };
}

const fromMarker = buildMarker(ESwapDirectionType.FROM, 'evm--1', 'Ethereum');
const toMarker = buildMarker(ESwapDirectionType.TO, 'btc--0', 'Bitcoin');
const fromSide = { networkId: 'evm--1', hasAddress: false };
const toSide = {
  networkId: 'btc--0',
  hasAddress: false,
  usesCustomRecipient: false,
};

describe('getSwapCreateAddressAction', () => {
  it('returns nothing without a missing-address marker', () => {
    expect(
      getSwapCreateAddressAction({
        alerts: [{ message: 'Provider error' }, { noConnectWallet: true }],
        manualCreating: idle,
        from: fromSide,
        to: toSide,
      }),
    ).toBeUndefined();
  });

  it('offers the receive side when only its address is missing', () => {
    const action = getSwapCreateAddressAction({
      alerts: [toMarker],
      manualCreating: idle,
      from: { networkId: 'evm--1', hasAddress: true },
      to: toSide,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.TO);
    expect(action?.account.networkId).toBe('btc--0');
    expect(action?.networkName).toBe('Bitcoin');
    expect(action?.num).toBe(0);
  });

  it('resolves the pay side first when both addresses are missing', () => {
    const action = getSwapCreateAddressAction({
      alerts: [toMarker, fromMarker],
      manualCreating: idle,
      from: fromSide,
      to: toSide,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.FROM);
  });

  it('ignores a marker left over from another network', () => {
    expect(
      getSwapCreateAddressAction({
        alerts: [toMarker],
        manualCreating: idle,
        from: { networkId: 'evm--1', hasAddress: true },
        to: { ...toSide, networkId: 'sol--101' },
      }),
    ).toBeUndefined();
  });

  it('ignores a receive-side marker when the user enters the recipient', () => {
    // The marker is from before "send to another address" was turned on.
    expect(
      getSwapCreateAddressAction({
        alerts: [toMarker],
        manualCreating: idle,
        from: { networkId: 'evm--1', hasAddress: true },
        to: { ...toSide, usesCustomRecipient: true },
      }),
    ).toBeUndefined();
    // The pay side still needs this wallet's own address.
    expect(
      getSwapCreateAddressAction({
        alerts: [fromMarker, toMarker],
        manualCreating: idle,
        from: fromSide,
        to: { ...toSide, usesCustomRecipient: true },
      })?.directionType,
    ).toBe(ESwapDirectionType.FROM);
  });

  it('ignores a marker once the address exists', () => {
    expect(
      getSwapCreateAddressAction({
        alerts: [toMarker],
        manualCreating: idle,
        from: { networkId: 'evm--1', hasAddress: true },
        to: { ...toSide, hasAddress: true },
      }),
    ).toBeUndefined();
  });

  it('keeps offering the address while it is being created', () => {
    const manualCreating = {
      isLoading: true,
      key: toMarker.action?.actionData?.key,
    };
    const action = getSwapCreateAddressAction({
      alerts: [toMarker],
      manualCreating,
      from: { networkId: 'evm--1', hasAddress: true },
      to: toSide,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.TO);
    expect(isSwapCreateAddressActionLoading(action, manualCreating)).toBe(true);
  });

  it('stops offering an address that was just created', () => {
    expect(
      getSwapCreateAddressAction({
        alerts: [toMarker],
        manualCreating: {
          isLoading: false,
          key: toMarker.action?.actionData?.key,
        },
        from: { networkId: 'evm--1', hasAddress: true },
        to: toSide,
      }),
    ).toBeUndefined();
  });

  it('moves on to the receive side after the pay side was created', () => {
    const action = getSwapCreateAddressAction({
      alerts: [fromMarker, toMarker],
      manualCreating: {
        isLoading: false,
        key: fromMarker.action?.actionData?.key,
      },
      from: fromSide,
      to: toSide,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.TO);
  });
});

describe('getSwapMissingAddressSides', () => {
  const ethToken = { networkId: 'evm--1' };
  const btcToken = { networkId: 'btc--0' };
  const ready = {
    isAddressInfoReady: true,
    address: '0xabc',
    walletId: 'hd-1',
    usesCustomRecipient: false,
  };
  const missing = { ...ready, address: undefined };

  it('reports neither side when both have an address', () => {
    expect(
      getSwapMissingAddressSides({
        fromToken: ethToken,
        toToken: btcToken,
        from: ready,
        to: ready,
      }),
    ).toEqual({ from: false, to: false });
  });

  it('reports each side that lacks an address', () => {
    expect(
      getSwapMissingAddressSides({
        fromToken: ethToken,
        toToken: btcToken,
        from: missing,
        to: missing,
      }),
    ).toEqual({ from: true, to: true });
  });

  it('waits for the address lookup to finish', () => {
    expect(
      getSwapMissingAddressSides({
        fromToken: ethToken,
        toToken: btcToken,
        from: ready,
        to: { ...missing, isAddressInfoReady: false },
      }),
    ).toEqual({ from: false, to: false });
  });

  it('leaves the receive side to the pay side on one network', () => {
    expect(
      getSwapMissingAddressSides({
        fromToken: ethToken,
        toToken: ethToken,
        from: missing,
        to: missing,
      }),
    ).toEqual({ from: true, to: false });
  });

  it('skips wallets that cannot create an address and sides without a token', () => {
    expect(
      getSwapMissingAddressSides({
        fromToken: undefined,
        toToken: btcToken,
        from: missing,
        to: { ...missing, walletId: 'watching' },
      }),
    ).toEqual({ from: false, to: false });
  });

  it('leaves the receive side alone when the user enters the recipient', () => {
    // "Send to another address" is on and no recipient is entered yet: the
    // address is the user's to give, not this wallet's to create.
    expect(
      getSwapMissingAddressSides({
        fromToken: ethToken,
        toToken: btcToken,
        from: missing,
        to: { ...missing, usesCustomRecipient: true },
      }),
    ).toEqual({ from: true, to: false });
  });
});

describe('isSwapCreateAddressMarkerPending', () => {
  const networks = { fromNetworkId: 'evm--1', toNetworkId: 'btc--0' };

  it('is not pending when no address is missing', () => {
    expect(
      isSwapCreateAddressMarkerPending({
        alerts: [],
        missing: { from: false, to: false },
        ...networks,
      }),
    ).toBe(false);
  });

  it('is pending until the missing side has its marker', () => {
    const missing = { from: false, to: true };
    expect(
      isSwapCreateAddressMarkerPending({ alerts: [], missing, ...networks }),
    ).toBe(true);
    expect(
      isSwapCreateAddressMarkerPending({
        alerts: [toMarker],
        missing,
        ...networks,
      }),
    ).toBe(false);
  });

  it('does not accept a marker for the other side or another network', () => {
    expect(
      isSwapCreateAddressMarkerPending({
        alerts: [fromMarker],
        missing: { from: false, to: true },
        ...networks,
      }),
    ).toBe(true);
    expect(
      isSwapCreateAddressMarkerPending({
        alerts: [toMarker],
        missing: { from: false, to: true },
        fromNetworkId: 'evm--1',
        toNetworkId: 'ltc--0',
      }),
    ).toBe(true);
  });
});

describe('isSwapReceiveAddressLookupPending', () => {
  const ethToken = { networkId: 'evm--1' };
  const btcToken = { networkId: 'btc--0' };
  const pending = {
    isAddressInfoReady: false,
    isLookupSettled: false,
    address: undefined,
    walletId: 'hd-1',
    usesCustomRecipient: false,
  };

  it('is pending while a cross-network receive address is looked up', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: btcToken,
        to: pending,
      }),
    ).toBe(true);
  });

  it('is settled once the lookup is done', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: btcToken,
        to: { ...pending, isAddressInfoReady: true, isLookupSettled: true },
      }),
    ).toBe(false);
  });

  it('does not wait on a lookup that failed', () => {
    // A failed lookup never becomes ready.
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: btcToken,
        to: { ...pending, isLookupSettled: true },
      }),
    ).toBe(false);
  });

  it('does not wait on one network, without a token or for a wallet that cannot create addresses', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: ethToken,
        to: pending,
      }),
    ).toBe(false);
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: undefined,
        to: pending,
      }),
    ).toBe(false);
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: btcToken,
        to: { ...pending, walletId: 'watching' },
      }),
    ).toBe(false);
  });

  it('does not wait when the user enters the recipient', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: btcToken,
        to: { ...pending, usesCustomRecipient: true },
      }),
    ).toBe(false);
  });
});

describe('shouldHoldSwapDepositOffer', () => {
  it('holds a new top-up entry while a missing address is undecided', () => {
    expect(
      shouldHoldSwapDepositOffer({
        isMissingAddressUndecided: true,
        offerKey: 'evm--1||0xabc',
        shownOfferKey: undefined,
      }),
    ).toBe(true);
    expect(
      shouldHoldSwapDepositOffer({
        isMissingAddressUndecided: true,
        offerKey: 'evm--1||0xabc',
        shownOfferKey: 'evm--56||0xabc',
      }),
    ).toBe(true);
  });

  it('keeps an entry that is already on the button', () => {
    expect(
      shouldHoldSwapDepositOffer({
        isMissingAddressUndecided: true,
        offerKey: 'evm--1||0xabc',
        shownOfferKey: 'evm--1||0xabc',
      }),
    ).toBe(false);
  });

  it('offers the entry once nothing is undecided', () => {
    expect(
      shouldHoldSwapDepositOffer({
        isMissingAddressUndecided: false,
        offerKey: 'evm--1||0xabc',
        shownOfferKey: undefined,
      }),
    ).toBe(false);
  });
});

describe('isSwapCreateAddressActionLoading', () => {
  it('is not loading for another address', () => {
    const action = getSwapCreateAddressAction({
      alerts: [toMarker],
      manualCreating: idle,
      from: { networkId: 'evm--1', hasAddress: true },
      to: toSide,
    });
    expect(
      isSwapCreateAddressActionLoading(action, {
        isLoading: true,
        key: 'another-key',
      }),
    ).toBe(false);
    expect(isSwapCreateAddressActionLoading(undefined, idle)).toBe(false);
  });
});

describe('resolveSwapActionGate', () => {
  it('keeps the create-address entry tappable whatever blocks a trade', () => {
    // A host screen without a quote disables trading and shows its dots; the
    // entry needs neither.
    expect(
      resolveSwapActionGate({
        hasCreateAddressAction: true,
        isCreatingAddress: false,
        isTradeActionDisabled: true,
        isTradeActionLoading: true,
      }),
    ).toEqual({ disabled: false, loading: false });
  });

  it('disables the entry only while its address is being created', () => {
    expect(
      resolveSwapActionGate({
        hasCreateAddressAction: true,
        isCreatingAddress: true,
        isTradeActionDisabled: false,
        isTradeActionLoading: false,
      }),
    ).toEqual({ disabled: true, loading: true });
  });

  it('leaves a trade to its own gate', () => {
    expect(
      resolveSwapActionGate({
        hasCreateAddressAction: false,
        isCreatingAddress: false,
        isTradeActionDisabled: true,
        isTradeActionLoading: false,
      }),
    ).toEqual({ disabled: true, loading: false });
    expect(
      resolveSwapActionGate({
        hasCreateAddressAction: false,
        isCreatingAddress: false,
        isTradeActionDisabled: false,
        isTradeActionLoading: false,
      }),
    ).toEqual({ disabled: false, loading: false });
  });
});
