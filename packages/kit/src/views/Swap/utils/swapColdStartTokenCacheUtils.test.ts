import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { SolanaUSDC } from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getSwapNetworkDefaultTokenPair } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import { swapProFeatureConfig } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapAutomaticDefaultTokenContext,
  buildSwapDefaultSelectedTokensForNetwork,
  buildSwapDefaultSelectedTokensFromHomeAccount,
  buildSwapDefaultTokenSeed,
  buildSwapInitParamsConsumptionKey,
  buildSwapSelectedAccountSyncedFromHome,
  buildSwapSelectedTokensColdStartAccountKey,
  buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount,
  buildSwapSelectedTokensColdStartContext,
  getSelectedTokensColdStartChannelSupport,
  getSwapSelectedTokensColdStartContextNetworkId,
  getSwapSelectedTokensContextForAnotherHomeOwner,
  getSwapTokenSupportTypes,
  isSwapAccountSelectionSyncAccepted,
  isSwapSelectedTokensColdStartContextMatched,
  isSwapSelectedTokensColdStartContextValidForAccountNetworkSync,
  isSwapTokenSupportedBySwapType,
  prepareSwapSelectedAccountSyncedFromHome,
  resolveSwapDefaultTokensState,
  resolveSwapTokenNetworkLogoURI,
  shouldClearSwapSelectedTokensOnHomeAccountUpdate,
  shouldDeferSwapDefaultSelectedTokenSyncForNativePro,
  shouldHandleSwapColdStartHomeAccountUpdate,
  shouldMarkSwapInitialSelectedTokensSynced,
  shouldPreserveSwapUserInputAmountOnAccountSwitch,
  shouldPreserveSwapUserInputOnAccountSwitch,
  shouldSkipSwapDefaultSelectedTokenSync,
  shouldSyncSwapSelectedAccountOnHomeAccountUpdate,
  shouldWaitForSwapDefaultConfig,
} from './swapColdStartTokenCacheUtils';
import {
  getSwapBackendDefaultTokensForSeed,
  getSwapDefaultTokenSeedContextForSyncedHomeAccount,
  getSwapSelectedTokensHomeAccountSyncAction,
  isSwapHomeAccountSyncSelectionCurrent,
  shouldClearSwapSelectedTokensBeforeHomeAccountSync,
  shouldDeferSwapDefaultTokenSeedContextUpdate,
} from './swapDefaultTokenSeedUtils';

import type { IAccountSelectorActiveAccountInfo } from '../../../states/jotai/contexts/accountSelector';

describe('isSwapAccountSelectionSyncAccepted', () => {
  it.each(['commit', 'noop'])('accepts %s', (outcome) => {
    expect(isSwapAccountSelectionSyncAccepted(outcome)).toBe(true);
  });

  it.each([
    'skip-older-event',
    'skip-equal-event-conflict',
    'skip-unversioned-event',
    'stale',
  ])('rejects %s', (outcome) => {
    expect(isSwapAccountSelectionSyncAccepted(outcome)).toBe(false);
  });
});

describe('Swap default configuration readiness', () => {
  it.each([
    { isWeb: true, xmrSupported: true, ethSupported: true },
    { isWeb: false, xmrSupported: false, ethSupported: true },
    { isWeb: false, xmrSupported: true, ethSupported: false },
  ])(
    'requires app support and two cross-chain networks for XMR defaults (%j)',
    ({ isWeb, xmrSupported, ethSupported }) => {
      const platform = jest.replaceProperty(platformEnv, 'isWeb', isWeb);
      try {
        expect(
          resolveSwapDefaultTokensState({
            networkId: 'xmr--0',
            swapNetworks: [
              {
                networkId: 'xmr--0',
                name: 'Monero',
                symbol: 'XMR',
                supportCrossChainSwap: xmrSupported,
              },
              {
                networkId: 'evm--1',
                name: 'Ethereum',
                symbol: 'ETH',
                supportCrossChainSwap: ethSupported,
              },
            ],
          }),
        ).toEqual({ status: 'empty' });
      } finally {
        platform.restore();
      }
    },
  );

  const configuredFromToken: ISwapToken = {
    networkId: 'evm--1',
    contractAddress: '0xconfigured-usdt',
    symbol: 'USDT',
    decimals: 6,
  };
  const configuredToToken: ISwapToken = {
    networkId: 'evm--1',
    contractAddress: '0xconfigured-weth',
    symbol: 'WETH',
    decimals: 18,
  };
  const swapNetworks: ISwapNetwork[] = [
    {
      networkId: 'evm--1',
      name: 'Ethereum',
      symbol: 'ETH',
      defaultSelectTokenDetail: {
        from: configuredFromToken,
        to: configuredToToken,
      },
    },
  ];

  it('does not treat cached backend tokens as a fallback on a chain without local defaults', () => {
    const networkId = 'evm--250';
    const cachedNetworks = swapNetworks.map((network) => ({
      ...network,
      networkId,
      defaultSelectTokenDetail: {
        from: { ...configuredFromToken, networkId },
        to: { ...configuredToToken, networkId },
      },
    }));
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId,
        swapNetworks: cachedNetworks,
        defaultConfigStatus: 'success',
      }),
    ).toBeDefined();
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId,
        swapNetworks: cachedNetworks,
        defaultConfigStatus: 'failed',
      }),
    ).toBeUndefined();
  });

  it.each([undefined, ESwapTabSwitchType.SWAP])(
    'waits for configuration without exposing placeholders for the %s mode',
    (swapType) => {
      expect(
        shouldWaitForSwapDefaultConfig({
          networkId: 'evm--1',
          swapType,
          defaultConfigStatus: 'pending',
        }),
      ).toBe(true);
      expect(
        buildSwapDefaultSelectedTokensForNetwork({
          networkId: 'evm--1',
          swapType,
          swapNetworks,
          defaultConfigStatus: 'pending',
        }),
      ).toBeUndefined();
      expect(
        buildSwapDefaultSelectedTokensFromHomeAccount({
          homeSelectedAccount: buildSelectedAccount(),
          swapType,
          swapNetworks,
          defaultConfigStatus: 'pending',
        }),
      ).toBeUndefined();
    },
  );

  it('uses fresh backend defaults after success and local defaults after failure', () => {
    expect(
      resolveSwapDefaultTokensState({
        networkId: 'evm--1',
        swapNetworks,
        defaultConfigStatus: 'pending',
      }),
    ).toEqual({ status: 'loading' });
    const localDefaults = buildSwapDefaultSelectedTokensForNetwork({
      networkId: 'evm--1',
    });
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId: 'evm--1',
        swapNetworks,
        defaultConfigStatus: 'success',
      }),
    ).toEqual({
      fromToken: configuredFromToken,
      toToken: configuredToToken,
      swapType: ESwapTabSwitchType.SWAP,
    });
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId: 'evm--1',
        swapNetworks,
        defaultConfigStatus: 'failed',
      }),
    ).toEqual(localDefaults);
    expect(
      buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: buildSelectedAccount(),
        swapNetworks,
        defaultConfigStatus: 'failed',
        now: 1,
      }),
    ).toEqual(
      buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: buildSelectedAccount(),
        now: 1,
      }),
    );
  });

  it.each([
    { networkId: 'evm--1', swapType: ESwapTabSwitchType.LIMIT },
    { networkId: 'evm--1', swapType: ESwapTabSwitchType.BRIDGE },
    { networkId: 'evm--1', swapType: ESwapTabSwitchType.STOCK },
  ])(
    'preserves the $networkId $swapType default owner while pending',
    (args) => {
      expect(
        shouldWaitForSwapDefaultConfig({
          ...args,
          defaultConfigStatus: 'pending',
        }),
      ).toBe(false);
      expect(
        buildSwapDefaultSelectedTokensForNetwork({
          ...args,
          swapNetworks,
          defaultConfigStatus: 'pending',
        }),
      ).toEqual(
        buildSwapDefaultSelectedTokensForNetwork({ ...args, swapNetworks }),
      );
    },
  );

  it('clears the previous owner while loading, then resolves API or fallback defaults', () => {
    const args = {
      homeSelectedAccount: buildSelectedAccount({
        indexedAccountId: 'new-home-account',
      }),
      swapSelectedAccount: buildSelectedAccount(),
      hasSelectedTokens: true,
      swapType: ESwapTabSwitchType.SWAP,
      swapNetworks,
      now: 1,
    };
    expect(
      getSwapSelectedTokensHomeAccountSyncAction({
        ...args,
        defaultConfigStatus: 'pending',
      }),
    ).toEqual({ type: 'clear' });
    expect(
      getSwapSelectedTokensHomeAccountSyncAction({
        ...args,
        defaultConfigStatus: 'success',
      }),
    ).toEqual({
      type: 'replace-with-defaults',
      defaultTokens: expect.objectContaining({
        fromToken: configuredFromToken,
        toToken: configuredToToken,
      }),
    });
    expect(
      getSwapSelectedTokensHomeAccountSyncAction({
        ...args,
        defaultConfigStatus: 'failed',
      }),
    ).toEqual({
      type: 'replace-with-defaults',
      defaultTokens: buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: args.homeSelectedAccount,
        now: 1,
      }),
    });
  });

  it.each([
    { preserveSelectedTokens: true },
    { deferSelectedTokenSync: true },
    { swapType: ESwapTabSwitchType.STOCK },
    {
      swapSelectedAccount: buildSelectedAccount({
        indexedAccountId: 'new-home-account',
      }),
    },
  ])(
    'preserves explicit input and unchanged owners while config is pending: %o',
    (overrides) => {
      expect(
        getSwapSelectedTokensHomeAccountSyncAction({
          homeSelectedAccount: buildSelectedAccount({
            indexedAccountId: 'new-home-account',
          }),
          swapSelectedAccount: buildSelectedAccount(),
          hasSelectedTokens: true,
          initialSelectedTokensSynced: true,
          swapType: ESwapTabSwitchType.SWAP,
          defaultConfigStatus: 'pending',
          ...overrides,
        }),
      ).toEqual({ type: 'preserve' });
    },
  );

  it.each(['pending', 'failed'] as const)(
    'does not reconcile a saved automatic seed with cached details when %s',
    (defaultConfigStatus) => {
      const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: buildSelectedAccount(),
        now: 1,
      });
      const args = {
        cachedContext: defaults?.context,
        currentContext: defaults?.context,
        fromToken: defaults?.fromToken,
        toToken: defaults?.toToken,
        selectedAccount: buildSelectedAccount(),
        swapNetworks,
        preserveSelectedTokens: false,
      };
      expect(
        getSwapBackendDefaultTokensForSeed({ ...args, defaultConfigStatus }),
      ).toBeUndefined();
      expect(
        getSwapBackendDefaultTokensForSeed({
          ...args,
          defaultConfigStatus: 'success',
        }),
      ).toEqual({
        fromToken: configuredFromToken,
        toToken: configuredToToken,
        swapType: ESwapTabSwitchType.SWAP,
      });
    },
  );
});

function buildActiveAccount(
  overrides: Partial<IAccountSelectorActiveAccountInfo> = {},
): IAccountSelectorActiveAccountInfo {
  return {
    ready: true,
    account: {
      id: 'account-evm-1',
    } as IAccountSelectorActiveAccountInfo['account'],
    indexedAccount: {
      id: 'indexed-account-1',
    } as IAccountSelectorActiveAccountInfo['indexedAccount'],
    dbAccount: {
      id: 'db-account-1',
    } as IAccountSelectorActiveAccountInfo['dbAccount'],
    accountName: 'Account 1',
    wallet: {
      id: 'wallet-1',
    } as IAccountSelectorActiveAccountInfo['wallet'],
    device: undefined,
    network: {
      id: 'evm--1',
    } as IAccountSelectorActiveAccountInfo['network'],
    vaultSettings: undefined,
    deriveType: 'default',
    deriveInfoItems: [],
    ...overrides,
  };
}

function buildSelectedAccount(
  overrides: Partial<IAccountSelectorSelectedAccount> = {},
): IAccountSelectorSelectedAccount {
  return {
    walletId: 'wallet-1',
    indexedAccountId: 'indexed-account-1',
    othersWalletAccountId: undefined,
    networkId: 'evm--1',
    deriveType: 'default',
    focusedWallet: 'wallet-1',
    ...overrides,
  };
}

function buildSwapToken(networkId: string): ISwapToken {
  return {
    networkId,
  } as ISwapToken;
}

function buildSwapNetwork({
  networkId,
  supportCrossChainSwap,
  supportLimit,
  supportTwap,
  supportSingleSwap,
  supportStock,
}: {
  networkId: string;
  supportCrossChainSwap?: boolean;
  supportLimit?: boolean;
  supportTwap?: boolean;
  supportSingleSwap?: boolean;
  supportStock?: boolean;
}): ISwapNetwork {
  return {
    networkId,
    supportCrossChainSwap,
    supportLimit,
    supportTwap,
    supportSingleSwap,
    supportStock,
  } as ISwapNetwork;
}

describe('swap cold-start selected token context', () => {
  it('confirms a landed Home selection only for the same owner and network while allowing derive correction', () => {
    const homeSelectedAccount = buildSelectedAccount({ networkId: 'btc--0' });
    expect(
      isSwapHomeAccountSyncSelectionCurrent({
        homeSelectedAccount,
        selectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          deriveType: 'BIP44',
        }),
      }),
    ).toBe(true);
    expect(
      isSwapHomeAccountSyncSelectionCurrent({
        homeSelectedAccount,
        selectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          indexedAccountId: 'queued-account',
        }),
      }),
    ).toBe(false);
    expect(
      isSwapHomeAccountSyncSelectionCurrent({
        homeSelectedAccount,
        selectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          walletId: 'queued-wallet',
        }),
      }),
    ).toBe(false);
    expect(
      isSwapHomeAccountSyncSelectionCurrent({
        homeSelectedAccount,
        selectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
      }),
    ).toBe(false);
    expect(
      isSwapHomeAccountSyncSelectionCurrent({
        homeSelectedAccount: buildSelectedAccount({ networkId: undefined }),
        selectedAccount: buildSelectedAccount(),
      }),
    ).toBe(false);
    expect(isSwapHomeAccountSyncSelectionCurrent({})).toBe(false);
  });

  it('preserves a Home seed before either Swap selected or active ownership has caught up', () => {
    const homeSelectedAccount = buildSelectedAccount({
      walletId: 'wallet-new',
      indexedAccountId: 'indexed-new',
      networkId: 'btc--0',
    });
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount,
      now: 1,
    });
    if (!defaults) {
      throw new OneKeyLocalError('Expected Bitcoin Home defaults.');
    }
    const oldContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount(),
      networkId: 'evm--1',
    });
    expect(
      shouldDeferSwapDefaultTokenSeedContextUpdate({
        cachedContext: defaults.context,
        currentContext: oldContext,
      }),
    ).toBe(true);
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        cachedContext: defaults.context,
        homeSelectedAccount,
        selectedAccount: buildSelectedAccount(),
        fromToken: defaults.fromToken,
        toToken: defaults.toToken,
      }),
    ).toBeUndefined();
  });

  it('defers only automatic seed contexts until their ownership matches', () => {
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount(),
    });
    if (!defaults) {
      throw new OneKeyLocalError('Expected Ethereum Home defaults.');
    }
    expect(
      shouldDeferSwapDefaultTokenSeedContextUpdate({
        cachedContext: defaults.context,
        currentContext: defaults.context,
      }),
    ).toBe(false);
    expect(
      shouldDeferSwapDefaultTokenSeedContextUpdate({
        cachedContext: defaults.context,
        currentContext: { ...defaults.context, networkId: 'onekeyall--0' },
      }),
    ).toBe(true);
    expect(
      shouldDeferSwapDefaultTokenSeedContextUpdate({
        cachedContext: defaults.context,
      }),
    ).toBe(true);
    expect(
      shouldDeferSwapDefaultTokenSeedContextUpdate({
        cachedContext: { ...defaults.context, defaultTokenSeed: undefined },
        currentContext: { ...defaults.context, accountKey: 'different-owner' },
      }),
    ).toBe(false);
    expect(shouldDeferSwapDefaultTokenSeedContextUpdate({})).toBe(false);
  });

  it('uses the landed Home selection derive type without changing the seed or its context metadata', () => {
    const homeSelectedAccount = buildSelectedAccount({ networkId: 'btc--0' });
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount,
      now: 1,
    });
    if (!defaults) {
      throw new OneKeyLocalError('Expected Bitcoin Home defaults.');
    }
    const selectedAccount = buildSelectedAccount({
      networkId: 'btc--0',
      deriveType: 'BIP44',
    });
    const context = getSwapDefaultTokenSeedContextForSyncedHomeAccount({
      cachedContext: defaults.context,
      homeSelectedAccount,
      selectedAccount,
      fromToken: defaults.fromToken,
      toToken: defaults.toToken,
    });
    expect(context).toEqual({
      ...defaults.context,
      accountKey:
        buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
          selectedAccount,
        ),
    });
    expect(context?.defaultTokenSeed).toBe(defaults.context.defaultTokenSeed);
    expect(defaults.context.accountKey).toBe(
      'wallet-1|indexed-account-1|default',
    );
    expect(
      shouldDeferSwapDefaultTokenSeedContextUpdate({
        cachedContext: context,
        currentContext: context,
      }),
    ).toBe(false);
  });

  it('does not retag cancelled, changed or differently owned Home seeds', () => {
    const homeSelectedAccount = buildSelectedAccount();
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount,
    });
    if (!defaults?.fromToken || !defaults.toToken) {
      throw new OneKeyLocalError('Expected an Ethereum Home token pair.');
    }
    const args = {
      cachedContext: defaults.context,
      homeSelectedAccount,
      selectedAccount: buildSelectedAccount({ deriveType: 'BIP44' }),
      fromToken: defaults.fromToken,
      toToken: defaults.toToken,
    };
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        ...args,
        cachedContext: { ...defaults.context, defaultTokenSeed: undefined },
      }),
    ).toBeUndefined();
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        ...args,
        cachedContext: {
          ...defaults.context,
          accountKey: 'other|account|default',
        },
      }),
    ).toBeUndefined();
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        ...args,
        selectedAccount: buildSelectedAccount({ indexedAccountId: 'other' }),
      }),
    ).toBeUndefined();
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        ...args,
        selectedAccount: buildSelectedAccount({ networkId: 'evm--56' }),
      }),
    ).toBeUndefined();
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        ...args,
        homeSelectedAccount: buildSelectedAccount({ networkId: 'evm--56' }),
      }),
    ).toBeUndefined();
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        ...args,
        fromToken: { ...defaults.fromToken, contractAddress: '0xmanual-from' },
      }),
    ).toBeUndefined();
    expect(
      getSwapDefaultTokenSeedContextForSyncedHomeAccount({
        ...args,
        toToken: { ...defaults.toToken, contractAddress: '0xmanual-to' },
      }),
    ).toBeUndefined();
  });

  it('uses backend defaults for Swap and All while keeping Bridge, Limit and Stock ownership', () => {
    const fromToken: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
    };
    const toToken: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '0xusdt',
      symbol: 'USDT',
      decimals: 6,
    };
    const swapNetworks: ISwapNetwork[] = [
      {
        networkId: 'evm--1',
        name: 'Ethereum',
        symbol: 'ETH',
        defaultSelectTokenDetail: { from: fromToken, to: toToken },
      },
    ];
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId: 'evm--1',
        swapNetworks,
      })?.toToken?.symbol,
    ).toBe('USDT');
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId: 'evm--1',
        swapType: ESwapTabSwitchType.BRIDGE,
        swapNetworks,
      })?.toToken?.networkId,
    ).not.toBe('evm--1');
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId: 'evm--1',
        swapType: ESwapTabSwitchType.LIMIT,
        swapNetworks,
      })?.toToken?.symbol,
    ).not.toBe('USDT');
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId: 'onekeyall--0',
        swapNetworks,
      })?.toToken?.symbol,
    ).toBe('USDT');
    expect(
      buildSwapDefaultSelectedTokensForNetwork({
        networkId: 'evm--1',
        swapType: ESwapTabSwitchType.STOCK,
        swapNetworks,
      }),
    ).toBeUndefined();
  });

  it('reconciles only untouched automatic seeds belonging to the resolved and selected owner', () => {
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
    });
    const fromToken = defaults?.fromToken;
    const toToken: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '0xusdt',
      symbol: 'USDT',
      decimals: 6,
    };
    const swapNetworks: ISwapNetwork[] = [
      {
        networkId: 'evm--1',
        name: 'Ethereum',
        symbol: 'ETH',
        defaultSelectTokenDetail: { from: fromToken, to: toToken },
      },
    ];
    const args = {
      cachedContext: defaults?.context,
      currentContext: defaults?.context,
      fromToken,
      toToken: defaults?.toToken,
      selectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
      swapNetworks,
      preserveSelectedTokens: false,
    };
    expect(getSwapBackendDefaultTokensForSeed(args)?.toToken).toBe(toToken);
    expect(
      getSwapBackendDefaultTokensForSeed({
        ...args,
        selectedAccount: buildSelectedAccount({
          indexedAccountId: 'different',
        }),
      }),
    ).toBeUndefined();
    expect(
      getSwapBackendDefaultTokensForSeed({
        ...args,
        currentContext: defaults
          ? { ...defaults.context, accountKey: 'old-owner' }
          : undefined,
      }),
    ).toBeUndefined();
    expect(
      getSwapBackendDefaultTokensForSeed({
        ...args,
        toToken: { ...toToken, contractAddress: '0xmanual' },
      }),
    ).toBeUndefined();
    expect(
      getSwapBackendDefaultTokensForSeed({
        ...args,
        preserveSelectedTokens: true,
      }),
    ).toBeUndefined();
    expect(buildSwapDefaultTokenSeed({ fromToken, toToken })).toEqual({
      fromToken: fromToken
        ? {
            networkId: fromToken.networkId,
            contractAddress: fromToken.contractAddress,
          }
        : undefined,
      toToken: { networkId: 'evm--1', contractAddress: '0xusdt' },
    });
  });
  it('resolves each token network logo from its own network identity', () => {
    const swapNetworks = [
      {
        networkId: 'evm--1',
        logoURI: 'https://example.com/eth.png',
      },
      {
        networkId: 'evm--56',
        logoURI: 'https://example.com/bsc.png',
      },
    ] as ISwapNetwork[];

    expect(
      resolveSwapTokenNetworkLogoURI({
        swapNetworks,
        token: {
          networkId: 'evm--56',
          networkLogoURI: 'https://example.com/eth.png',
        } as ISwapToken,
      }),
    ).toBe('https://example.com/bsc.png');
  });

  it('preserves swap user input when selected tokens and from amount are present', () => {
    expect(
      shouldPreserveSwapUserInputOnAccountSwitch({
        fromTokenAmount: { value: '0.01', isInput: true },
        hasSelectedTokens: true,
      }),
    ).toBe(true);
  });

  it('preserves swap user input when selected tokens and to amount are present', () => {
    expect(
      shouldPreserveSwapUserInputOnAccountSwitch({
        hasSelectedTokens: true,
        toTokenAmount: { value: '100', isInput: true },
      }),
    ).toBe(true);
  });

  it('does not preserve swap user input for imported params or non-input amounts', () => {
    expect(
      shouldPreserveSwapUserInputOnAccountSwitch({
        fromTokenAmount: { value: '0.01', isInput: true },
        hasImportParams: true,
        hasSelectedTokens: true,
      }),
    ).toBe(false);
    expect(
      shouldPreserveSwapUserInputOnAccountSwitch({
        fromTokenAmount: { value: '0.01', isInput: false },
        hasSelectedTokens: true,
      }),
    ).toBe(false);
    expect(
      shouldPreserveSwapUserInputOnAccountSwitch({
        fromTokenAmount: { value: '0.01', isInput: true },
        hasSelectedTokens: false,
      }),
    ).toBe(false);
  });

  it('preserves swap user input amount even when selected token refs are temporarily empty', () => {
    expect(
      shouldPreserveSwapUserInputAmountOnAccountSwitch({
        fromTokenAmount: { value: '0.01', isInput: true },
      }),
    ).toBe(true);
    expect(
      shouldPreserveSwapUserInputOnAccountSwitch({
        fromTokenAmount: { value: '0.01', isInput: true },
        hasSelectedTokens: false,
      }),
    ).toBe(false);
  });

  it('matches when account and network are unchanged', () => {
    const activeAccount = buildActiveAccount();
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount,
      networkId: 'evm--1',
      now: 1,
    });
    const currentContext = buildSwapSelectedTokensColdStartContext({
      activeAccount,
      networkId: 'evm--1',
      now: 2,
    });

    expect(
      isSwapSelectedTokensColdStartContextMatched({
        cachedContext,
        currentContext,
      }),
    ).toBe(true);
  });

  it('does not match ordinary selected-token context when entering Stock', () => {
    const activeAccount = buildActiveAccount();

    expect(
      isSwapSelectedTokensColdStartContextMatched({
        cachedContext: buildSwapSelectedTokensColdStartContext({
          activeAccount,
          networkId: 'evm--56',
          swapType: ESwapTabSwitchType.SWAP,
          now: 1,
        }),
        currentContext: buildSwapSelectedTokensColdStartContext({
          activeAccount,
          networkId: 'evm--56',
          swapType: ESwapTabSwitchType.STOCK,
          now: 2,
        }),
      }),
    ).toBe(false);
  });

  it('invalidates when the network changes', () => {
    const activeAccount = buildActiveAccount();

    expect(
      isSwapSelectedTokensColdStartContextMatched({
        cachedContext: buildSwapSelectedTokensColdStartContext({
          activeAccount,
          networkId: 'evm--1',
          now: 1,
        }),
        currentContext: buildSwapSelectedTokensColdStartContext({
          activeAccount,
          networkId: 'btc--0',
          now: 2,
        }),
      }),
    ).toBe(false);
  });

  it('invalidates when the account changes', () => {
    const cachedAccount = buildActiveAccount();
    const currentAccount = buildActiveAccount({
      indexedAccount: {
        id: 'indexed-account-2',
      } as IAccountSelectorActiveAccountInfo['indexedAccount'],
    });

    expect(
      isSwapSelectedTokensColdStartContextMatched({
        cachedContext: buildSwapSelectedTokensColdStartContext({
          activeAccount: cachedAccount,
          networkId: 'evm--1',
          now: 1,
        }),
        currentContext: buildSwapSelectedTokensColdStartContext({
          activeAccount: currentAccount,
          networkId: 'evm--1',
          now: 2,
        }),
      }),
    ).toBe(false);
  });

  it('treats legacy token cache without owner metadata as invalid', () => {
    const activeAccount = buildActiveAccount();

    expect(
      isSwapSelectedTokensColdStartContextMatched({
        cachedContext: undefined,
        currentContext: buildSwapSelectedTokensColdStartContext({
          activeAccount,
          networkId: 'evm--1',
          now: 1,
        }),
      }),
    ).toBe(false);
  });

  it('falls back to db account id then network account id for non-indexed accounts', () => {
    expect(
      buildSwapSelectedTokensColdStartAccountKey(
        buildActiveAccount({
          indexedAccount: undefined,
          dbAccount: undefined,
          account: {
            id: 'external-account-1',
          } as IAccountSelectorActiveAccountInfo['account'],
        }),
      ),
    ).toBe('wallet-1|external-account-1|default');
  });

  it('builds account key from selected account storage data', () => {
    expect(
      buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
        buildSelectedAccount(),
      ),
    ).toBe('wallet-1|indexed-account-1|default');
  });

  it('builds matching keys for others wallets across active and selected shapes', () => {
    // The runtime active-account key and the persisted selected-account key must
    // resolve to the same string for "others" wallets, where the DB account id
    // (dbAccount.id / othersWalletAccountId) differs from the INetworkAccount id.
    const activeKey = buildSwapSelectedTokensColdStartAccountKey(
      buildActiveAccount({
        indexedAccount: undefined,
        account: {
          id: 'network-account-1',
        } as IAccountSelectorActiveAccountInfo['account'],
        dbAccount: {
          id: 'others-db-account-1',
        } as IAccountSelectorActiveAccountInfo['dbAccount'],
      }),
    );
    const selectedKey =
      buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
        buildSelectedAccount({
          indexedAccountId: undefined,
          othersWalletAccountId: 'others-db-account-1',
        }),
      );

    expect(activeKey).toBe('wallet-1|others-db-account-1|default');
    expect(selectedKey).toBe('wallet-1|others-db-account-1|default');
    expect(activeKey).toBe(selectedKey);
  });

  it('uses the from-token network while single-network account sync is pending', () => {
    expect(
      getSwapSelectedTokensColdStartContextNetworkId({
        accountNetworkId: 'btc--0',
        fromTokenNetworkId: 'evm--1',
      }),
    ).toBe('evm--1');
  });

  it('keeps the All Networks sentinel for selected-token context', () => {
    expect(
      getSwapSelectedTokensColdStartContextNetworkId({
        accountNetworkId: 'onekeyall--0',
        fromTokenNetworkId: 'evm--1',
      }),
    ).toBe('onekeyall--0');
  });

  it('falls back to the account network when no from-token network exists', () => {
    expect(
      getSwapSelectedTokensColdStartContextNetworkId({
        accountNetworkId: 'btc--0',
      }),
    ).toBe('btc--0');
  });

  it('keeps account network sync valid when the same account switches networks after tokens are selected', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'evm--1',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });

    expect(
      isSwapSelectedTokensColdStartContextValidForAccountNetworkSync({
        activeAccount: buildActiveAccount({
          network: {
            id: 'sol--101',
          } as IAccountSelectorActiveAccountInfo['network'],
        }),
        fromToken: buildSwapToken('evm--1'),
        selectedTokensColdStartContext: cachedContext,
        toToken: buildSwapToken('evm--1'),
      }),
    ).toBe(true);
  });

  it('blocks account network sync when the selected token owner changes', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount(),
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });

    expect(
      isSwapSelectedTokensColdStartContextValidForAccountNetworkSync({
        activeAccount: buildActiveAccount({
          indexedAccount: {
            id: 'indexed-account-2',
          } as IAccountSelectorActiveAccountInfo['indexedAccount'],
          network: {
            id: 'sol--101',
          } as IAccountSelectorActiveAccountInfo['network'],
        }),
        fromToken: buildSwapToken('evm--1'),
        selectedTokensColdStartContext: cachedContext,
        toToken: buildSwapToken('evm--1'),
      }),
    ).toBe(false);
  });

  it('allows account network sync when selected tokens should be preserved across owner changes', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount(),
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });

    expect(
      isSwapSelectedTokensColdStartContextValidForAccountNetworkSync({
        activeAccount: buildActiveAccount({
          indexedAccount: {
            id: 'indexed-account-2',
          } as IAccountSelectorActiveAccountInfo['indexedAccount'],
          network: {
            id: 'sol--101',
          } as IAccountSelectorActiveAccountInfo['network'],
        }),
        fromToken: buildSwapToken('evm--1'),
        preserveSelectedTokens: true,
        selectedTokensColdStartContext: cachedContext,
        toToken: buildSwapToken('evm--1'),
      }),
    ).toBe(true);
  });

  it('clears cached selected tokens when home network changes', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'btc--0',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'btc--0',
      swapType: ESwapTabSwitchType.BRIDGE,
      now: 1,
    });

    expect(
      shouldClearSwapSelectedTokensOnHomeAccountUpdate({
        cachedContext,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            networkId: 'evm--1313161554',
          }),
        },
      }),
    ).toBe(true);
  });

  it('uses home network default tokens while the first swap token sync is pending', () => {
    const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({
        networkId: 'sol--101',
      }),
      now: 1,
    });

    expect(defaultTokens).toEqual({
      fromToken: expect.objectContaining({
        networkId: 'sol--101',
        symbol: 'SOL',
      }),
      toToken: expect.objectContaining({
        networkId: 'sol--101',
        symbol: 'USDC',
      }),
      context: expect.objectContaining({
        accountKey: 'wallet-1|indexed-account-1|default',
        networkId: 'sol--101',
        swapType: ESwapTabSwitchType.SWAP,
        updatedAt: 1,
      }),
      swapType: ESwapTabSwitchType.SWAP,
    });
  });

  it('keeps the all-networks context when preselecting default tokens before first sync', () => {
    const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({
        networkId: 'onekeyall--0',
      }),
      now: 1,
    });

    expect(defaultTokens).toEqual({
      fromToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'ETH',
      }),
      toToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
      }),
      context: expect.objectContaining({
        accountKey: 'wallet-1|indexed-account-1|default',
        networkId: 'onekeyall--0',
        swapType: ESwapTabSwitchType.SWAP,
        updatedAt: 1,
      }),
      swapType: ESwapTabSwitchType.SWAP,
    });
  });

  it('uses Swap ETH-USDC defaults for All Networks even when the previous tab was Bridge', () => {
    const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({
        networkId: 'onekeyall--0',
      }),
      swapType: ESwapTabSwitchType.BRIDGE,
      now: 1,
    });

    expect(defaultTokens).toEqual({
      fromToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'ETH',
      }),
      toToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
      }),
      context: expect.objectContaining({
        accountKey: 'wallet-1|indexed-account-1|default',
        networkId: 'onekeyall--0',
        swapType: ESwapTabSwitchType.SWAP,
        updatedAt: 1,
      }),
      swapType: ESwapTabSwitchType.SWAP,
    });
  });

  it('does not use the SUI same-network default to token when initializing Bridge', () => {
    const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({
        networkId: 'sui--mainnet',
      }),
      swapType: ESwapTabSwitchType.BRIDGE,
      now: 1,
    });

    expect(defaultTokens).toEqual({
      fromToken: expect.objectContaining({
        networkId: 'sui--mainnet',
        symbol: 'SUI',
      }),
      toToken: expect.objectContaining({
        networkId: expect.not.stringMatching(/^sui--mainnet$/),
      }),
      context: expect.objectContaining({
        accountKey: 'wallet-1|indexed-account-1|default',
        networkId: 'sui--mainnet',
        swapType: ESwapTabSwitchType.BRIDGE,
        updatedAt: 1,
      }),
      swapType: ESwapTabSwitchType.BRIDGE,
    });
  });

  it('preselects the BTC cold-start default pair on bridge', () => {
    const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({
        networkId: 'btc--0',
      }),
      now: 1,
    });

    expect(defaultTokens).toEqual({
      fromToken: expect.objectContaining({
        networkId: 'btc--0',
        symbol: 'BTC',
      }),
      toToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'ETH',
      }),
      context: expect.objectContaining({
        accountKey: 'wallet-1|indexed-account-1|default',
        networkId: 'btc--0',
        swapType: ESwapTabSwitchType.BRIDGE,
        updatedAt: 1,
      }),
      swapType: ESwapTabSwitchType.BRIDGE,
    });
  });

  it('preselects the Arc ERC-20 USDC to Arc EURC pair on swap', () => {
    const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({
        networkId: 'evm--5042',
      }),
      now: 1,
    });

    expect(defaultTokens).toEqual({
      fromToken: expect.objectContaining({
        contractAddress: '0x3600000000000000000000000000000000000000',
        decimals: 6,
        isNative: false,
        networkId: 'evm--5042',
        symbol: 'USDC',
      }),
      toToken: expect.objectContaining({
        contractAddress: '0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1',
        decimals: 6,
        isNative: false,
        networkId: 'evm--5042',
        symbol: 'EURC',
      }),
      context: expect.objectContaining({
        accountKey: 'wallet-1|indexed-account-1|default',
        networkId: 'evm--5042',
        swapType: ESwapTabSwitchType.SWAP,
        updatedAt: 1,
      }),
      swapType: ESwapTabSwitchType.SWAP,
    });
  });

  it('accepts a complete same-network backend default pair', () => {
    const fromToken: ISwapToken = {
      ...buildSwapToken('evm--1'),
      contractAddress: '0xfrom',
      symbol: 'FROM',
      decimals: 18,
    };
    const toToken: ISwapToken = {
      ...buildSwapToken('evm--1'),
      contractAddress: '0xto',
      symbol: 'TO',
      decimals: 6,
    };
    const network: ISwapNetwork = {
      networkId: 'evm--1',
      name: 'Ethereum',
      symbol: 'ETH',
      defaultSelectTokenDetail: { from: fromToken, to: toToken },
    };

    expect(getSwapNetworkDefaultTokenPair(network)).toEqual({
      fromToken,
      toToken,
    });
  });

  it.each([
    {
      name: 'distinct Solana addresses differing only by case',
      networkId: 'sol--101',
      fromAddress: SolanaUSDC,
      toAddress: SolanaUSDC.replace('P', 'p'),
      sameToken: false,
    },
    {
      name: 'identical Solana addresses',
      networkId: 'sol--101',
      fromAddress: SolanaUSDC,
      toAddress: SolanaUSDC,
      sameToken: true,
    },
    {
      name: 'one EVM address with different casing',
      networkId: 'evm--1',
      fromAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      toAddress: '0xA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48',
      sameToken: true,
    },
    {
      name: 'distinct EVM addresses',
      networkId: 'evm--1',
      fromAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      toAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      sameToken: false,
    },
  ])(
    'validates backend defaults using network-specific token address identity: $name',
    ({ networkId, fromAddress, toAddress, sameToken }) => {
      const fromToken: ISwapToken = {
        networkId,
        contractAddress: fromAddress,
        symbol: 'FROM',
        decimals: 6,
      };
      const toToken: ISwapToken = {
        ...fromToken,
        contractAddress: toAddress,
        symbol: 'TO',
      };
      const network: ISwapNetwork = {
        networkId,
        name: 'Test network',
        symbol: 'TEST',
        defaultSelectTokenDetail: { from: fromToken, to: toToken },
      };

      if (sameToken) {
        expect(getSwapNetworkDefaultTokenPair(network)).toBeUndefined();
      } else {
        expect(getSwapNetworkDefaultTokenPair(network)).toEqual({
          fromToken,
          toToken,
        });
        expect(
          buildSwapDefaultSelectedTokensForNetwork({
            networkId,
            swapType: ESwapTabSwitchType.SWAP,
            swapNetworks: [network],
          }),
        ).toEqual({ fromToken, toToken, swapType: ESwapTabSwitchType.SWAP });
      }
    },
  );

  it('ignores incomplete or cross-network backend default pairs', () => {
    const fromToken: ISwapToken = {
      ...buildSwapToken('evm--1'),
      contractAddress: '0xfrom',
      symbol: 'FROM',
      decimals: 18,
    };
    expect(
      getSwapNetworkDefaultTokenPair({
        networkId: 'evm--1',
        name: 'Ethereum',
        symbol: 'ETH',
        defaultSelectTokenDetail: { from: fromToken },
      }),
    ).toBeUndefined();
    expect(
      getSwapNetworkDefaultTokenPair({
        networkId: 'evm--1',
        name: 'Ethereum',
        symbol: 'ETH',
        defaultSelectTokenDetail: {
          from: fromToken,
          to: { ...fromToken, networkId: 'evm--56' },
        },
      }),
    ).toBeUndefined();
  });

  it('does not preselect Tron tokens when initializing Limit', () => {
    expect(
      buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: buildSelectedAccount({
          networkId: 'tron--0x2b6653dc',
        }),
        swapType: ESwapTabSwitchType.LIMIT,
        now: 1,
      }),
    ).toBeUndefined();
  });

  it('uses limit defaults when initializing a supported Limit network', () => {
    const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: buildSelectedAccount({
        networkId: 'evm--1',
      }),
      swapType: ESwapTabSwitchType.LIMIT,
      now: 1,
    });

    expect(defaultTokens).toEqual({
      fromToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'WETH',
      }),
      toToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
      }),
      context: expect.objectContaining({
        accountKey: 'wallet-1|indexed-account-1|default',
        networkId: 'evm--1',
        swapType: ESwapTabSwitchType.LIMIT,
        updatedAt: 1,
      }),
      swapType: ESwapTabSwitchType.LIMIT,
    });
  });

  it('does not build ordinary default tokens when initializing Stock', () => {
    expect(
      buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: buildSelectedAccount({
          networkId: 'evm--56',
        }),
        swapType: ESwapTabSwitchType.STOCK,
        now: 1,
      }),
    ).toBeUndefined();
  });

  it('waits for runtime networks before completing a Limit cold-start token sync', () => {
    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.LIMIT,
        fromToken: buildSwapToken('evm--1'),
        swapNetworks: [],
      }),
    ).toBeUndefined();
  });

  it('clears prefilled Limit defaults when runtime support is disabled', () => {
    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.LIMIT,
        fromToken: buildSwapToken('evm--1'),
        swapNetworks: [
          buildSwapNetwork({
            networkId: 'evm--1',
            supportLimit: false,
          }),
        ],
      }),
    ).toBe(false);
  });

  it('checks Stock runtime support from supportStock', () => {
    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.STOCK,
        fromToken: buildSwapToken('evm--1'),
        swapNetworks: [
          buildSwapNetwork({
            networkId: 'evm--1',
            supportLimit: true,
            supportStock: false,
          }),
        ],
      }),
    ).toBe(false);

    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.STOCK,
        fromToken: buildSwapToken('evm--56'),
        swapNetworks: [
          buildSwapNetwork({
            networkId: 'evm--56',
            supportStock: true,
          }),
        ],
      }),
    ).toBe(true);
  });

  it('keeps synced Limit tokens when the current runtime list omits their network', () => {
    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.LIMIT,
        fromToken: buildSwapToken('evm--1'),
        swapNetworks: [
          buildSwapNetwork({
            networkId: 'tron--0x2b6653dc',
            supportLimit: false,
          }),
        ],
      }),
    ).toBe(true);
  });

  it('does not apply channel runtime support checks outside Limit and Stock tabs', () => {
    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.SWAP,
        fromToken: buildSwapToken('evm--1'),
        swapNetworks: [
          buildSwapNetwork({
            networkId: 'evm--1',
            supportLimit: false,
          }),
        ],
      }),
    ).toBe(true);
  });

  it('detects token support from its swap network capabilities', () => {
    const swapNetworks = [
      buildSwapNetwork({
        networkId: 'btc--0',
        supportCrossChainSwap: true,
        supportSingleSwap: false,
      }),
      buildSwapNetwork({
        networkId: 'evm--1',
        supportLimit: true,
        supportTwap: true,
        supportSingleSwap: true,
      }),
      buildSwapNetwork({
        networkId: 'evm--56',
        supportStock: true,
      }),
    ];

    expect(
      getSwapTokenSupportTypes({
        token: buildSwapToken('btc--0'),
        swapNetworks,
      }),
    ).toEqual([ESwapTabSwitchType.BRIDGE]);
    expect(
      isSwapTokenSupportedBySwapType({
        token: buildSwapToken('btc--0'),
        swapNetworks,
        swapType: ESwapTabSwitchType.SWAP,
      }),
    ).toBe(false);
    expect(
      isSwapTokenSupportedBySwapType({
        token: buildSwapToken('btc--0'),
        swapNetworks,
        swapType: ESwapTabSwitchType.BRIDGE,
      }),
    ).toBe(true);
    expect(
      getSwapTokenSupportTypes({
        token: buildSwapToken('evm--1'),
        swapNetworks,
      }),
    ).toEqual([
      ESwapTabSwitchType.SWAP,
      ESwapTabSwitchType.LIMIT,
      ESwapTabSwitchType.TWAP,
    ]);
    expect(
      getSwapTokenSupportTypes({
        token: buildSwapToken('evm--56'),
        swapNetworks,
      }),
    ).toEqual([ESwapTabSwitchType.STOCK]);
  });

  it('handles home network changes only before the first swap token sync completes', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'btc--0',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'btc--0',
      swapType: ESwapTabSwitchType.BRIDGE,
      now: 1,
    });
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        networkId: 'evm--1',
      }),
    };

    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext,
        eventPayload,
        initialSelectedTokensSynced: false,
      }),
    ).toBe(true);
    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext,
        eventPayload,
        initialSelectedTokensSynced: true,
      }),
    ).toBe(false);
  });

  it('clears cached selected tokens when home account is disconnected or reset', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount(),
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });

    expect(
      shouldClearSwapSelectedTokensOnHomeAccountUpdate({
        cachedContext,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            walletId: '',
            indexedAccountId: undefined,
            othersWalletAccountId: undefined,
            networkId: '',
          }),
        },
      }),
    ).toBe(true);
  });

  it('does not clear when there is no cached cold-start context', () => {
    expect(
      shouldClearSwapSelectedTokensOnHomeAccountUpdate({
        cachedContext: undefined,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            walletId: '',
            indexedAccountId: undefined,
            othersWalletAccountId: undefined,
            networkId: '',
          }),
        },
      }),
    ).toBe(false);
  });

  describe('a pair without an owner while Home shows All Networks', () => {
    const noAccount = {
      walletId: undefined,
      indexedAccountId: undefined,
      othersWalletAccountId: undefined,
      focusedWallet: undefined,
    };
    const shouldReplacePair = ({
      account = {},
      ...params
    }: Partial<
      Parameters<typeof shouldHandleSwapColdStartHomeAccountUpdate>[0]
    > & {
      account?: Partial<IAccountSelectorSelectedAccount>;
    }) =>
      shouldHandleSwapColdStartHomeAccountUpdate({
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            networkId: 'onekeyall--0',
            ...account,
          }),
        },
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
        ...params,
      });

    it.each([
      ESwapTabSwitchType.SWAP,
      ESwapTabSwitchType.LIMIT,
      ESwapTabSwitchType.TWAP,
    ])('stays on %s while there is no account', (swapType) => {
      expect(shouldReplacePair({ account: noAccount, swapType })).toBe(false);
    });

    it('gives way to the default pair of an account', () => {
      expect(shouldReplacePair({ swapType: ESwapTabSwitchType.SWAP })).toBe(
        true,
      );
    });

    it.each(['evm--1', 'onekeyall--0'])(
      'does not cover a pair whose account is gone (%s)',
      (networkId) => {
        expect(
          shouldReplacePair({
            account: noAccount,
            cachedContext: buildSwapSelectedTokensColdStartContext({
              activeAccount: buildActiveAccount(),
              networkId,
              swapType: ESwapTabSwitchType.SWAP,
              now: 1,
            }),
            swapType: ESwapTabSwitchType.SWAP,
          }),
        ).toBe(true);
      },
    );
  });

  it('keeps cached selected tokens when home account context is unchanged', () => {
    const activeAccount = buildActiveAccount();
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount,
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });

    expect(
      shouldClearSwapSelectedTokensOnHomeAccountUpdate({
        cachedContext,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount(),
        },
      }),
    ).toBe(false);
  });

  it('ignores non-home account selector updates', () => {
    const activeAccount = buildActiveAccount();
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount,
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });

    expect(
      shouldClearSwapSelectedTokensOnHomeAccountUpdate({
        cachedContext,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.swap,
          num: 0,
          selectedAccount: buildSelectedAccount({ networkId: 'btc--0' }),
        },
      }),
    ).toBe(false);
  });

  it('aligns a stale Swap account with the Home network that owns an automatic seed', () => {
    const homeAccount = buildSelectedAccount({ networkId: 'evm--42161' });
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: homeAccount,
      swapType: ESwapTabSwitchType.SWAP,
    });
    expect(defaults?.context.defaultTokenSeed).toBeDefined();
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: defaults?.context,
        hasSelectedTokens: true,
        swapSelectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: homeAccount,
        },
      }),
    ).toBe(true);
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: defaults
          ? { ...defaults.context, defaultTokenSeed: undefined }
          : undefined,
        hasSelectedTokens: true,
        swapSelectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: homeAccount,
        },
      }),
    ).toBe(false);
  });

  it('syncs swap account when home network changes and swap has no selected tokens', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: false,
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'evm--1313161554',
          deriveType: 'default',
        }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            networkId: 'btc--0',
            deriveType: 'BIP44',
          }),
        },
      }),
    ).toBe(true);
  });

  it.each([false, true])(
    'preserves an explicit member-network entry for the same All Networks owner (tokens=%s)',
    (hasSelectedTokens) => {
      expect(
        shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
          hasSelectedTokens,
          initialSelectedTokensSynced: false,
          importNetworkId: 'evm--1',
          swapActiveNetworkId: 'evm--1',
          swapSelectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
          eventPayload: {
            sceneName: EAccountSelectorSceneName.home,
            num: 0,
            selectedAccount: buildSelectedAccount({
              networkId: 'onekeyall--0',
            }),
          },
        }),
      ).toBe(false);
    },
  );

  it.each([
    { walletId: 'other-wallet', indexedAccountId: 'indexed-account-1' },
    { walletId: 'wallet-1', indexedAccountId: 'other-indexed-account' },
  ])('still synchronizes a different entry owner (%j)', (owner) => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        hasSelectedTokens: false,
        importNetworkId: 'evm--1',
        swapActiveNetworkId: 'evm--1',
        swapSelectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            ...owner,
            networkId: 'onekeyall--0',
          }),
        },
      }),
    ).toBe(true);
  });

  it('does not preserve a member network that differs from the imported network', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        hasSelectedTokens: false,
        importNetworkId: 'evm--42161',
        swapActiveNetworkId: 'evm--1',
        swapSelectedAccount: buildSelectedAccount({ networkId: 'evm--1' }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({ networkId: 'onekeyall--0' }),
        },
      }),
    ).toBe(true);
  });

  it('still synchronizes a different watch-only account for an explicit entry', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        hasSelectedTokens: false,
        importNetworkId: 'evm--1',
        swapActiveNetworkId: 'evm--1',
        swapSelectedAccount: buildSelectedAccount({
          walletId: 'watching',
          indexedAccountId: undefined,
          othersWalletAccountId: 'watch-1',
          networkId: 'evm--1',
        }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            walletId: 'watching',
            indexedAccountId: undefined,
            othersWalletAccountId: 'watch-2',
            networkId: 'onekeyall--0',
          }),
        },
      }),
    ).toBe(true);
  });

  it('still synchronizes single-network address types for an explicit entry', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        hasSelectedTokens: false,
        importNetworkId: 'btc--0',
        swapActiveNetworkId: 'btc--0',
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          deriveType: 'BIP44',
        }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            networkId: 'btc--0',
            deriveType: 'BIP86',
          }),
        },
      }),
    ).toBe(true);
  });

  it('does not sync swap account when home and swap selected account are unchanged', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: false,
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          deriveType: 'BIP44',
        }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            networkId: 'btc--0',
            deriveType: 'BIP44',
          }),
        },
      }),
    ).toBe(false);
  });

  it('waits for swap active network to catch up before default token sync', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: false,
        swapActiveNetworkId: 'btc--0',
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'evm--1313161554',
          deriveType: 'default',
        }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            networkId: 'evm--1313161554',
            deriveType: 'default',
          }),
        },
      }),
    ).toBe(true);
  });

  it('does not sync swap account from non-home account selector updates', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: false,
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          deriveType: 'BIP44',
        }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.swap,
          num: 1,
          selectedAccount: buildSelectedAccount({
            networkId: 'evm--1',
            deriveType: 'default',
          }),
        },
      }),
    ).toBe(false);
  });

  it('syncs swap account when selected token context is missing', () => {
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: true,
        swapSelectedAccount: buildSelectedAccount(),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount(),
        },
      }),
    ).toBe(true);
  });

  it('clears restored tokens when syncing the same account into All Networks without token context', () => {
    const homeSelectedAccount = buildSelectedAccount({
      networkId: 'onekeyall--0',
    });
    const swapSelectedAccount = buildSelectedAccount({
      networkId: 'evm--1',
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: true,
        swapSelectedAccount,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: homeSelectedAccount,
        },
      }),
    ).toBe(true);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    ).toBe(true);
  });

  it('preserves a concrete pair when the same account is on All Networks', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'evm--1',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    const homeSelectedAccount = buildSelectedAccount({
      networkId: 'onekeyall--0',
    });
    const swapSelectedAccount = buildSelectedAccount({
      networkId: 'evm--1',
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        hasSelectedTokens: true,
        swapSelectedAccount,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: homeSelectedAccount,
        },
      }),
    ).toBe(false);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext,
        hasSelectedTokens: true,
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('preserves restored tokens when syncing the same account into All Networks with all-network context', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'onekeyall--0',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'onekeyall--0',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    const homeSelectedAccount = buildSelectedAccount({
      networkId: 'onekeyall--0',
    });
    const swapSelectedAccount = buildSelectedAccount({
      networkId: 'onekeyall--0',
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        hasSelectedTokens: true,
        swapSelectedAccount,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: homeSelectedAccount,
        },
      }),
    ).toBe(false);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext,
        hasSelectedTokens: true,
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('preserves a BTC Bridge pair for the same account on All Networks', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'btc--0',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'btc--0',
      swapType: ESwapTabSwitchType.BRIDGE,
      now: 1,
    });
    const homeSelectedAccount = buildSelectedAccount({
      networkId: 'onekeyall--0',
    });
    const swapSelectedAccount = buildSelectedAccount({
      deriveType: 'BIP44',
      networkId: 'btc--0',
    });
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: homeSelectedAccount,
    };

    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
      }),
    ).toBe(false);

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
      }),
    ).toBe(false);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext,
        hasSelectedTokens: true,
        homeSelectedAccount,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
      }),
    ).toBe(false);

    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: true,
      }),
    ).toBe(false);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext,
        hasSelectedTokens: true,
        homeSelectedAccount,
        initialSelectedTokensSynced: true,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('clears restored tokens when syncing a single-network account without token context', () => {
    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
        }),
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'evm--1',
        }),
      }),
    ).toBe(true);
  });

  it('preserves selected tokens after initial sync when the same account switches networks', () => {
    const syncParams = {
      cachedContext: undefined,
      hasSelectedTokens: true,
      initialSelectedTokensSynced: true,
      swapSelectedAccount: buildSelectedAccount({
        networkId: 'evm--1',
      }),
      eventPayload: {
        sceneName: EAccountSelectorSceneName.home,
        num: 0,
        selectedAccount: buildSelectedAccount({
          deriveType: 'BIP44',
          networkId: 'btc--0',
        }),
      },
    };

    expect(shouldSyncSwapSelectedAccountOnHomeAccountUpdate(syncParams)).toBe(
      false,
    );

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount: buildSelectedAccount({
          deriveType: 'BIP44',
          networkId: 'btc--0',
        }),
        initialSelectedTokensSynced: true,
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'evm--1',
        }),
      }),
    ).toBe(false);
  });

  it('keeps the root listener from rewriting selected tokens on same-account network changes before the initial synced flag is committed', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'sol--101',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'sol--101',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        deriveType: 'BIP44',
        networkId: 'btc--0',
      }),
    };
    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
      }),
    ).toBe(false);

    const swapSelectedAccount = buildSelectedAccount({
      networkId: 'sol--101',
    });
    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
      }),
    ).toBe(false);
    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext,
        hasSelectedTokens: true,
        homeSelectedAccount: eventPayload.selectedAccount,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('keeps a chosen pair when the account owner changes before the initial synced flag is committed', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'sol--101',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'sol--101',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        indexedAccountId: 'indexed-account-2',
        networkId: 'evm--1',
      }),
    };
    const swapSelectedAccount = buildSelectedAccount({
      networkId: 'sol--101',
    });

    // The root listener leaves the pair alone; the account still follows Home.
    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
      }),
    ).toBe(false);

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
      }),
    ).toBe(true);
  });

  describe('another Home account', () => {
    const anotherAccount = { indexedAccountId: 'indexed-account-2' };
    const anotherWallet = {
      focusedWallet: 'wallet-2',
      indexedAccountId: 'indexed-account-2',
      walletId: 'wallet-2',
    };
    const chosenContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount(),
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    if (!chosenContext) {
      throw new OneKeyLocalError('Chosen pair context fixture unavailable');
    }
    const automaticContext = {
      ...chosenContext,
      defaultTokenSeed: buildSwapDefaultTokenSeed({
        fromToken: buildSwapToken('evm--1'),
        toToken: buildSwapToken('evm--1'),
      }),
    };
    const swapSelectedAccount = buildSelectedAccount();

    it.each([
      { label: 'account, same network', home: anotherAccount },
      { label: 'wallet, same network', home: anotherWallet },
      {
        label: 'account, another network',
        home: { ...anotherAccount, networkId: 'sol--101' },
      },
      {
        label: 'account, All Networks',
        home: { ...anotherAccount, networkId: 'onekeyall--0' },
      },
    ])('keeps the pair the user chose ($label)', ({ home }) => {
      const homeSelectedAccount = buildSelectedAccount(home);
      const params = {
        cachedContext: chosenContext,
        hasSelectedTokens: true,
        homeSelectedAccount,
        swapSelectedAccount,
        swapType: ESwapTabSwitchType.SWAP,
      };
      expect(
        shouldClearSwapSelectedTokensBeforeHomeAccountSync({
          ...params,
          initialSelectedTokensSynced: true,
        }),
      ).toBe(false);
      expect(shouldClearSwapSelectedTokensBeforeHomeAccountSync(params)).toBe(
        false,
      );
      expect(
        getSwapSelectedTokensHomeAccountSyncAction({
          ...params,
          initialSelectedTokensSynced: true,
        }),
      ).toEqual({ type: 'preserve' });
      // The Swap account itself still follows Home.
      expect(
        shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
          cachedContext: chosenContext,
          hasSelectedTokens: true,
          initialSelectedTokensSynced: true,
          swapSelectedAccount,
          eventPayload: {
            sceneName: EAccountSelectorSceneName.home,
            num: 0,
            selectedAccount: homeSelectedAccount,
          },
        }),
      ).toBe(true);
    });

    it.each([anotherAccount, anotherWallet])(
      'keeps an automatic default pair on the same network: %o',
      (home) => {
        const homeSelectedAccount = buildSelectedAccount(home);
        expect(
          getSwapSelectedTokensHomeAccountSyncAction({
            cachedContext: automaticContext,
            hasSelectedTokens: true,
            homeSelectedAccount,
            initialSelectedTokensSynced: true,
            swapSelectedAccount,
            swapType: ESwapTabSwitchType.SWAP,
          }),
        ).toEqual({ type: 'preserve' });
        expect(
          shouldHandleSwapColdStartHomeAccountUpdate({
            cachedContext: automaticContext,
            eventPayload: {
              sceneName: EAccountSelectorSceneName.home,
              num: 0,
              selectedAccount: homeSelectedAccount,
            },
            hasSelectedTokens: true,
            initialSelectedTokensSynced: false,
            swapType: ESwapTabSwitchType.SWAP,
          }),
        ).toBe(false);
      },
    );

    it('moves an automatic default pair to the new account network', () => {
      const homeSelectedAccount = buildSelectedAccount({
        ...anotherAccount,
        networkId: 'sol--101',
      });
      expect(
        getSwapSelectedTokensHomeAccountSyncAction({
          cachedContext: automaticContext,
          hasSelectedTokens: true,
          homeSelectedAccount,
          initialSelectedTokensSynced: true,
          swapSelectedAccount,
          swapType: ESwapTabSwitchType.SWAP,
          now: 1,
        }),
      ).toEqual({
        type: 'replace-with-defaults',
        defaultTokens: buildSwapDefaultSelectedTokensFromHomeAccount({
          homeSelectedAccount,
          now: 1,
        }),
      });
      expect(
        shouldHandleSwapColdStartHomeAccountUpdate({
          cachedContext: automaticContext,
          eventPayload: {
            sceneName: EAccountSelectorSceneName.home,
            num: 0,
            selectedAccount: homeSelectedAccount,
          },
          hasSelectedTokens: true,
          initialSelectedTokensSynced: false,
          swapType: ESwapTabSwitchType.SWAP,
        }),
      ).toBe(true);
    });

    it('drops the pair when Home has no account left', () => {
      expect(
        shouldHandleSwapColdStartHomeAccountUpdate({
          cachedContext: chosenContext,
          eventPayload: {
            sceneName: EAccountSelectorSceneName.home,
            num: 0,
            selectedAccount: undefined,
          },
          hasSelectedTokens: true,
          initialSelectedTokensSynced: false,
        }),
      ).toBe(true);
    });

    it('hands the kept pair to the new account and keeps the rest of its context', () => {
      const homeSelectedAccount = buildSelectedAccount(anotherAccount);
      expect(
        getSwapSelectedTokensContextForAnotherHomeOwner({
          cachedContext: automaticContext,
          selectedAccount: homeSelectedAccount,
        }),
      ).toEqual({
        ...automaticContext,
        accountKey:
          buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
            homeSelectedAccount,
          ),
      });
      // Its own account, a derive type change and an unknown owner are not
      // another account.
      [
        { cachedContext: chosenContext, selectedAccount: swapSelectedAccount },
        {
          cachedContext: chosenContext,
          selectedAccount: buildSelectedAccount({ deriveType: 'BIP44' }),
        },
        { cachedContext: undefined, selectedAccount: homeSelectedAccount },
        { cachedContext: chosenContext, selectedAccount: undefined },
      ].forEach((params) => {
        expect(
          getSwapSelectedTokensContextForAnotherHomeOwner(params),
        ).toBeUndefined();
      });
    });
  });

  it('keeps the root listener from rewriting selected tokens when preserving user-entered amount', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'sol--101',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'sol--101',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        indexedAccountId: 'indexed-account-2',
        networkId: 'evm--1',
      }),
    };

    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
        preserveSelectedTokens: true,
      }),
    ).toBe(false);
  });

  it('keeps the root listener from rewriting default tokens when amount exists before selected token refs are ready', () => {
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        indexedAccountId: 'indexed-account-2',
        networkId: 'sol--101',
      }),
    };

    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext: undefined,
        eventPayload,
        hasSelectedTokens: false,
        initialSelectedTokensSynced: false,
        preserveSelectedTokens:
          shouldPreserveSwapUserInputAmountOnAccountSwitch({
            fromTokenAmount: { value: '1.23', isInput: true },
          }),
      }),
    ).toBe(false);
  });

  it('preserves user-entered selected tokens before the initial synced flag is committed', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'sol--101',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'sol--101',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        indexedAccountId: 'indexed-account-2',
        networkId: 'evm--1',
      }),
    };
    const swapSelectedAccount = buildSelectedAccount({
      networkId: 'sol--101',
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        eventPayload,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
      }),
    ).toBe(true);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext,
        hasSelectedTokens: true,
        homeSelectedAccount: eventPayload.selectedAccount,
        initialSelectedTokensSynced: false,
        preserveSelectedTokens: true,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('clears selected tokens after initial sync when the home account owner changes without user input preservation', () => {
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        indexedAccountId: 'indexed-account-2',
        networkId: 'sol--101',
      }),
    };
    const swapSelectedAccount = buildSelectedAccount({
      indexedAccountId: 'indexed-account-1',
      networkId: 'evm--1',
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: true,
        eventPayload,
        initialSelectedTokensSynced: true,
        swapSelectedAccount,
      }),
    ).toBe(true);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount: eventPayload.selectedAccount,
        initialSelectedTokensSynced: true,
        swapSelectedAccount,
      }),
    ).toBe(true);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount: eventPayload.selectedAccount,
        initialSelectedTokensSynced: true,
        preserveSelectedTokens: true,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('clears selected tokens after initial sync when the home wallet changes without user input preservation', () => {
    const eventPayload = {
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
      selectedAccount: buildSelectedAccount({
        focusedWallet: 'wallet-2',
        indexedAccountId: 'indexed-account-2',
        networkId: 'sol--101',
        walletId: 'wallet-2',
      }),
    };
    const swapSelectedAccount = buildSelectedAccount({
      focusedWallet: 'wallet-1',
      indexedAccountId: 'indexed-account-1',
      networkId: 'evm--1',
      walletId: 'wallet-1',
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext: undefined,
        hasSelectedTokens: true,
        eventPayload,
        initialSelectedTokensSynced: true,
        swapSelectedAccount,
      }),
    ).toBe(true);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount: eventPayload.selectedAccount,
        initialSelectedTokensSynced: true,
        swapSelectedAccount,
      }),
    ).toBe(true);

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount: eventPayload.selectedAccount,
        initialSelectedTokensSynced: true,
        preserveSelectedTokens: true,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('continues default token sync after initial sync when selected tokens are empty', () => {
    expect(
      shouldSkipSwapDefaultSelectedTokenSync({
        hasImportParams: false,
        hasSelectedTokens: false,
        initialSelectedTokensSynced: true,
      }),
    ).toBe(false);

    expect(
      shouldSkipSwapDefaultSelectedTokenSync({
        hasImportParams: false,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: true,
      }),
    ).toBe(true);

    expect(
      shouldSkipSwapDefaultSelectedTokenSync({
        hasImportParams: true,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: true,
      }),
    ).toBe(false);
  });

  it('defers shared Swap token sync while Native Pro owns the token UI', () => {
    swapProFeatureConfig.enabled = true;
    try {
      expect(
        shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
          isNative: true,
          swapType: ESwapTabSwitchType.LIMIT,
        }),
      ).toBe(true);

      expect(
        shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
          isNative: false,
          swapType: ESwapTabSwitchType.LIMIT,
        }),
      ).toBe(false);

      expect(
        shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
          isNative: true,
          swapType: ESwapTabSwitchType.SWAP,
        }),
      ).toBe(false);
    } finally {
      swapProFeatureConfig.enabled = false;
    }
  });

  it('changes the owner dependency only when Native Pro returns to Swap', () => {
    swapProFeatureConfig.enabled = true;
    try {
      expect(
        [ESwapTabSwitchType.LIMIT, ESwapTabSwitchType.SWAP].map((swapType) =>
          shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
            isNative: true,
            swapType,
          }),
        ),
      ).toEqual([true, false]);

      expect(
        [ESwapTabSwitchType.LIMIT, ESwapTabSwitchType.SWAP].map((swapType) =>
          shouldDeferSwapDefaultSelectedTokenSyncForNativePro({
            isNative: false,
            swapType,
          }),
        ),
      ).toEqual([false, false]);
    } finally {
      swapProFeatureConfig.enabled = false;
    }
  });

  it('preserves parked Swap tokens while Native Pro owns token state', () => {
    const homeSelectedAccount = buildSelectedAccount({
      indexedAccountId: 'indexed-account-2',
      networkId: 'sol--101',
    });
    const swapSelectedAccount = buildSelectedAccount({
      indexedAccountId: 'indexed-account-1',
      networkId: 'evm--1',
    });

    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount,
        initialSelectedTokensSynced: true,
        swapSelectedAccount,
      }),
    ).toBe(true);

    expect(
      getSwapSelectedTokensHomeAccountSyncAction({
        cachedContext: undefined,
        deferSelectedTokenSync: true,
        hasSelectedTokens: true,
        homeSelectedAccount,
        initialSelectedTokensSynced: true,
        swapSelectedAccount,
        swapType: ESwapTabSwitchType.LIMIT,
      }),
    ).toEqual({ type: 'preserve' });
  });

  it('distinguishes Market intent when the same directed pair has a different current token', () => {
    const pair = {
      importFromToken: buildSwapToken('evm--1'),
      importToToken: buildSwapToken('btc--0'),
    };
    expect(
      buildSwapInitParamsConsumptionKey({
        ...pair,
        marketSwapDirection: 'from',
      }),
    ).not.toBe(
      buildSwapInitParamsConsumptionKey({ ...pair, marketSwapDirection: 'to' }),
    );
  });

  it('builds one-shot consumption keys only for swap init handoff params', () => {
    expect(buildSwapInitParamsConsumptionKey()).toBeUndefined();
    expect(
      buildSwapInitParamsConsumptionKey({
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
      }),
    ).toBeUndefined();

    const solUsdc = {
      ...buildSwapToken('sol--101'),
      contractAddress: 'usdc',
      symbol: 'USDC',
    };
    const sameSolUsdc = {
      ...buildSwapToken('sol--101'),
      contractAddress: 'usdc',
      symbol: 'USDC',
    };
    const bnbAapl = {
      ...buildSwapToken('evm--56'),
      contractAddress: 'aaplon',
      symbol: 'AAPLon',
    };
    const solUsdcKey = buildSwapInitParamsConsumptionKey({
      fromAmount: '1',
      importFromToken: solUsdc,
      importNetworkId: 'sol--101',
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
    });

    expect(solUsdcKey).toBe(
      buildSwapInitParamsConsumptionKey({
        fromAmount: '1',
        importFromToken: sameSolUsdc,
        importNetworkId: 'sol--101',
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
      }),
    );
    expect(solUsdcKey).not.toBe(
      buildSwapInitParamsConsumptionKey({
        fromAmount: '1',
        importFromToken: bnbAapl,
        importNetworkId: 'evm--56',
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
      }),
    );
    expect(solUsdcKey).not.toBe(
      buildSwapInitParamsConsumptionKey({
        fromAmount: '2',
        importFromToken: solUsdc,
        importNetworkId: 'sol--101',
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
      }),
    );
  });

  it('does not mark restored tokens as initially synced before latest Home storage is checked', () => {
    expect(
      shouldMarkSwapInitialSelectedTokensSynced({
        hasSelectedTokens: true,
        hasSyncedSwapSelectedAccountFromHomeStorage: false,
        selectedTokensColdStartContextValid: true,
      }),
    ).toBe(false);

    expect(
      shouldMarkSwapInitialSelectedTokensSynced({
        hasSelectedTokens: true,
        hasSyncedSwapSelectedAccountFromHomeStorage: true,
        selectedTokensColdStartContextValid: true,
      }),
    ).toBe(true);
  });

  it('clears restored tokens when syncing All Networks for another account without token context', () => {
    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext: undefined,
        hasSelectedTokens: true,
        homeSelectedAccount: buildSelectedAccount({
          indexedAccountId: 'indexed-account-2',
          networkId: 'onekeyall--0',
        }),
        swapSelectedAccount: buildSelectedAccount({
          indexedAccountId: 'indexed-account-1',
          networkId: 'evm--1',
        }),
      }),
    ).toBe(true);
  });

  it('keeps selected tokens when Swap mounts on another Home network for the same account', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'btc--0',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'btc--0',
      swapType: ESwapTabSwitchType.BRIDGE,
      now: 1,
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        hasSelectedTokens: true,
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          deriveType: 'BIP44',
        }),
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: buildSelectedAccount({
            networkId: 'evm--1313161554',
            deriveType: 'default',
          }),
        },
      }),
    ).toBe(false);
  });

  it('keeps Tron tokens when iOS cold-starts on Bitcoin Home for the same account', () => {
    const cachedContext = buildSwapSelectedTokensColdStartContext({
      activeAccount: buildActiveAccount({
        network: {
          id: 'tron--0x2b6653dc',
        } as IAccountSelectorActiveAccountInfo['network'],
      }),
      networkId: 'tron--0x2b6653dc',
      swapType: ESwapTabSwitchType.SWAP,
      now: 1,
    });
    const homeSelectedAccount = buildSelectedAccount({
      networkId: 'btc--0',
      deriveType: 'BIP44',
    });
    const swapSelectedAccount = buildSelectedAccount({
      networkId: 'tron--0x2b6653dc',
      deriveType: 'default',
    });

    expect(
      shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
        cachedContext,
        hasSelectedTokens: true,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
        eventPayload: {
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
          selectedAccount: homeSelectedAccount,
        },
      }),
    ).toBe(false);
    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        cachedContext,
        hasSelectedTokens: true,
        homeSelectedAccount,
        initialSelectedTokensSynced: false,
        swapSelectedAccount,
      }),
    ).toBe(false);
  });

  it('syncs swap account to home network and derive type', () => {
    expect(
      buildSwapSelectedAccountSyncedFromHome({
        homeSelectedAccount: buildSelectedAccount({
          networkId: 'btc--0',
          deriveType: 'BIP44',
          focusedWallet: 'wallet-1',
        }),
        swapSelectedAccount: buildSelectedAccount({
          networkId: 'evm--1313161554',
          deriveType: 'default',
        }),
      }),
    ).toEqual(
      buildSelectedAccount({
        networkId: 'btc--0',
        deriveType: 'BIP44',
        focusedWallet: 'wallet-1',
      }),
    );
  });
});

describe('automatic empty default ownership', () => {
  const home: IAccountSelectorSelectedAccount = {
    walletId: 'wallet-empty',
    indexedAccountId: 'account-empty',
    deriveType: 'default',
    networkId: 'evm--no-local-default',
    othersWalletAccountId: undefined,
    focusedWallet: 'wallet-empty',
  };
  const context = buildSwapAutomaticDefaultTokenContext({
    homeSelectedAccount: home,
    swapType: ESwapTabSwitchType.SWAP,
    now: 1,
  });
  const options = {
    cachedContext: context,
    hasSelectedTokens: false,
    initialSelectedTokensSynced: true,
    swapSelectedAccount: home,
    swapType: ESwapTabSwitchType.SWAP,
    defaultConfigStatus: 'success' as const,
  };

  it('keeps the same Home empty after late recovery and does not take ownership of an explicit empty pair', () => {
    expect(context?.defaultTokenSeed).toEqual({});
    expect(
      getSwapSelectedTokensHomeAccountSyncAction({
        ...options,
        homeSelectedAccount: home,
      }).type,
    ).toBe('preserve');
    expect(
      getSwapSelectedTokensHomeAccountSyncAction({
        ...options,
        cachedContext: context
          ? { ...context, defaultTokenSeed: undefined }
          : undefined,
        homeSelectedAccount: { ...home, networkId: 'evm--42161' },
      }).type,
    ).toBe('preserve');
  });

  it.each([
    { networkId: 'evm--42161' },
    { indexedAccountId: 'another-account' },
  ])('allows a real new Home intent after an empty result: %j', (change) => {
    expect(
      shouldClearSwapSelectedTokensBeforeHomeAccountSync({
        ...options,
        homeSelectedAccount: { ...home, ...change },
      }),
    ).toBe(true);
    expect(
      shouldHandleSwapColdStartHomeAccountUpdate({
        cachedContext: context,
        hasSelectedTokens: false,
        initialSelectedTokensSynced: true,
        swapType: ESwapTabSwitchType.SWAP,
        eventPayload: {
          selectedAccount: { ...home, ...change },
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
        },
      }),
    ).toBe(true);
  });

  it('does not create an automatic empty owner without an account', () => {
    expect(
      buildSwapAutomaticDefaultTokenContext({
        homeSelectedAccount: { networkId: home.networkId },
        swapType: ESwapTabSwitchType.SWAP,
      }),
    ).toBeUndefined();
  });

  it('clears the automatic empty owner when Home is disconnected', () => {
    expect(
      getSwapSelectedTokensHomeAccountSyncAction({
        ...options,
        homeSelectedAccount: undefined,
      }).type,
    ).toBe('clear');
  });
});

describe('prepareSwapSelectedAccountSyncedFromHome', () => {
  it('returns the merged candidate without the pair-fix RPC for non-others wallets', async () => {
    const fixOthersWalletAccountNetworkPair = jest.fn(async () => {
      throw new OneKeyLocalError('should not call fix RPC');
    });
    const homeSelectedAccount = buildSelectedAccount({
      walletId: 'hd-1',
      networkId: 'btc--0',
      deriveType: 'BIP44',
      // A contrived leftover others-account id isolates the wallet-type gate:
      // every other early-exit field is present.
      othersWalletAccountId: 'stale-others-account-1',
    });
    const swapSelectedAccount = buildSelectedAccount({ networkId: 'evm--1' });

    await expect(
      prepareSwapSelectedAccountSyncedFromHome({
        fixOthersWalletAccountNetworkPair,
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    ).resolves.toEqual(
      buildSwapSelectedAccountSyncedFromHome({
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    );
    expect(fixOthersWalletAccountNetworkPair).not.toHaveBeenCalled();
  });

  it('runs the pair fix on a complete others-wallet candidate and adopts its result', async () => {
    const homeSelectedAccount = buildSelectedAccount({
      walletId: 'imported',
      indexedAccountId: undefined,
      othersWalletAccountId: 'imported-account-1',
      networkId: 'evm--1',
      focusedWallet: 'imported',
    });
    const swapSelectedAccount = buildSelectedAccount({ networkId: 'btc--0' });
    const mergedCandidate = buildSwapSelectedAccountSyncedFromHome({
      homeSelectedAccount,
      swapSelectedAccount,
    });
    const fixedSelectedAccount = {
      ...mergedCandidate,
      networkId: 'evm--56',
    };
    const fixOthersWalletAccountNetworkPair = jest.fn(
      async () => fixedSelectedAccount,
    );

    await expect(
      prepareSwapSelectedAccountSyncedFromHome({
        fixOthersWalletAccountNetworkPair,
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    ).resolves.toBe(fixedSelectedAccount);
    expect(fixOthersWalletAccountNetworkPair).toHaveBeenCalledTimes(1);
    expect(fixOthersWalletAccountNetworkPair).toHaveBeenCalledWith({
      selectedAccount: mergedCandidate,
      source: 'syncSwapSelectedAccountFromHome',
    });
  });

  it.each([
    {
      caseName: 'the others-wallet account id is missing',
      homeOverrides: {
        walletId: 'imported',
        indexedAccountId: undefined,
        othersWalletAccountId: undefined,
      },
    },
    {
      caseName: 'the network id is missing',
      homeOverrides: {
        walletId: 'imported',
        indexedAccountId: undefined,
        othersWalletAccountId: 'imported-account-1',
        networkId: undefined,
      },
    },
    {
      caseName: 'the wallet id is missing',
      homeOverrides: {
        walletId: undefined,
        othersWalletAccountId: 'imported-account-1',
      },
    },
    {
      caseName: 'the candidate targets the all-network entry',
      homeOverrides: {
        walletId: 'imported',
        indexedAccountId: undefined,
        othersWalletAccountId: 'imported-account-1',
        networkId: getNetworkIdsMap().onekeyall,
      },
    },
  ])('skips the pair-fix RPC when $caseName', async ({ homeOverrides }) => {
    const fixOthersWalletAccountNetworkPair = jest.fn(async () => {
      throw new OneKeyLocalError('should not call fix RPC');
    });
    const homeSelectedAccount = buildSelectedAccount(homeOverrides);
    const swapSelectedAccount = buildSelectedAccount({ networkId: 'btc--0' });

    await expect(
      prepareSwapSelectedAccountSyncedFromHome({
        fixOthersWalletAccountNetworkPair,
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    ).resolves.toEqual(
      buildSwapSelectedAccountSyncedFromHome({
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    );
    expect(fixOthersWalletAccountNetworkPair).not.toHaveBeenCalled();
  });

  it('falls back to the unfixed merged candidate when the fix RPC rejects', async () => {
    const fixOthersWalletAccountNetworkPair = jest.fn(async () => {
      throw new OneKeyLocalError('background unreachable');
    });
    const homeSelectedAccount = buildSelectedAccount({
      walletId: 'imported',
      indexedAccountId: undefined,
      othersWalletAccountId: 'imported-account-1',
      networkId: 'evm--1',
    });
    const swapSelectedAccount = buildSelectedAccount({ networkId: 'btc--0' });

    await expect(
      prepareSwapSelectedAccountSyncedFromHome({
        fixOthersWalletAccountNetworkPair,
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    ).resolves.toEqual(
      buildSwapSelectedAccountSyncedFromHome({
        homeSelectedAccount,
        swapSelectedAccount,
      }),
    );
    expect(fixOthersWalletAccountNetworkPair).toHaveBeenCalledTimes(1);
  });
});

describe('automatic default ownership boundaries', () => {
  it.each([
    ['evm--42161', 'onekeyall--0'],
    ['onekeyall--0', 'evm--42161'],
  ])(
    'updates only an automatic pair from %s to %s',
    (fromNetwork, homeNetwork) => {
      const swapSelectedAccount = buildSelectedAccount({
        networkId: fromNetwork,
      });
      const homeSelectedAccount = buildSelectedAccount({
        networkId: homeNetwork,
      });
      const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: swapSelectedAccount,
        swapType: ESwapTabSwitchType.SWAP,
      });
      expect(defaults?.context.defaultTokenSeed).toBeDefined();
      for (const initialSelectedTokensSynced of [false, true]) {
        for (const automatic of [false, true]) {
          const cachedContext = defaults
            ? {
                ...defaults.context,
                defaultTokenSeed: automatic
                  ? defaults.context.defaultTokenSeed
                  : undefined,
              }
            : undefined;
          const args = {
            cachedContext,
            hasSelectedTokens: true,
            swapSelectedAccount,
            initialSelectedTokensSynced,
            swapType: ESwapTabSwitchType.SWAP,
          };
          expect(
            shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
              ...args,
              eventPayload: {
                sceneName: EAccountSelectorSceneName.home,
                num: 0,
                selectedAccount: homeSelectedAccount,
              },
            }),
          ).toBe(automatic);
          expect(
            getSwapSelectedTokensHomeAccountSyncAction({
              ...args,
              homeSelectedAccount,
            }).type,
          ).toBe(automatic ? 'replace-with-defaults' : 'preserve');
          expect(
            getSwapSelectedTokensHomeAccountSyncAction({
              ...args,
              homeSelectedAccount,
              preserveSelectedTokens: true,
            }).type,
          ).toBe('preserve');
        }
      }
    },
  );

  it('resolves All configuration from Ethereum for both initialization and a delayed refresh', () => {
    const homeSelectedAccount = buildSelectedAccount({
      networkId: 'onekeyall--0',
    });
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount,
      defaultConfigStatus: 'failed',
    });
    expect(defaults?.context.networkId).toBe('onekeyall--0');
    expect(
      shouldWaitForSwapDefaultConfig({
        networkId: 'onekeyall--0',
        defaultConfigStatus: 'pending',
      }),
    ).toBe(true);
    const configuredFrom: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
    };
    const configuredTo: ISwapToken = {
      networkId: 'evm--1',
      contractAddress: '0xconfigured-usdt',
      symbol: 'USDT',
      decimals: 6,
    };
    const swapNetworks: ISwapNetwork[] = [
      {
        networkId: 'evm--1',
        name: 'Ethereum',
        symbol: 'ETH',
        defaultSelectTokenDetail: { from: configuredFrom, to: configuredTo },
      },
    ];
    const init = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount,
      swapNetworks,
    });
    expect(init?.context.networkId).toBe('onekeyall--0');
    expect(init?.toToken).toBe(configuredTo);
    const args = {
      cachedContext: defaults?.context,
      currentContext: defaults?.context,
      fromToken: defaults?.fromToken,
      toToken: defaults?.toToken,
      selectedAccount: homeSelectedAccount,
      swapNetworks,
      preserveSelectedTokens: false,
    };
    expect(getSwapBackendDefaultTokensForSeed(args)?.toToken).toBe(
      configuredTo,
    );
    expect(
      getSwapBackendDefaultTokensForSeed({
        ...args,
        preserveSelectedTokens: true,
      }),
    ).toBeUndefined();
    expect(
      getSwapBackendDefaultTokensForSeed({ ...args, toToken: configuredTo }),
    ).toBeUndefined();
    for (const swapType of [
      ESwapTabSwitchType.BRIDGE,
      ESwapTabSwitchType.LIMIT,
    ]) {
      expect(
        buildSwapDefaultSelectedTokensForNetwork({
          networkId: 'onekeyall--0',
          swapType,
          swapNetworks,
        }),
      ).toEqual(
        buildSwapDefaultSelectedTokensForNetwork({
          networkId: 'onekeyall--0',
          swapType,
        }),
      );
    }
  });

  it.each([false, true])(
    'follows Home network only for an automatic ordinary Swap (synced=%s)',
    (initialSelectedTokensSynced) => {
      const homeSelectedAccount = buildSelectedAccount({ networkId: 'btc--0' });
      const swapSelectedAccount = buildSelectedAccount();
      const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
        homeSelectedAccount: swapSelectedAccount,
        swapType: ESwapTabSwitchType.SWAP,
      });
      expect(defaults).toBeDefined();
      for (const [swapType, automatic, expected] of [
        [ESwapTabSwitchType.SWAP, true, true],
        [ESwapTabSwitchType.SWAP, false, false],
        [ESwapTabSwitchType.BRIDGE, true, false],
        [ESwapTabSwitchType.LIMIT, true, false],
      ] as const) {
        const cachedContext = defaults && {
          ...defaults.context,
          defaultTokenSeed: automatic
            ? defaults.context.defaultTokenSeed
            : undefined,
        };
        const args = {
          cachedContext,
          hasSelectedTokens: true,
          homeSelectedAccount,
          swapSelectedAccount,
          swapType,
          initialSelectedTokensSynced,
        };
        expect(
          shouldSyncSwapSelectedAccountOnHomeAccountUpdate({
            ...args,
            eventPayload: {
              sceneName: EAccountSelectorSceneName.home,
              num: 0,
              selectedAccount: homeSelectedAccount,
            },
          }),
        ).toBe(expected);
        const action = getSwapSelectedTokensHomeAccountSyncAction({
          ...args,
          defaultConfigStatus: 'pending',
        });
        expect(action.type).toBe(expected ? 'clear' : 'preserve');
        if (action.type === 'replace-with-defaults') {
          expect(action.defaultTokens.fromToken?.symbol).toBe('BTC');
          expect(action.defaultTokens.toToken?.symbol).toBe('ETH');
        }
        expect(
          getSwapSelectedTokensHomeAccountSyncAction({
            ...args,
            preserveSelectedTokens: true,
          }).type,
        ).toBe('preserve');
      }
    },
  );

  it('does not consume an automatic Market candidate refresh as a new entry', () => {
    const target: ISwapToken = {
      networkId: 'sol--101',
      contractAddress: 'TARGET',
      symbol: 'TARGET',
      decimals: 6,
    };
    const first: ISwapToken = {
      ...target,
      contractAddress: 'USDC',
      symbol: 'USDC',
    };
    const params = {
      swapSource: ESwapSource.MARKET,
      marketSwapDirection: 'to' as const,
      importToToken: target,
      importFromToken: first,
      importNetworkId: first.networkId,
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
    };
    const refreshed = {
      ...params,
      importFromToken: {
        ...first,
        networkId: 'evm--1',
        contractAddress: 'USDT',
        symbol: 'USDT',
      },
      importNetworkId: 'evm--1',
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
    };
    expect(buildSwapInitParamsConsumptionKey(refreshed)).toBe(
      buildSwapInitParamsConsumptionKey(params),
    );
    expect(
      buildSwapInitParamsConsumptionKey({ ...params, importToToken: first }),
    ).not.toBe(buildSwapInitParamsConsumptionKey(params));
    expect(
      buildSwapInitParamsConsumptionKey({
        ...params,
        swapTabSwitchType: ESwapTabSwitchType.STOCK,
      }),
    ).not.toBe(buildSwapInitParamsConsumptionKey(params));
    expect(
      buildSwapInitParamsConsumptionKey({
        ...refreshed,
        marketSwapDirection: undefined,
      }),
    ).not.toBe(
      buildSwapInitParamsConsumptionKey({
        ...params,
        marketSwapDirection: undefined,
      }),
    );
  });

  it('waits for live TWAP network flags when a stale cache lacks supportTwap, then resolves defaults across All Networks and unsupported chains', () => {
    const staleCachedEth = buildSwapNetwork({
      networkId: 'evm--1',
      supportSingleSwap: true,
      supportLimit: true,
    });
    const freshEth = buildSwapNetwork({
      networkId: 'evm--1',
      supportSingleSwap: true,
      supportLimit: true,
      supportTwap: true,
    });
    const freshBsc = buildSwapNetwork({
      networkId: 'evm--56',
      supportSingleSwap: true,
      supportLimit: false,
      supportTwap: false,
    });

    expect(
      resolveSwapDefaultTokensState({
        networkId: 'evm--1',
        swapType: ESwapTabSwitchType.TWAP,
        swapNetworks: [staleCachedEth],
        defaultConfigStatus: 'pending',
      }),
    ).toEqual({ status: 'loading' });

    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.TWAP,
        fromToken: buildSwapToken('evm--1'),
        swapNetworks: [staleCachedEth],
        networkConfigStatus: 'pending',
      }),
    ).toBeUndefined();

    expect(
      getSelectedTokensColdStartChannelSupport({
        swapType: ESwapTabSwitchType.TWAP,
        fromToken: buildSwapToken('evm--1'),
        swapNetworks: [freshEth],
        networkConfigStatus: 'success',
      }),
    ).toBe(true);

    const allNetDefaults = buildSwapDefaultSelectedTokensForNetwork({
      networkId: getNetworkIdsMap().onekeyall,
      swapType: ESwapTabSwitchType.TWAP,
      swapNetworks: [freshEth, freshBsc],
      defaultConfigStatus: 'success',
    });
    expect(allNetDefaults).toEqual({
      fromToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'WETH',
        isNative: false,
      }),
      toToken: expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
      }),
      swapType: ESwapTabSwitchType.TWAP,
    });

    const fallbackFromBscDefaults = buildSwapDefaultSelectedTokensForNetwork({
      networkId: 'evm--56',
      swapType: ESwapTabSwitchType.TWAP,
      swapNetworks: [freshEth, freshBsc],
      defaultConfigStatus: 'success',
    });
    expect(fallbackFromBscDefaults).toEqual(allNetDefaults);
  });
});
