import {
  isHomePageMainUIVisible,
  isWalletListResolvedNoWallet,
  shouldShowNoWalletContent,
} from './homePageNoWalletContent';

describe('shouldShowNoWalletContent', () => {
  it('shows the no-wallet home immediately for a masked runtime', () => {
    expect(
      shouldShowNoWalletContent({
        forceNoWalletContent: true,
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: false,
        accountSelectorActiveAccountInitDone: false,
        walletListResolvedNoWallet: false,
      }),
    ).toBe(true);
  });

  it('blocks the no-wallet empty state before account selector storage init completes', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: false,
        accountSelectorActiveAccountInitDone: false,
        walletListResolvedNoWallet: false,
      }),
    ).toBe(false);
  });

  it('blocks the no-wallet empty state before active account init completes', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: true,
        accountSelectorActiveAccountInitDone: false,
        walletListResolvedNoWallet: false,
      }),
    ).toBe(false);
  });

  it('blocks the no-wallet empty state before the wallet list resolves as empty', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: true,
        accountSelectorActiveAccountInitDone: true,
        walletListResolvedNoWallet: false,
      }),
    ).toBe(false);
  });

  it('allows the no-wallet empty state after init resolves for a real no-wallet user', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: true,
        accountSelectorActiveAccountInitDone: true,
        walletListResolvedNoWallet: true,
      }),
    ).toBe(true);
  });

  it('allows the no-wallet empty state when the active wallet is already unusable but the wallet list cache is stale', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: true,
        accountSelectorActiveAccountInitDone: true,
        walletListResolvedNoWallet: false,
        activeWalletUnavailable: true,
        activeWalletId: 'hw-removed',
        walletListWalletIds: ['hw-removed'],
      }),
    ).toBe(true);
  });

  it('keeps blocking the no-wallet empty state for a usable single wallet without a matched account', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: true,
        accountSelectorActiveAccountInitDone: true,
        walletListResolvedNoWallet: false,
        activeWalletUnavailable: false,
        activeWalletId: '$$watching',
        walletListWalletIds: ['$$watching'],
      }),
    ).toBe(false);
  });

  it('keeps blocking the no-wallet empty state when another wallet remains in the list', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: true,
        accountSelectorStorageInitDone: true,
        accountSelectorActiveAccountInitDone: true,
        walletListResolvedNoWallet: false,
        activeWalletUnavailable: true,
        activeWalletId: 'hw-removed',
        walletListWalletIds: ['hw-removed', 'hw-usable'],
      }),
    ).toBe(false);
  });

  it('does not block cached usable wallet content while storage init is still running', () => {
    expect(
      shouldShowNoWalletContent({
        hasNoUsableWallet: false,
        accountSelectorStorageInitDone: false,
        accountSelectorActiveAccountInitDone: false,
        walletListResolvedNoWallet: false,
      }),
    ).toBe(false);
  });
});

describe('isWalletListResolvedNoWallet', () => {
  it('waits for the wallet list to resolve', () => {
    expect(isWalletListResolvedNoWallet({ wallets: undefined })).toBe(false);
  });

  it('treats an empty wallet list as no wallet', () => {
    expect(isWalletListResolvedNoWallet({ wallets: [] })).toBe(true);
  });

  it('treats mocked and deprecated wallet records as no usable wallet', () => {
    expect(
      isWalletListResolvedNoWallet({
        wallets: [
          {
            isMocked: true,
          },
          {
            deprecated: true,
          },
        ],
      }),
    ).toBe(true);
  });

  it('keeps the wallet list non-empty when a real wallet remains', () => {
    expect(
      isWalletListResolvedNoWallet({
        wallets: [
          {
            isMocked: true,
          },
          {},
        ],
      }),
    ).toBe(false);
  });
});

describe('isHomePageMainUIVisible', () => {
  it('blocks readiness while NoWalletContent is rendering its sync-loading spinner', () => {
    expect(
      isHomePageMainUIVisible({
        ready: true,
        isTravelModeRuntime: false,
        hasNoUsableWallet: true,
        showNoWalletContent: true,
        isAccountSelectorSyncLoading: true,
      }),
    ).toBe(false);
  });

  it('blocks readiness in Travel Mode while NoWalletContent is still sync-loading', () => {
    expect(
      isHomePageMainUIVisible({
        ready: false,
        isTravelModeRuntime: true,
        hasNoUsableWallet: true,
        showNoWalletContent: true,
        isAccountSelectorSyncLoading: true,
      }),
    ).toBe(false);
  });

  it('reports readiness once actionable no-wallet content is shown after sync-loading completes', () => {
    expect(
      isHomePageMainUIVisible({
        ready: true,
        isTravelModeRuntime: false,
        hasNoUsableWallet: true,
        showNoWalletContent: true,
        isAccountSelectorSyncLoading: false,
      }),
    ).toBe(true);
  });

  it('reports readiness in Travel Mode once actionable no-wallet content is shown', () => {
    expect(
      isHomePageMainUIVisible({
        ready: false,
        isTravelModeRuntime: true,
        hasNoUsableWallet: true,
        showNoWalletContent: true,
        isAccountSelectorSyncLoading: false,
      }),
    ).toBe(true);
  });

  it('blocks readiness before Home is ready or before showNoWalletContent resolves', () => {
    expect(
      isHomePageMainUIVisible({
        ready: false,
        isTravelModeRuntime: false,
        hasNoUsableWallet: false,
        showNoWalletContent: false,
        isAccountSelectorSyncLoading: false,
      }),
    ).toBe(false);
    expect(
      isHomePageMainUIVisible({
        ready: true,
        isTravelModeRuntime: false,
        hasNoUsableWallet: true,
        showNoWalletContent: false,
        isAccountSelectorSyncLoading: false,
      }),
    ).toBe(false);
  });

  it('reports readiness for actionable usable wallet content regardless of no-wallet sync loading', () => {
    expect(
      isHomePageMainUIVisible({
        ready: true,
        isTravelModeRuntime: false,
        hasNoUsableWallet: false,
        showNoWalletContent: false,
        isAccountSelectorSyncLoading: true,
      }),
    ).toBe(true);
  });
});
