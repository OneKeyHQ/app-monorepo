import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapAddressAccountInfo,
  getSwapAccountNetworkWarningAccountId,
  getSwapAddressAccountSelectorNum,
  getSwapRecipientActionState,
  getSwapRecipientEditorAccountInfo,
  getSwapRecipientValidationAccountId,
  hasSwapFromAddressForVerdict,
  isSwapTargetNetworkAccountAdded,
  resolveSettledSwapRecipientRequired,
  resolveSwapBalanceAccount,
  resolveSwapTargetNetworkAccount,
  resolveSwapTargetNetworkAccountOnce,
  shouldResetSwapRecipientOnAccountNetworkSync,
  shouldShowSwapRecipientAddressInfo,
  shouldShowSwapRecipientEntry,
  shouldUseSwapCustomRecipientAddress,
} from './useSwapAccount.utils';

import type { IAccountSelectorActiveAccountInfo } from '../../../states/jotai/contexts/accountSelector';

function buildAccountInfo({
  accountId,
  ready = true,
}: {
  accountId?: string;
  ready?: boolean;
} = {}): IAccountSelectorActiveAccountInfo {
  return {
    ready,
    account: accountId
      ? ({ id: accountId } as IAccountSelectorActiveAccountInfo['account'])
      : undefined,
    indexedAccount: undefined,
    dbAccount: undefined,
    accountName: '',
    wallet: undefined,
    device: undefined,
    network: undefined,
    vaultSettings: undefined,
    deriveType: undefined,
    deriveInfoItems: [],
  };
}

describe('buildSwapAddressAccountInfo', () => {
  const activeAccount = {
    ...buildAccountInfo({ accountId: 'account-evm-1' }),
    indexedAccount: { id: 'indexed-1' } as NonNullable<
      IAccountSelectorActiveAccountInfo['indexedAccount']
    >,
    dbAccount: { id: 'db-account-1' } as NonNullable<
      IAccountSelectorActiveAccountInfo['dbAccount']
    >,
    wallet: { id: 'wallet-1' } as NonNullable<
      IAccountSelectorActiveAccountInfo['wallet']
    >,
  };
  const targetNetworkAccount = {
    id: 'account-evm-56',
  } as IAccountSelectorActiveAccountInfo['account'];

  it('keeps identity context without exposing the active network account', () => {
    expect(
      buildSwapAddressAccountInfo({
        activeAccount,
        shouldResolveTargetNetworkAccount: true,
      }),
    ).toEqual({
      ...activeAccount,
      account: undefined,
    });
  });

  it('replaces the account only after the target network account resolves', () => {
    expect(
      buildSwapAddressAccountInfo({
        activeAccount,
        shouldResolveTargetNetworkAccount: true,
        targetNetworkAccount,
      }),
    ).toEqual(
      expect.objectContaining({
        account: targetNetworkAccount,
        indexedAccount: activeAccount.indexedAccount,
      }),
    );
  });

  it('keeps the active account for same-network selections', () => {
    expect(
      buildSwapAddressAccountInfo({
        activeAccount,
        shouldResolveTargetNetworkAccount: false,
      }),
    ).toEqual(activeAccount);
  });
});

describe('getSwapAccountNetworkWarningAccountId', () => {
  it('does not reuse the previous network account after a target lookup settles without one', () => {
    expect(
      getSwapAccountNetworkWarningAccountId({
        accountInfo: buildAccountInfo(),
        activeAccount: buildAccountInfo({
          accountId: 'previous-network-account',
        }),
      }),
    ).toBeUndefined();
  });

  it('keeps the legacy active-account fallback when accountInfo is unavailable', () => {
    expect(
      getSwapAccountNetworkWarningAccountId({
        activeAccount: buildAccountInfo({ accountId: 'active-account' }),
      }),
    ).toBe('active-account');
  });
});

describe('getSwapRecipientEditorAccountInfo', () => {
  it('prefers ready recipient ownership information', () => {
    const recipientAccountInfo = buildAccountInfo({
      accountId: 'recipient-account',
    });
    const activeAccount = buildAccountInfo({ accountId: 'active-account' });

    expect(
      getSwapRecipientEditorAccountInfo({
        recipientAccountInfo,
        activeAccount,
      }),
    ).toBe(recipientAccountInfo);
  });

  it('falls back to a ready active account for an external recipient', () => {
    const activeAccount = buildAccountInfo({ accountId: 'active-account' });

    expect(
      getSwapRecipientEditorAccountInfo({
        recipientAccountInfo: undefined,
        activeAccount,
      }),
    ).toBe(activeAccount);
  });

  it('allows a ready editor context before its network account is created', () => {
    const activeAccount = buildAccountInfo();

    expect(
      getSwapRecipientEditorAccountInfo({
        recipientAccountInfo: undefined,
        activeAccount,
      }),
    ).toBe(activeAccount);
  });

  it('waits until an account context is ready', () => {
    expect(
      getSwapRecipientEditorAccountInfo({
        recipientAccountInfo: buildAccountInfo({ ready: false }),
        activeAccount: buildAccountInfo({ ready: false }),
      }),
    ).toBeUndefined();
  });
});

describe('resolveSwapTargetNetworkAccount', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps derive lookup failures unresolved', async () => {
    const getDeriveType = jest.fn(async () => {
      throw new OneKeyLocalError('derive lookup failed');
    });
    const getNetworkAccount = jest.fn(async () => ({ id: 'account-1' }));

    const resolvePromise = resolveSwapTargetNetworkAccount({
      getDeriveType,
      getNetworkAccount,
    });
    const resolveErrorPromise = resolvePromise.catch((error: unknown) => error);
    await jest.runAllTimersAsync();

    await expect(resolveErrorPromise).resolves.toMatchObject({
      message: 'derive lookup failed',
    });
    expect(getDeriveType).toHaveBeenCalledTimes(2);
    expect(getNetworkAccount).not.toHaveBeenCalled();
  });

  it('retries one transient derive lookup failure', async () => {
    const getDeriveType = jest
      .fn()
      .mockRejectedValueOnce(new OneKeyLocalError('derive lookup failed'))
      .mockResolvedValueOnce('BIP84');
    const getNetworkAccount = jest.fn(async () => ({ id: 'account-1' }));

    const resolvePromise = resolveSwapTargetNetworkAccount({
      getDeriveType,
      getNetworkAccount,
    });
    await jest.runAllTimersAsync();

    await expect(resolvePromise).resolves.toEqual({
      account: { id: 'account-1' },
      deriveType: 'BIP84',
    });
    expect(getDeriveType).toHaveBeenCalledTimes(2);
    expect(getNetworkAccount).toHaveBeenCalledWith('BIP84');
  });

  it('preserves the target derive type when its account is missing', async () => {
    const getDeriveType = jest.fn(async () => 'BIP84' as const);
    const getNetworkAccount = jest.fn(async () => {
      throw new OneKeyLocalError('account not found');
    });

    await expect(
      resolveSwapTargetNetworkAccount({
        getDeriveType,
        getNetworkAccount,
      }),
    ).resolves.toEqual({
      account: undefined,
      deriveType: 'BIP84',
    });
    expect(getNetworkAccount).toHaveBeenCalledWith('BIP84');
  });
});

describe('resolveSwapTargetNetworkAccountOnce', () => {
  const result = {
    account: { id: 'account-1' },
    deriveType: 'default' as const,
  };

  it('shares one lookup between callers that ask while it is in flight', async () => {
    let release: (() => void) | undefined;
    const resolve = jest.fn(
      () =>
        new Promise<typeof result>((done) => {
          release = () => done(result);
        }),
    );

    const first = resolveSwapTargetNetworkAccountOnce({ key: 'k', resolve });
    const second = resolveSwapTargetNetworkAccountOnce({ key: 'k', resolve });
    const other = resolveSwapTargetNetworkAccountOnce({
      key: 'other',
      resolve: async () => result,
    });
    release?.();

    await expect(Promise.all([first, second, other])).resolves.toEqual([
      result,
      result,
      result,
    ]);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing once the lookup settles, including a failure', async () => {
    const resolve = jest
      .fn<Promise<typeof result>, []>()
      .mockRejectedValueOnce(new OneKeyLocalError('lookup failed'))
      .mockResolvedValueOnce(result);

    await expect(
      resolveSwapTargetNetworkAccountOnce({ key: 'k', resolve }),
    ).rejects.toThrow('lookup failed');
    await expect(
      resolveSwapTargetNetworkAccountOnce({ key: 'k', resolve }),
    ).resolves.toEqual(result);
    expect(resolve).toHaveBeenCalledTimes(2);
  });
});

describe('getSwapRecipientActionState', () => {
  const validState = {
    isActionDisabled: false,
    isRefreshAction: false,
    noConnectWallet: false,
    hasQuoteToAmount: true,
    recipientAddress: undefined,
    isAddressInfoReady: true,
    providerSupportReceiveAddress: true,
  };

  it('allows recipient entry after target address resolution completes', () => {
    expect(getSwapRecipientActionState(validState)).toEqual({
      shouldEnterRecipient: true,
      shouldDisableAction: false,
    });
  });

  it('disables the action while target address resolution is pending', () => {
    expect(
      getSwapRecipientActionState({
        ...validState,
        isAddressInfoReady: false,
      }),
    ).toEqual({
      shouldEnterRecipient: false,
      shouldDisableAction: true,
    });
  });

  it('disables the action when the provider does not support a recipient', () => {
    expect(
      getSwapRecipientActionState({
        ...validState,
        providerSupportReceiveAddress: false,
      }),
    ).toEqual({
      shouldEnterRecipient: false,
      shouldDisableAction: true,
    });
  });

  it('preserves an existing disabled state when recipient entry is otherwise allowed', () => {
    expect(
      getSwapRecipientActionState({
        ...validState,
        isActionDisabled: true,
      }),
    ).toEqual({
      shouldEnterRecipient: false,
      shouldDisableAction: true,
    });
  });

  it('preserves a refresh action when the recipient address is missing', () => {
    expect(
      getSwapRecipientActionState({
        ...validState,
        isRefreshAction: true,
      }),
    ).toEqual({
      shouldEnterRecipient: false,
      shouldDisableAction: false,
    });
  });

  it('preserves a connect-wallet action when the recipient address is missing', () => {
    expect(
      getSwapRecipientActionState({
        ...validState,
        noConnectWallet: true,
      }),
    ).toEqual({
      shouldEnterRecipient: false,
      shouldDisableAction: false,
    });
  });
});

describe('shouldShowSwapRecipientEntry', () => {
  const baseParams = {
    swapType: ESwapTabSwitchType.SWAP,
    incognitoMode: false,
    recipientAddressSettingOn: false,
    recipientRequired: false,
    providerSupportReceiveAddress: true,
    hasFromToken: true,
    hasToToken: true,
  };

  it('shows the entry when the custom recipient setting is on', () => {
    expect(
      shouldShowSwapRecipientEntry({
        ...baseParams,
        recipientAddressSettingOn: true,
      }),
    ).toBe(true);
  });

  it('hides the entry when the setting is off and no recipient is required', () => {
    expect(shouldShowSwapRecipientEntry(baseParams)).toBe(false);
  });

  it('forces the entry when a recipient is required even with the setting off (OK-58326)', () => {
    expect(
      shouldShowSwapRecipientEntry({
        ...baseParams,
        recipientRequired: true,
      }),
    ).toBe(true);
  });

  it('never shows the entry when the provider does not support a recipient', () => {
    expect(
      shouldShowSwapRecipientEntry({
        ...baseParams,
        recipientRequired: true,
        recipientAddressSettingOn: true,
        providerSupportReceiveAddress: false,
      }),
    ).toBe(false);
  });

  it('keeps the entry hidden in incognito mode on Swap where the inline input owns it', () => {
    expect(
      shouldShowSwapRecipientEntry({
        ...baseParams,
        recipientRequired: true,
        incognitoMode: true,
      }),
    ).toBe(false);
  });

  it('shows the entry in incognito mode on Limit and Stock', () => {
    expect(
      shouldShowSwapRecipientEntry({
        ...baseParams,
        recipientRequired: true,
        incognitoMode: true,
        swapType: ESwapTabSwitchType.LIMIT,
      }),
    ).toBe(true);
    expect(
      shouldShowSwapRecipientEntry({
        ...baseParams,
        recipientRequired: true,
        incognitoMode: true,
        swapType: ESwapTabSwitchType.STOCK,
      }),
    ).toBe(true);
  });

  it('requires both tokens to be selected', () => {
    expect(
      shouldShowSwapRecipientEntry({
        ...baseParams,
        recipientRequired: true,
        hasToToken: false,
      }),
    ).toBe(false);
  });
});

describe('resolveSettledSwapRecipientRequired', () => {
  const settledScope = { scopeKey: 'swap|eth|usdc|sol|sol|acc-1', value: true };

  it('keeps the held verdict while a quote for the same scope is pending', () => {
    expect(
      resolveSettledSwapRecipientRequired({
        previous: settledScope,
        scopeKey: settledScope.scopeKey,
        quoteSettled: false,
        isAddressInfoReady: true,
        recipientRequiredNow: false,
      }),
    ).toBe(settledScope);
  });

  it('adopts the new verdict once the quote settles', () => {
    expect(
      resolveSettledSwapRecipientRequired({
        previous: settledScope,
        scopeKey: settledScope.scopeKey,
        quoteSettled: true,
        isAddressInfoReady: true,
        recipientRequiredNow: false,
      }),
    ).toEqual({ scopeKey: settledScope.scopeKey, value: false });
  });

  it('waits for target address resolution before adopting a verdict', () => {
    expect(
      resolveSettledSwapRecipientRequired({
        previous: settledScope,
        scopeKey: settledScope.scopeKey,
        quoteSettled: true,
        isAddressInfoReady: false,
        recipientRequiredNow: false,
      }),
    ).toBe(settledScope);
  });

  it('drops a previous tab verdict when the scope changes (OK-58326)', () => {
    // Switching Swap -> Limit clears the quote list and quoteEventCompleted
    // without settling a quote, so the stale verdict must not leak over.
    expect(
      resolveSettledSwapRecipientRequired({
        previous: settledScope,
        scopeKey: 'limit|eth|usdc|sol|sol|acc-1',
        quoteSettled: false,
        isAddressInfoReady: true,
        recipientRequiredNow: false,
      }),
    ).toEqual({ scopeKey: 'limit|eth|usdc|sol|sol|acc-1', value: false });
  });

  it('drops the verdict when the token pair or account changes', () => {
    for (const scopeKey of [
      'swap|eth|dai|sol|sol|acc-1',
      'swap|eth|usdc|sol|sol|acc-2',
    ]) {
      expect(
        resolveSettledSwapRecipientRequired({
          previous: settledScope,
          scopeKey,
          quoteSettled: false,
          isAddressInfoReady: true,
          recipientRequiredNow: true,
        }),
      ).toEqual({ scopeKey, value: false });
    }
  });

  it('adopts the verdict on the very render that changes the scope', () => {
    // The verdict lives in a ref, so a scope change that arrives together with
    // already-settled inputs (e.g. sourceAccountId resolving from undefined to
    // a real id) must not discard them — nothing would schedule the follow-up
    // render that recomputes it.
    const scopeKey = 'swap|eth|usdc|sol|sol|acc-1';
    expect(
      resolveSettledSwapRecipientRequired({
        previous: { scopeKey: 'swap|eth|usdc|sol|sol|undefined', value: false },
        scopeKey,
        quoteSettled: true,
        isAddressInfoReady: true,
        recipientRequiredNow: true,
      }),
    ).toEqual({ scopeKey, value: true });
  });
});

describe('getSwapRecipientValidationAccountId', () => {
  it('uses the account when it owns the resolved recipient address', () => {
    expect(
      getSwapRecipientValidationAccountId({
        accountId: 'account-1',
        accountAddress: '0xABCD',
        recipientAddress: '0xabcd',
      }),
    ).toBe('account-1');
  });

  it('omits a source account that could not resolve on the recipient network', () => {
    expect(
      getSwapRecipientValidationAccountId({
        accountId: 'watching--ltc',
        accountAddress: 'ltc1source',
      }),
    ).toBeUndefined();
  });

  it('omits an account that does not own the recipient address', () => {
    expect(
      getSwapRecipientValidationAccountId({
        accountId: 'account-1',
        accountAddress: '0xaaaa',
        recipientAddress: '0xbbbb',
      }),
    ).toBeUndefined();
  });
});

describe('getSwapAddressAccountSelectorNum', () => {
  it('uses the source account for the FROM address', () => {
    expect(
      getSwapAddressAccountSelectorNum({
        type: ESwapDirectionType.FROM,
        swapToAnotherAccountSwitchOn: true,
      }),
    ).toBe(0);
  });

  it('uses the source account for the TO address when custom recipient is off', () => {
    expect(
      getSwapAddressAccountSelectorNum({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: false,
      }),
    ).toBe(0);
  });

  it('uses the recipient account for the TO address when custom recipient is on', () => {
    expect(
      getSwapAddressAccountSelectorNum({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
      }),
    ).toBe(1);
  });
});

describe('shouldResetSwapRecipientOnAccountNetworkSync', () => {
  it('keeps a saved recipient while the current tab temporarily uses another token network', () => {
    expect(
      shouldResetSwapRecipientOnAccountNetworkSync({
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--1',
        hasTargetWallet: true,
        targetAccountId: 'account-1',
        sourceAccountId: 'account-1',
        providerSupportReceiveAddress: true,
      }),
    ).toBe(false);
  });

  it('resets when the current provider does not support a custom recipient', () => {
    expect(
      shouldResetSwapRecipientOnAccountNetworkSync({
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--1',
        hasTargetWallet: true,
        targetAccountId: 'account-1',
        sourceAccountId: 'account-1',
        providerSupportReceiveAddress: false,
      }),
    ).toBe(true);
  });

  it('resets an empty target wallet without a confirmed recipient network', () => {
    expect(
      shouldResetSwapRecipientOnAccountNetworkSync({
        hasTargetWallet: true,
        sourceAccountId: 'account-1',
        providerSupportReceiveAddress: true,
      }),
    ).toBe(true);
  });

  it('resets when a different target account was selected but not confirmed', () => {
    expect(
      shouldResetSwapRecipientOnAccountNetworkSync({
        selectedRecipientNetworkId: 'evm--1',
        hasTargetWallet: true,
        targetAccountId: 'account-2',
        sourceAccountId: 'account-1',
        providerSupportReceiveAddress: true,
      }),
    ).toBe(true);
  });
});

describe('shouldUseSwapCustomRecipientAddress', () => {
  it('keeps a confirmed custom recipient when the TO account is still empty', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--1',
        activeNetworkId: 'evm--1',
        tokenNetworkId: 'evm--1',
        isAllNetwork: false,
      }),
    ).toBe(true);
  });

  it('keeps an EVM recipient when switching between EVM token networks', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--56',
        activeNetworkId: 'evm--1',
        tokenNetworkId: 'evm--1',
        isAllNetwork: false,
      }),
    ).toBe(true);
  });

  it('falls back when the confirmed recipient belongs to an incompatible network', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'sol--101',
        activeNetworkId: 'evm--1',
        tokenNetworkId: 'evm--1',
        isAllNetwork: false,
      }),
    ).toBe(false);
  });

  it.each([
    ['evm--1', 'sol--101'],
    ['sol--101', 'evm--1'],
  ])(
    'does not use the old %s recipient when the token changes to incompatible %s',
    (oldNetworkId, tokenNetworkId) => {
      expect(
        shouldUseSwapCustomRecipientAddress({
          type: ESwapDirectionType.TO,
          swapToAnotherAccountSwitchOn: true,
          selectedRecipientAddress: 'test-recipient',
          selectedRecipientNetworkId: oldNetworkId,
          activeNetworkId: oldNetworkId,
          tokenNetworkId,
          isAllNetwork: false,
        }),
      ).toBe(false);
    },
  );

  it('keeps an EVM recipient on another EVM token network when the active network is incompatible', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: 'test-recipient',
        selectedRecipientNetworkId: 'evm--1',
        activeNetworkId: 'sol--101',
        tokenNetworkId: 'evm--56',
        isAllNetwork: false,
      }),
    ).toBe(true);
  });

  it('uses the active network as fallback when there is no token network', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: 'test-recipient',
        selectedRecipientNetworkId: 'evm--1',
        activeNetworkId: 'evm--56',
        tokenNetworkId: undefined,
        isAllNetwork: false,
      }),
    ).toBe(true);
  });

  it('does not use a recipient for an all-network account without a token network', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: 'test-recipient',
        selectedRecipientNetworkId: 'evm--1',
        activeNetworkId: 'onekeyall--all',
        tokenNetworkId: undefined,
        isAllNetwork: true,
      }),
    ).toBe(false);
  });

  it('allows the confirmed recipient on all-network accounts when the token network is compatible', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--1',
        activeNetworkId: 'onekeyall--all',
        tokenNetworkId: 'evm--1',
        isAllNetwork: true,
      }),
    ).toBe(true);
  });

  it('falls back on all-network accounts when the confirmed recipient is incompatible with the token network', () => {
    expect(
      shouldUseSwapCustomRecipientAddress({
        type: ESwapDirectionType.TO,
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: 'sol-recipient',
        selectedRecipientNetworkId: 'sol--101',
        activeNetworkId: 'onekeyall--all',
        tokenNetworkId: 'evm--1',
        isAllNetwork: true,
      }),
    ).toBe(false);
  });
});

describe('shouldShowSwapRecipientAddressInfo', () => {
  it('shows the selected recipient info when the selected network matches the target token network', () => {
    expect(
      shouldShowSwapRecipientAddressInfo({
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--1',
        toTokenNetworkId: 'evm--1',
        toAddressNetworkId: 'evm--1',
      }),
    ).toBe(true);
  });

  it('shows the selected recipient info when switching between EVM networks', () => {
    expect(
      shouldShowSwapRecipientAddressInfo({
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--56',
        toTokenNetworkId: 'evm--1',
        toAddressNetworkId: 'evm--1',
      }),
    ).toBe(true);
  });

  it('falls back when the selected recipient belongs to an incompatible network', () => {
    expect(
      shouldShowSwapRecipientAddressInfo({
        swapToAnotherAccountSwitchOn: true,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'sol--101',
        toTokenNetworkId: 'evm--1',
        toAddressNetworkId: 'evm--1',
      }),
    ).toBe(false);
  });

  it('falls back when the recipient switch is off', () => {
    expect(
      shouldShowSwapRecipientAddressInfo({
        swapToAnotherAccountSwitchOn: false,
        selectedRecipientAddress: '0x1234',
        selectedRecipientNetworkId: 'evm--1',
        toTokenNetworkId: 'evm--1',
        toAddressNetworkId: 'evm--1',
      }),
    ).toBe(false);
  });
});

describe('hasSwapFromAddressForVerdict', () => {
  it('holds the verdict while the cross-network lookup is pending', () => {
    expect(
      hasSwapFromAddressForVerdict({
        address: undefined,
        isAddressInfoReady: false,
      }),
    ).toBe(true);
  });

  it('reports a missing address only once the lookup has settled', () => {
    expect(
      hasSwapFromAddressForVerdict({
        address: undefined,
        isAddressInfoReady: true,
      }),
    ).toBe(false);
    expect(
      hasSwapFromAddressForVerdict({
        address: '0xabc',
        isAddressInfoReady: true,
      }),
    ).toBe(true);
  });
});

describe('resolveSwapBalanceAccount', () => {
  const networkId = 'sol--101';
  const activeAccount = {
    ...buildAccountInfo({ accountId: 'sol-selected' }),
    network: { id: networkId } as NonNullable<
      IAccountSelectorActiveAccountInfo['network']
    >,
    deriveType: 'default' as const,
  };
  const targetAccount = {
    ...activeAccount.account,
    id: 'sol-global',
  } as NonNullable<IAccountSelectorActiveAccountInfo['account']>;

  it('uses the actual active sending account on the same network', async () => {
    const resolveNetworkAccount = jest.fn().mockResolvedValue(targetAccount);
    await expect(
      resolveSwapBalanceAccount({
        activeAccount,
        networkId,
        resolveNetworkAccount,
      }),
    ).resolves.toBe(activeAccount.account);
    expect(resolveNetworkAccount).not.toHaveBeenCalled();
  });

  it.each(['evm--1', 'all--0'])(
    'uses the Swap target resolver from %s instead of a Market derive selection',
    async (activeNetworkId) => {
      const resolveNetworkAccount = jest.fn().mockResolvedValue(targetAccount);
      await expect(
        resolveSwapBalanceAccount({
          activeAccount: {
            ...activeAccount,
            network: {
              ...activeAccount.network,
              id: activeNetworkId,
            } as NonNullable<IAccountSelectorActiveAccountInfo['network']>,
          },
          networkId,
          resolveNetworkAccount,
        }),
      ).resolves.toBe(targetAccount);
      expect(resolveNetworkAccount).toHaveBeenCalledTimes(1);
    },
  );

  it('does not publish an account before account selection is ready', async () => {
    const resolveNetworkAccount = jest.fn().mockResolvedValue(targetAccount);
    await expect(
      resolveSwapBalanceAccount({
        activeAccount: { ...activeAccount, ready: false },
        networkId,
        resolveNetworkAccount,
      }),
    ).resolves.toBeUndefined();
    expect(resolveNetworkAccount).not.toHaveBeenCalled();
  });

  it('does not reuse the source account when target resolution finds no account', async () => {
    await expect(
      resolveSwapBalanceAccount({
        activeAccount,
        networkId: 'evm--1',
        resolveNetworkAccount: jest.fn().mockResolvedValue(undefined),
      }),
    ).resolves.toBeUndefined();
  });
});

describe('isSwapTargetNetworkAccountAdded', () => {
  const scope = {
    walletId: 'hd-1',
    indexedAccountId: 'hd-1--0',
    networkId: 'btc--0',
  };
  const created = { impl: 'btc', indexedAccountId: 'hd-1--0' };

  it('matches the selected account gaining an address on the traded network', () => {
    expect(
      isSwapTargetNetworkAccountAdded({
        ...scope,
        event: { walletId: 'hd-1', accounts: [created] },
      }),
    ).toBe(true);
  });

  it('matches any network of the chain family the address is shared across', () => {
    expect(
      isSwapTargetNetworkAccountAdded({
        ...scope,
        networkId: 'evm--42161',
        event: {
          walletId: 'hd-1',
          accounts: [{ impl: 'evm', indexedAccountId: 'hd-1--0' }],
        },
      }),
    ).toBe(true);
  });

  it('ignores another wallet, another account and another chain family', () => {
    expect(
      isSwapTargetNetworkAccountAdded({
        ...scope,
        event: { walletId: 'hd-2', accounts: [created] },
      }),
    ).toBe(false);
    expect(
      isSwapTargetNetworkAccountAdded({
        ...scope,
        event: {
          walletId: 'hd-1',
          accounts: [{ ...created, indexedAccountId: 'hd-1--1' }],
        },
      }),
    ).toBe(false);
    expect(
      isSwapTargetNetworkAccountAdded({
        ...scope,
        event: { walletId: 'hd-1', accounts: [{ ...created, impl: 'sol' }] },
      }),
    ).toBe(false);
  });

  it('matches nothing before the wallet, account and network are known', () => {
    const event = { walletId: 'hd-1', accounts: [created] };
    expect(
      isSwapTargetNetworkAccountAdded({ ...scope, walletId: undefined, event }),
    ).toBe(false);
    expect(
      isSwapTargetNetworkAccountAdded({
        ...scope,
        indexedAccountId: undefined,
        event,
      }),
    ).toBe(false);
    expect(
      isSwapTargetNetworkAccountAdded({
        ...scope,
        networkId: undefined,
        event,
      }),
    ).toBe(false);
  });
});
