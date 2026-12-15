import {
  ESwapAlertActionType,
  ESwapAlertLevel,
  ESwapDirectionType,
  type ISwapAlertState,
} from '@onekeyhq/shared/types/swap/types';

import {
  getSwapCreateAddressAction,
  getSwapMissingAddressSides,
  isSwapCreateAddressMarkerPending,
  isSwapReceiveAddressLookupPending,
  resolveSwapActionGate,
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

// One side's address info: the lookup is done and found no address.
function buildSide(
  networkId: string,
  overrides: {
    address?: string;
    isAddressInfoReady?: boolean;
    isRecipientValidationReady?: boolean;
    usesCustomRecipient?: boolean;
    walletId?: string;
    indexedAccountId?: string;
  } = {},
) {
  const {
    walletId = 'hd-1',
    indexedAccountId = 'hd-1--0',
    address,
    ...rest
  } = overrides;
  return {
    networkId,
    address,
    isAddressInfoReady: true,
    isRecipientValidationReady: true,
    usesCustomRecipient: false,
    accountInfo: {
      wallet: { id: walletId },
      indexedAccount: { id: indexedAccountId },
    },
    ...rest,
  };
}

const fromMarker = buildMarker(ESwapDirectionType.FROM, 'evm--1', 'Ethereum');
const toMarker = buildMarker(ESwapDirectionType.TO, 'btc--0', 'Bitcoin');
const ethToken = { networkId: 'evm--1' };
const btcToken = { networkId: 'btc--0' };
const pair = { fromToken: ethToken, toToken: btcToken };
const fromMissing = buildSide('evm--1');
const fromReady = buildSide('evm--1', { address: '0xabc' });
const toMissing = buildSide('btc--0');
const toReady = buildSide('btc--0', { address: 'bc1q' });

describe('getSwapCreateAddressAction', () => {
  it('returns nothing without a missing-address marker', () => {
    expect(
      getSwapCreateAddressAction({
        ...pair,
        alerts: [{ message: 'Provider error' }, { noConnectWallet: true }],
        manualCreating: idle,
        from: fromMissing,
        to: toMissing,
      }),
    ).toBeUndefined();
  });

  it('offers the receive side when only its address is missing', () => {
    const action = getSwapCreateAddressAction({
      ...pair,
      alerts: [toMarker],
      manualCreating: idle,
      from: fromReady,
      to: toMissing,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.TO);
    expect(action?.account.networkId).toBe('btc--0');
    expect(action?.networkName).toBe('Bitcoin');
    expect(action?.num).toBe(0);
  });

  it('resolves the pay side first when both addresses are missing', () => {
    const action = getSwapCreateAddressAction({
      ...pair,
      alerts: [toMarker, fromMarker],
      manualCreating: idle,
      from: fromMissing,
      to: toMissing,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.FROM);
  });

  it('ignores a marker left over from another network', () => {
    expect(
      getSwapCreateAddressAction({
        fromToken: ethToken,
        toToken: { networkId: 'sol--101' },
        alerts: [toMarker],
        manualCreating: idle,
        from: fromReady,
        to: buildSide('sol--101'),
      }),
    ).toBeUndefined();
  });

  it('ignores a marker left over from another account', () => {
    // The account changed on the same network and its lookup is still
    // running: the marker names the account the user just left.
    const otherAccounts = [
      { indexedAccountId: 'hd-1--1' },
      { walletId: 'hd-2', indexedAccountId: 'hd-2--0' },
    ];
    for (const account of otherAccounts) {
      expect(
        getSwapCreateAddressAction({
          ...pair,
          alerts: [fromMarker, toMarker],
          manualCreating: idle,
          from: buildSide('evm--1', { ...account, isAddressInfoReady: false }),
          to: buildSide('btc--0', { ...account, isAddressInfoReady: false }),
        }),
      ).toBeUndefined();
    }
  });

  it('ignores a receive-side marker when the user enters the recipient', () => {
    // The marker is from before "send to another address" was turned on.
    const toCustomRecipient = buildSide('btc--0', {
      usesCustomRecipient: true,
    });
    expect(
      getSwapCreateAddressAction({
        ...pair,
        alerts: [toMarker],
        manualCreating: idle,
        from: fromReady,
        to: toCustomRecipient,
      }),
    ).toBeUndefined();
    // The pay side still needs this wallet's own address.
    expect(
      getSwapCreateAddressAction({
        ...pair,
        alerts: [fromMarker, toMarker],
        manualCreating: idle,
        from: fromMissing,
        to: toCustomRecipient,
      })?.directionType,
    ).toBe(ESwapDirectionType.FROM);
  });

  it('ignores a marker once the address exists', () => {
    expect(
      getSwapCreateAddressAction({
        ...pair,
        alerts: [toMarker],
        manualCreating: idle,
        from: fromReady,
        to: toReady,
      }),
    ).toBeUndefined();
  });

  it('keeps offering the address while it is being created', () => {
    const action = getSwapCreateAddressAction({
      ...pair,
      alerts: [toMarker],
      manualCreating: {
        isLoading: true,
        key: toMarker.action?.actionData?.key,
      },
      from: fromReady,
      to: toMissing,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.TO);
  });

  it('stops offering an address that was just created', () => {
    expect(
      getSwapCreateAddressAction({
        ...pair,
        alerts: [toMarker],
        manualCreating: {
          isLoading: false,
          key: toMarker.action?.actionData?.key,
        },
        from: fromReady,
        to: toMissing,
      }),
    ).toBeUndefined();
  });

  it('moves on to the receive side after the pay side was created', () => {
    const action = getSwapCreateAddressAction({
      ...pair,
      alerts: [fromMarker, toMarker],
      manualCreating: {
        isLoading: false,
        key: fromMarker.action?.actionData?.key,
      },
      from: fromMissing,
      to: toMissing,
    });
    expect(action?.directionType).toBe(ESwapDirectionType.TO);
  });
});

describe('getSwapMissingAddressSides', () => {
  it('reports neither side when both have an address', () => {
    expect(
      getSwapMissingAddressSides({ ...pair, from: fromReady, to: toReady }),
    ).toEqual({ from: false, to: false });
  });

  it('reports each side that lacks an address', () => {
    expect(
      getSwapMissingAddressSides({ ...pair, from: fromMissing, to: toMissing }),
    ).toEqual({ from: true, to: true });
  });

  it('waits for the address lookup to finish', () => {
    expect(
      getSwapMissingAddressSides({
        ...pair,
        from: fromReady,
        to: buildSide('btc--0', { isAddressInfoReady: false }),
      }),
    ).toEqual({ from: false, to: false });
  });

  it('leaves the receive side to the pay side on one network', () => {
    expect(
      getSwapMissingAddressSides({
        fromToken: ethToken,
        toToken: ethToken,
        from: fromMissing,
        to: fromMissing,
      }),
    ).toEqual({ from: true, to: false });
  });

  it('skips wallets that cannot create an address and sides without a token', () => {
    expect(
      getSwapMissingAddressSides({
        fromToken: undefined,
        toToken: btcToken,
        from: fromMissing,
        to: buildSide('btc--0', { walletId: 'watching' }),
      }),
    ).toEqual({ from: false, to: false });
  });

  it('leaves the receive side alone when the user enters the recipient', () => {
    // "Send to another address" is on and no recipient is entered yet: the
    // address is the user's to give, not this wallet's to create.
    expect(
      getSwapMissingAddressSides({
        ...pair,
        from: fromMissing,
        to: buildSide('btc--0', { usesCustomRecipient: true }),
      }),
    ).toEqual({ from: true, to: false });
  });
});

describe('isSwapCreateAddressMarkerPending', () => {
  const receiveMissing = { ...pair, from: fromReady, to: toMissing };

  it('is not pending when no address is missing', () => {
    expect(
      isSwapCreateAddressMarkerPending({
        ...pair,
        alerts: [],
        from: fromReady,
        to: toReady,
      }),
    ).toBe(false);
  });

  it('is pending until the missing side has its marker', () => {
    expect(
      isSwapCreateAddressMarkerPending({ ...receiveMissing, alerts: [] }),
    ).toBe(true);
    expect(
      isSwapCreateAddressMarkerPending({
        ...receiveMissing,
        alerts: [toMarker],
      }),
    ).toBe(false);
  });

  it('does not accept a marker for the other side or another network', () => {
    expect(
      isSwapCreateAddressMarkerPending({
        ...receiveMissing,
        alerts: [fromMarker],
      }),
    ).toBe(true);
    expect(
      isSwapCreateAddressMarkerPending({
        fromToken: ethToken,
        toToken: { networkId: 'ltc--0' },
        alerts: [toMarker],
        from: fromReady,
        to: buildSide('ltc--0'),
      }),
    ).toBe(true);
  });

  it('does not accept a marker left over from another account', () => {
    expect(
      isSwapCreateAddressMarkerPending({
        ...pair,
        alerts: [toMarker],
        from: buildSide('evm--1', {
          address: '0xdef',
          indexedAccountId: 'hd-1--1',
        }),
        to: buildSide('btc--0', { indexedAccountId: 'hd-1--1' }),
      }),
    ).toBe(true);
  });
});

describe('isSwapReceiveAddressLookupPending', () => {
  const lookingUp = {
    isAddressInfoReady: false,
    isRecipientValidationReady: false,
  };
  const pending = buildSide('btc--0', lookingUp);

  it('is pending while a cross-network receive address is looked up', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        ...pair,
        from: fromReady,
        to: pending,
      }),
    ).toBe(true);
  });

  it('is settled once the lookup is done', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        ...pair,
        from: fromReady,
        to: toMissing,
      }),
    ).toBe(false);
  });

  it('does not wait on a lookup that failed', () => {
    // A failed lookup never becomes ready.
    expect(
      isSwapReceiveAddressLookupPending({
        ...pair,
        from: fromReady,
        to: buildSide('btc--0', { isAddressInfoReady: false }),
      }),
    ).toBe(false);
  });

  it('does not wait on one network, without a token or for a wallet that cannot create addresses', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: ethToken,
        from: fromReady,
        to: pending,
      }),
    ).toBe(false);
    expect(
      isSwapReceiveAddressLookupPending({
        fromToken: ethToken,
        toToken: undefined,
        from: fromReady,
        to: pending,
      }),
    ).toBe(false);
    expect(
      isSwapReceiveAddressLookupPending({
        ...pair,
        from: fromReady,
        to: buildSide('btc--0', { ...lookingUp, walletId: 'watching' }),
      }),
    ).toBe(false);
  });

  it('does not wait when the user enters the recipient', () => {
    expect(
      isSwapReceiveAddressLookupPending({
        ...pair,
        from: fromReady,
        to: buildSide('btc--0', { ...lookingUp, usesCustomRecipient: true }),
      }),
    ).toBe(false);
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
