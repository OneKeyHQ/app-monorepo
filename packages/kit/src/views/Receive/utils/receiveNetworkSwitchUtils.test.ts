import {
  resolveReceiveExchangeDestination,
  resolveReceiveNetworkSwitchable,
} from './receiveNetworkSwitchUtils';

describe('resolveReceiveNetworkSwitchable', () => {
  const base = { switchEntry: 'token' as const, memberCount: 3 };

  it('is off unless the entry opts in', () => {
    expect(
      resolveReceiveNetworkSwitchable({ ...base, switchEntry: undefined })
        .isSwitchable,
    ).toBe(false);
  });

  it('needs at least two members for a token entry', () => {
    expect(
      resolveReceiveNetworkSwitchable({ ...base, memberCount: 1 }).isSwitchable,
    ).toBe(false);
    expect(
      resolveReceiveNetworkSwitchable({ ...base, memberCount: 2 }).isSwitchable,
    ).toBe(true);
  });

  it('ignores the member count for a network entry', () => {
    expect(
      resolveReceiveNetworkSwitchable({
        switchEntry: 'network',
        memberCount: 0,
      }).isSwitchable,
    ).toBe(true);
  });

  it('never switches in exchange deposit or BTC used-address modes', () => {
    expect(
      resolveReceiveNetworkSwitchable({ ...base, exchangeSource: 'binance' })
        .isSwitchable,
    ).toBe(false);
    expect(
      resolveReceiveNetworkSwitchable({
        ...base,
        isBtcUsedAddressVerifyMode: true,
      }).isSwitchable,
    ).toBe(false);
  });

  it('keeps the trigger visible but disabled while verifying or preparing a share', () => {
    expect(
      resolveReceiveNetworkSwitchable({ ...base, isVerifying: true }),
    ).toEqual({ isSwitchable: true, isSwitchEnabled: false });
    expect(
      resolveReceiveNetworkSwitchable({ ...base, isPreparingShare: true }),
    ).toEqual({ isSwitchable: true, isSwitchEnabled: false });
  });
});

const pinnedAccount = { networkId: 'btc--0', accountId: 'swap-bip84' };

describe('resolveReceiveExchangeDestination', () => {
  it('uses the pinned same-network account instead of the selected asset account', async () => {
    const resolveDefaultAccount = jest.fn(async () => 'preferred-bip86');

    await expect(
      resolveReceiveExchangeDestination({
        selectedToken: { networkId: 'btc--0', accountId: 'preferred-bip86' },
        pinnedAccount,
        resolveDefaultAccount,
      }),
    ).resolves.toEqual({ ...pinnedAccount, isAccountPinned: true });
    expect(resolveDefaultAccount).not.toHaveBeenCalled();
  });

  it('uses the entry network when the selected asset has no network', async () => {
    const resolveDefaultAccount = jest.fn(async () => 'preferred-bip86');

    await expect(
      resolveReceiveExchangeDestination({
        selectedToken: {},
        networkId: pinnedAccount.networkId,
        pinnedAccount,
        resolveDefaultAccount,
      }),
    ).resolves.toEqual({ ...pinnedAccount, isAccountPinned: true });
    expect(resolveDefaultAccount).not.toHaveBeenCalled();
  });

  it('resolves the selected asset normally when its network differs from the pinned network', async () => {
    const resolveDefaultAccount = jest.fn(async () => 'ethereum-account');

    await expect(
      resolveReceiveExchangeDestination({
        selectedToken: { networkId: 'evm--1', accountId: 'selected-ethereum' },
        networkId: pinnedAccount.networkId,
        accountId: pinnedAccount.accountId,
        indexedAccountId: 'wallet-index',
        pinnedAccount,
        resolveDefaultAccount,
      }),
    ).resolves.toEqual({
      networkId: 'evm--1',
      accountId: 'ethereum-account',
      isAccountPinned: false,
    });
    expect(resolveDefaultAccount).toHaveBeenCalledWith({
      networkId: 'evm--1',
      accountId: 'selected-ethereum',
      indexedAccountId: 'wallet-index',
    });
  });

  it('keeps default derivation for ordinary BTC receive entries', async () => {
    const resolveDefaultAccount = jest.fn(async () => 'preferred-bip86');

    await expect(
      resolveReceiveExchangeDestination({
        selectedToken: { networkId: 'btc--0' },
        networkId: 'btc--0',
        accountId: 'entry-bip84',
        indexedAccountId: 'wallet-index',
        resolveDefaultAccount,
      }),
    ).resolves.toEqual({
      networkId: 'btc--0',
      accountId: 'preferred-bip86',
      isAccountPinned: false,
    });
    expect(resolveDefaultAccount).toHaveBeenCalledWith({
      networkId: 'btc--0',
      accountId: 'entry-bip84',
      indexedAccountId: 'wallet-index',
    });
  });
});
