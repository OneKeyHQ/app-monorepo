import {
  ESwapDirectionType,
  ESwapTabSwitchType,
  type ISwapNetwork,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapStockSelectableNetworks,
  buildSwapTokenSelectorDisableNetworks,
  buildSwapTokenSelectorMoreNetworkIds,
  buildSwapTokenSelectorNetworkView,
  getSwapStockTokenDisplayName,
  groupSwapSearchTokensBySelectedNetwork,
  isSwapFavoriteNetworksReady,
  isSwapSelectorAssetSnapshotReady,
  isSwapStockMetadataPending,
  isSwapStockTokenSearchMatch,
  isSwapTokenSelectorFromNetworkBridgeOnly,
  normalizeSwapStockSelectableToken,
  shouldShowSwapTokenSelectorNetworkColumn,
} from './SwapTokenSelectModal.utils';

const fromToken = {
  networkId: 'evm--1',
} as ISwapToken;

const swapNetworksIncludeAllNetwork = [
  {
    networkId: 'onekeyall--0',
    isAllNetworks: true,
  },
  {
    networkId: 'evm--1',
    supportCrossChainSwap: true,
    supportSingleSwap: false,
  },
  {
    networkId: 'evm--137',
    supportCrossChainSwap: true,
    supportSingleSwap: true,
  },
] as ISwapNetwork[];

function buildSwapNetwork({
  isAllNetworks,
  networkId,
  supportStock,
}: {
  isAllNetworks?: boolean;
  networkId: string;
  supportStock?: boolean;
}): ISwapNetwork {
  return {
    isAllNetworks,
    networkId,
    supportStock,
  } as ISwapNetwork;
}

describe('shouldShowSwapTokenSelectorNetworkColumn', () => {
  const base = {
    supportsDesktopSelector: false,
    gtMd: false,
    isTablet: false,
    isSwapStockSelectTarget: false,
    sheetWidthClass: undefined,
    windowWidthClass: 'expanded',
  } as const;
  const pad = { ...base, isTablet: true } as const;
  const desktop = { ...base, supportsDesktopSelector: true } as const;

  it('follows the width of an iPad sheet, not its window', () => {
    expect(
      shouldShowSwapTokenSelectorNetworkColumn({
        ...pad,
        sheetWidthClass: 'medium',
      }),
    ).toBe(true);
    expect(
      shouldShowSwapTokenSelectorNetworkColumn({
        ...pad,
        sheetWidthClass: 'compact',
      }),
    ).toBe(false);
  });

  it('goes by the iPad window until the sheet reports its width', () => {
    expect(shouldShowSwapTokenSelectorNetworkColumn(pad)).toBe(true);
    expect(
      shouldShowSwapTokenSelectorNetworkColumn({
        ...pad,
        windowWidthClass: 'compact',
      }),
    ).toBe(false);
  });

  it('keeps the single column on phones and unfolded foldables', () => {
    expect(shouldShowSwapTokenSelectorNetworkColumn(base)).toBe(false);
  });

  it('keeps the desktop rule', () => {
    expect(
      shouldShowSwapTokenSelectorNetworkColumn({ ...desktop, gtMd: true }),
    ).toBe(true);
    expect(shouldShowSwapTokenSelectorNetworkColumn(desktop)).toBe(false);
  });

  it('keeps the single column for stocks everywhere', () => {
    for (const params of [pad, { ...desktop, gtMd: true }]) {
      expect(
        shouldShowSwapTokenSelectorNetworkColumn({
          ...params,
          isSwapStockSelectTarget: true,
        }),
      ).toBe(false);
    }
  });
});

describe('SwapTokenSelectModal.utils', () => {
  it('detects bridge-only source networks', () => {
    expect(
      isSwapTokenSelectorFromNetworkBridgeOnly({
        fromTokenNetworkId: 'evm--1',
        swapNetworksIncludeAllNetwork,
      }),
    ).toBe(true);

    expect(
      isSwapTokenSelectorFromNetworkBridgeOnly({
        fromTokenNetworkId: 'evm--137',
        swapNetworksIncludeAllNetwork,
      }),
    ).toBe(false);
  });

  it('disables the source network for Swap To selection when the source only supports Bridge', () => {
    expect(
      buildSwapTokenSelectorDisableNetworks({
        type: ESwapDirectionType.TO,
        swapTypeSwitch: ESwapTabSwitchType.SWAP,
        fromToken,
        swapNetworksIncludeAllNetwork,
      }),
    ).toEqual(['evm--1']);
  });

  it('pins the opposite token network and removes its duplicate for each Swap direction', () => {
    const toToken = { networkId: 'evm--137' } as ISwapToken;

    const fromSelectorView = buildSwapTokenSelectorNetworkView({
      type: ESwapDirectionType.FROM,
      swapTypeSwitch: ESwapTabSwitchType.SWAP,
      isSwapStockSelectTarget: false,
      fromToken,
      toToken,
      swapNetworksIncludeAllNetwork,
    });
    expect(fromSelectorView.sameChainNetwork?.networkId).toBe('evm--137');
    expect(
      fromSelectorView.networks.map((network) => network.networkId),
    ).toEqual(['onekeyall--0', 'evm--1']);

    const toSelectorView = buildSwapTokenSelectorNetworkView({
      type: ESwapDirectionType.TO,
      swapTypeSwitch: ESwapTabSwitchType.SWAP,
      isSwapStockSelectTarget: false,
      fromToken,
      toToken,
      swapNetworksIncludeAllNetwork,
    });
    expect(toSelectorView.sameChainNetwork?.networkId).toBe('evm--1');
    expect(toSelectorView.networks.map((network) => network.networkId)).toEqual(
      ['onekeyall--0', 'evm--137'],
    );
  });

  it('does not add a Same chain recommendation outside the Swap token selector', () => {
    const view = buildSwapTokenSelectorNetworkView({
      type: ESwapDirectionType.TO,
      swapTypeSwitch: ESwapTabSwitchType.LIMIT,
      isSwapStockSelectTarget: false,
      fromToken,
      swapNetworksIncludeAllNetwork,
    });
    const stockView = buildSwapTokenSelectorNetworkView({
      type: ESwapDirectionType.TO,
      swapTypeSwitch: ESwapTabSwitchType.SWAP,
      isSwapStockSelectTarget: true,
      fromToken,
      swapNetworksIncludeAllNetwork,
    });

    expect(view.sameChainNetwork).toBeUndefined();
    expect(view.networks).toBe(swapNetworksIncludeAllNetwork);
    expect(stockView.sameChainNetwork).toBeUndefined();
    expect(stockView.networks).toBe(swapNetworksIncludeAllNetwork);
  });

  it('does not add a Same chain recommendation for an unsupported opposite network', () => {
    const view = buildSwapTokenSelectorNetworkView({
      type: ESwapDirectionType.FROM,
      swapTypeSwitch: ESwapTabSwitchType.SWAP,
      isSwapStockSelectTarget: false,
      toToken: { networkId: 'unsupported--1' } as ISwapToken,
      swapNetworksIncludeAllNetwork,
    });

    expect(view.sameChainNetwork).toBeUndefined();
    expect(view.networks).toBe(swapNetworksIncludeAllNetwork);
  });

  it('keeps Limit To selection on the source network only', () => {
    expect(
      buildSwapTokenSelectorDisableNetworks({
        type: ESwapDirectionType.TO,
        swapTypeSwitch: ESwapTabSwitchType.LIMIT,
        fromToken,
        swapNetworksIncludeAllNetwork,
      }),
    ).toEqual(['onekeyall--0', 'evm--137']);
  });

  it('keeps Stock To selection on the source network only', () => {
    expect(
      buildSwapTokenSelectorDisableNetworks({
        type: ESwapDirectionType.TO,
        swapTypeSwitch: ESwapTabSwitchType.STOCK,
        fromToken,
        swapNetworksIncludeAllNetwork,
      }),
    ).toEqual(['onekeyall--0', 'evm--137']);
  });

  it('keeps stock token rows pending until matching metadata is ready', () => {
    expect(
      isSwapStockMetadataPending({
        isSwapStockSelectTarget: true,
        stockMetadataTokenKey: 'evm--56:0x123',
        resolvedStockMetadataTokenKey: '',
      }),
    ).toBe(true);

    expect(
      isSwapStockMetadataPending({
        isSwapStockSelectTarget: true,
        stockMetadataTokenKey: 'evm--56:0x123',
        resolvedStockMetadataTokenKey: 'evm--56:0x123',
      }),
    ).toBe(false);

    expect(
      isSwapStockMetadataPending({
        isSwapStockSelectTarget: true,
        stockMetadataTokenKey: 'evm--56:0x123',
        resolvedStockMetadataTokenKey: 'evm--56:0x123',
      }),
    ).toBe(false);
  });

  it('does not insert unsupported default networks into Stock selector', () => {
    const stockNetworksBase = [
      buildSwapNetwork({ isAllNetworks: true, networkId: 'onekeyall--0' }),
      buildSwapNetwork({ networkId: 'evm--56', supportStock: true }),
    ];

    expect(
      buildSwapStockSelectableNetworks({
        isSwapStockSelectTarget: true,
        rawSwapNetworks: [
          buildSwapNetwork({ networkId: 'evm--1', supportStock: false }),
          buildSwapNetwork({ networkId: 'evm--56', supportStock: true }),
        ],
        stockSelectDefaultNetworkId: 'evm--1',
        swapNetworksIncludeAllNetworkBase: stockNetworksBase,
      }),
    ).toBe(stockNetworksBase);
  });

  it('inserts supported Stock default networks after All Networks', () => {
    const allNetwork = buildSwapNetwork({
      isAllNetworks: true,
      networkId: 'onekeyall--0',
    });
    const bscNetwork = buildSwapNetwork({
      networkId: 'evm--56',
      supportStock: true,
    });
    const polygonNetwork = buildSwapNetwork({
      networkId: 'evm--137',
      supportStock: true,
    });

    expect(
      buildSwapStockSelectableNetworks({
        isSwapStockSelectTarget: true,
        rawSwapNetworks: [bscNetwork, polygonNetwork],
        stockSelectDefaultNetworkId: 'evm--137',
        swapNetworksIncludeAllNetworkBase: [allNetwork, bscNetwork],
      }),
    ).toEqual([allNetwork, polygonNetwork, bscNetwork]);
  });

  it('uses stock subtitle before token source suffix fallback', () => {
    expect(
      getSwapStockTokenDisplayName({
        stock: { subtitle: '罗宾汉' },
        tokenName: 'Robinhood (Ondo Tokenized)',
      }),
    ).toBe('罗宾汉');

    expect(
      getSwapStockTokenDisplayName({
        tokenName: 'Robinhood (Ondo Tokenized)',
      }),
    ).toBe('Robinhood');
  });

  it('marks server-recognized stock selector rows as Stock tokens', () => {
    const token = {
      contractAddress: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
      decimals: 18,
      name: 'Apple (Ondo Tokenized)',
      networkId: 'evm--56',
      symbol: 'AAPLon',
    } as ISwapToken;
    const stock = { sourceLogoUri: '', subtitle: '苹果' };

    expect(
      normalizeSwapStockSelectableToken({
        stock,
        token,
      }),
    ).toMatchObject({
      isStock: true,
      stock,
      symbol: 'AAPLon',
    });
  });

  it('matches stock selector search by token and stock metadata fields', () => {
    const token = {
      contractAddress: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
      name: 'Apple (Ondo Tokenized)',
      symbol: 'AAPLon',
    } as ISwapToken;
    const stock = {
      subtitle: '苹果',
      title: 'Apple Inc.',
      underlyingAssetName: 'Apple',
      underlyingAssetTicker: 'AAPL',
    };

    expect(
      isSwapStockTokenSearchMatch({
        keyword: 'apple',
        stock,
        token,
      }),
    ).toBe(true);
    expect(
      isSwapStockTokenSearchMatch({
        keyword: 'aapl',
        stock,
        token,
      }),
    ).toBe(true);
    expect(
      isSwapStockTokenSearchMatch({
        keyword: '苹果',
        stock,
        token,
      }),
    ).toBe(true);
    expect(
      isSwapStockTokenSearchMatch({
        keyword: 'tesla',
        stock,
        token,
      }),
    ).toBe(false);
  });
});

describe('buildSwapTokenSelectorMoreNetworkIds', () => {
  const network = (networkId: string, name: string, isAllNetworks = false) =>
    ({ networkId, name, isAllNetworks }) as ISwapNetwork;
  const allNetworks = network('onekeyall--0', 'All Networks', true);
  const solana = network('sol--101', 'Solana');
  const base = network('evm--8453', 'Base');
  const arbitrum = network('evm--42161', 'arbitrum');
  const bnb = network('evm--56', 'BNB Chain');

  it('lists selectable networks A-Z without the All Networks entry', () => {
    expect(
      buildSwapTokenSelectorMoreNetworkIds({
        networks: [allNetworks, solana, bnb, base, arbitrum],
        disableNetworks: [],
      }),
    ).toEqual(['evm--42161', 'evm--8453', 'evm--56', 'sol--101']);
  });

  it('drops disabled networks but keeps a disabled same-chain network', () => {
    expect(
      buildSwapTokenSelectorMoreNetworkIds({
        networks: [allNetworks, bnb, base, arbitrum],
        sameChainNetwork: solana,
        disableNetworks: ['sol--101', 'evm--8453'],
      }),
    ).toEqual(['evm--42161', 'evm--56', 'sol--101']);
  });
});

describe('groupSwapSearchTokensBySelectedNetwork', () => {
  const getNetworkId = (token: { networkId: string }) => token.networkId;
  const arb = { networkId: 'evm--42161', symbol: 'DAI' };
  const op = { networkId: 'evm--10', symbol: 'DAI' };
  const base = { networkId: 'evm--8453', symbol: 'DAI' };

  it('moves selected-network matches first and marks the other section', () => {
    const result = groupSwapSearchTokensBySelectedNetwork({
      tokens: [op, arb, base],
      selectedNetworkId: 'evm--42161',
      getNetworkId,
    });
    expect(result.tokens).toEqual([arb, op, base]);
    expect(result.otherNetworkStartIndex).toBe(1);
  });

  it('starts the other section at the top when nothing matches the network', () => {
    const result = groupSwapSearchTokensBySelectedNetwork({
      tokens: [op, base],
      selectedNetworkId: 'evm--42161',
      getNetworkId,
    });
    expect(result.tokens).toEqual([op, base]);
    expect(result.otherNetworkStartIndex).toBe(0);
  });

  it('keeps the original list when every match is on the selected network', () => {
    const tokens = [arb];
    const result = groupSwapSearchTokensBySelectedNetwork({
      tokens,
      selectedNetworkId: 'evm--42161',
      getNetworkId,
    });
    expect(result.tokens).toBe(tokens);
    expect(result.otherNetworkStartIndex).toBe(-1);
  });

  it('keeps the original list without a selected network', () => {
    const tokens = [op, arb];
    const result = groupSwapSearchTokensBySelectedNetwork({
      tokens,
      selectedNetworkId: undefined,
      getNetworkId,
    });
    expect(result.tokens).toBe(tokens);
    expect(result.otherNetworkStartIndex).toBe(-1);
  });
});

describe('isSwapFavoriteNetworksReady', () => {
  const cached = {
    networkId: 'evm--1',
    supportSingleSwap: true,
    supportLimit: true,
    supportStock: true,
  } as ISwapNetwork;

  it.each([
    ['waits for the networks', ESwapTabSwitchType.SWAP, [], false],
    ['uses a cache without TWAP', ESwapTabSwitchType.SWAP, [cached], true],
    ['waits for TWAP support', ESwapTabSwitchType.TWAP, [cached], false],
    [
      'knows that no network supports TWAP',
      ESwapTabSwitchType.TWAP,
      [{ ...cached, supportTwap: false }],
      true,
    ],
  ])('%s in %s', (_, swapTypeSwitch, networks, ready) => {
    expect(isSwapFavoriteNetworksReady({ networks, swapTypeSwitch })).toBe(
      ready,
    );
  });
});

describe('isSwapSelectorAssetSnapshotReady', () => {
  const loaded = { dataReady: true, identityVersion: 0 };

  it('uses the holdings restored at launch before anything has loaded', () => {
    expect(
      isSwapSelectorAssetSnapshotReady({
        hasTokens: true,
        status: undefined,
        identityVersion: 0,
      }),
    ).toBe(true);
  });

  it('is ready once a load has finished in this launch', () => {
    expect(
      isSwapSelectorAssetSnapshotReady({
        hasTokens: true,
        status: loaded,
        identityVersion: 0,
      }),
    ).toBe(true);
  });

  it('waits while a first load is still publishing progress', () => {
    expect(
      isSwapSelectorAssetSnapshotReady({
        hasTokens: true,
        status: { dataReady: false, identityVersion: 0 },
        identityVersion: 0,
      }),
    ).toBe(false);
  });

  it('rejects holdings from another account identity or no holdings', () => {
    expect(
      isSwapSelectorAssetSnapshotReady({
        hasTokens: true,
        status: loaded,
        identityVersion: 1,
      }),
    ).toBe(false);
    expect(
      isSwapSelectorAssetSnapshotReady({
        hasTokens: false,
        status: loaded,
        identityVersion: 0,
      }),
    ).toBe(false);
  });
});
