import type { IFuseResult } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapTokenNativeListSnapshot,
  getSwapTokenListGroupKey,
} from './SwapTokenSelectModal.nativeList';

import type {
  IdentityRow,
  NativeListTheme,
} from '@onekeyfe/react-native-native-list';

const theme: NativeListTheme = {
  background: '#ffffff',
  rowBackground: '#ffffff',
  rowSelectedBackground: '#eeeeee',
  subduedBackground: '#f5f5f5',
  strongBackground: '#dddddd',
  primaryText: '#111111',
  secondaryText: '#777777',
  disabledText: '#999999',
  iconSubdued: '#777777',
  separator: '#eeeeee',
  accent: '#333333',
  positive: '#008800',
  negative: '#cc0000',
};

function token(
  symbol: string,
  networkId: string,
  contractAddress: string,
): ISwapToken {
  return {
    symbol,
    name: `${symbol} token`,
    networkId,
    contractAddress,
    decimals: 6,
    logoURI: `https://example.com/${symbol}.png`,
    networkLogoURI: `https://example.com/${networkId}.png`,
    balanceParsed: '1234.5678',
    fiatValue: '42.5',
  };
}

function rows(
  snapshot: ReturnType<typeof buildSwapTokenNativeListSnapshot>['snapshot'],
) {
  return snapshot.rows.filter(
    (row): row is IdentityRow => row.type === 'identity',
  );
}

describe('Swap NativeList row adapter', () => {
  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'keeps token columns aligned for iOS=%s desktop=%s',
    (isNativeIOS, isDesktopSelector) => {
      const built = buildSwapTokenNativeListSnapshot({
        tokens: [token('USDC', 'evm--1', '0x1234')],
        theme,
        disabledNetworkIds: [],
        isMediumScreen: false,
        isDesktopSelector,
        isNativeIOS,
        currencySymbol: '$',
        otherNetworkStartIndex: -1,
        warningIndex: -1,
        warningText: 'Unknown token',
        warningIconColor: '#8b6b00',
        searchSectionTitles: {
          selectedNetwork: 'Tokens on Ethereum',
          otherNetworks: 'Tokens on other networks',
        },
      });
      const [row] = rows(built.snapshot);
      const padding = row?.style?.horizontalPadding;
      const contentInset = built.snapshot.layout?.contentPaddingHorizontal ?? 0;
      if (isNativeIOS) {
        // The native default retains a 12pt leading inset while allowing the
        // trailing action to use its own inset.
        expect(padding).toBeUndefined();
      } else {
        // Reserve the tertiary button's 7px overhang and its 2px focus ring.
        expect(padding).toBe(12);
      }
      expect(contentInset).toBe(8);
      // Without it iOS cuts a long name off mid-letter
      const truncate = isNativeIOS ? 'tail' : undefined;
      expect(row?.style?.title?.truncate).toBe(truncate);
      expect(row?.style?.subtitle?.truncate).toBe(truncate);
      const section = built.snapshot.rows.find(
        (item) => item.type === 'sectionHeader',
      );
      expect(section?.style?.horizontalPadding).toBe(12);
      expect(row?.style?.container?.cornerRadius).toBe(12);
    },
  );

  it('keeps result sections, Fuse highlighting, balances, and disabled network actions', () => {
    const selected = token('USDC', 'evm--1', '0x12345678901234567890');
    const other = token('ETH', 'evm--137', '0xabcdefabcdefabcdef');
    const result = {
      item: selected,
      refIndex: 0,
      matches: [{ key: 'symbol', value: 'USDC', indices: [[0, 1]] }],
    } as IFuseResult<ISwapToken>;
    const built = buildSwapTokenNativeListSnapshot({
      tokens: [result, other],
      theme,
      disabledNetworkIds: ['evm--137'],
      searchKeyword: 'US',
      isMediumScreen: false,
      isDesktopSelector: true,
      currencySymbol: '$',
      otherNetworkStartIndex: 1,
      warningIndex: -1,
      warningText: 'Unknown token',
      warningIconColor: '#8b6b00',
      searchSectionTitles: {
        selectedNetwork: 'Tokens on Ethereum',
        otherNetworks: 'Tokens on other networks',
      },
    });
    expect(built.snapshot.rows.map((row) => row.type)).toEqual([
      'sectionHeader',
      'identity',
      'sectionHeader',
      'identity',
    ]);
    const [first, second] = rows(built.snapshot);
    // Explicit heights opt out of Android's legacy sub-400dp 0.9 row scale,
    // which clipped unscaled text metrics (OK-66072).
    expect(built.snapshot.rows[0]).toMatchObject({
      type: 'sectionHeader',
      height: 36,
      heightRounding: 'nearest',
    });
    expect(first).toMatchObject({ height: 76, heightRounding: 'nearest' });
    expect(first?.titleMatch).toEqual([{ start: 0, end: 2 }]);
    expect(first?.tertiary).toBe(selected.contractAddress);
    expect(first?.trailing?.[0]).toEqual(
      expect.objectContaining({
        kind: 'valuePair',
        secondary: expect.stringContaining('$'),
      }),
    );
    expect(second?.opacity).toBe(0.5);
    expect(second?.pressDisabled).toBeUndefined();
    expect(second?.trailing?.[1]).toEqual(
      expect.objectContaining({ actionKey: 'menu', disabled: undefined }),
    );
    expect(built.tokensByKey.get(second?.key ?? '')).toBe(other);
  });

  it.each([
    [true, true, '0x123456...567890'],
    [true, false, '0x123456...567890'],
    [false, true, '0x12345678901234567890'],
    [false, false, '0x12345678901234567890'],
  ] as const)(
    'keeps search address display for medium=%s desktop=%s',
    (isMediumScreen, isDesktopSelector, expectedAddress) => {
      const params = {
        tokens: [token('USDC', 'evm--1', '0x12345678901234567890')],
        theme,
        disabledNetworkIds: [],
        isMediumScreen,
        isDesktopSelector,
        currencySymbol: '$',
        otherNetworkStartIndex: -1,
        warningIndex: -1,
        warningText: 'Unknown token',
        warningIconColor: '#8b6b00',
      };
      const search = buildSwapTokenNativeListSnapshot({
        ...params,
        searchKeyword: 'USDC',
      });
      expect(rows(search.snapshot)[0]?.tertiary).toBe(expectedAddress);

      const browse = buildSwapTokenNativeListSnapshot(params);
      expect(rows(browse.snapshot)[0]?.tertiary).toBeUndefined();
    },
  );

  it('keeps native-token menu disabled and shows a matched free-fee badge', () => {
    const opposite = token('ETH', 'evm--1', '');
    const native = {
      ...token('USDC', 'evm--1', ''),
      isNative: true,
      freeFeeObject: {
        tag: '0 fee',
        tokenList: [
          { networkId: opposite.networkId, contractAddress: '', symbol: 'ETH' },
        ],
      },
    };
    const built = buildSwapTokenNativeListSnapshot({
      tokens: [native],
      theme,
      disabledNetworkIds: [],
      isMediumScreen: true,
      isDesktopSelector: false,
      currencySymbol: '$',
      oppositeToken: opposite,
      otherNetworkStartIndex: -1,
      warningIndex: -1,
      warningText: 'Unknown token',
      warningIconColor: '#8b6b00',
    });
    const [row] = rows(built.snapshot);
    expect(row?.badges).toEqual([
      { key: 'fee', text: '0 fee', tone: 'success' },
    ]);
    expect(row?.trailing?.[1]).toEqual(
      expect.objectContaining({ actionKey: 'menu', disabled: true }),
    );
  });

  it('places the complete unverified warning before the first unknown token', () => {
    const built = buildSwapTokenNativeListSnapshot({
      tokens: [token('ETH', 'evm--1', ''), token('RISK', 'evm--1', '0xabc')],
      theme,
      disabledNetworkIds: [],
      isMediumScreen: true,
      isDesktopSelector: false,
      currencySymbol: '$',
      otherNetworkStartIndex: -1,
      warningIndex: 1,
      warningText: 'The complete localized risk warning.',
      warningIconColor: '#8b6b00',
    });
    expect(built.snapshot.rows.map((row) => row.key)).toEqual([
      'token:evm--1::0',
      'warning-gap-before',
      'unverified-token-warning',
      'warning-gap-after',
      'token:evm--1:0xabc:1',
    ]);
    expect(built.snapshot.rows.map((row) => row.type)).toEqual([
      'identity',
      'system',
      'message',
      'system',
      'identity',
    ]);
    expect(built.snapshot.rows[1]).toMatchObject({
      height: 12,
      heightRounding: 'nearest',
    });
    expect(built.snapshot.rows[3]).toMatchObject({
      height: 8,
      heightRounding: 'nearest',
    });
    expect(built.snapshot.rows[4]).toMatchObject({
      height: 60,
      heightRounding: 'nearest',
    });
    expect(built.snapshot.rows[2]).toEqual(
      expect.objectContaining({
        type: 'message',
        body: 'The complete localized risk warning.',
        bodyLines: 0,
        presentation: 'inlineWarning',
        pressDisabled: true,
        leading: {
          kind: 'icon',
          name: 'ErrorOutline',
          tintColor: '#8b6b00',
          backgroundColor: '#00000000',
        },
        style: expect.objectContaining({
          container: { backgroundColor: theme.strongBackground },
        }),
      }),
    );
  });

  it('keeps the disc of the warning icon on native, where it has a ring', () => {
    const { isNative } = platformEnv;
    try {
      platformEnv.isNative = true;
      const built = buildSwapTokenNativeListSnapshot({
        tokens: [token('RISK', 'evm--1', '0xabc')],
        theme,
        disabledNetworkIds: [],
        isMediumScreen: true,
        isDesktopSelector: true,
        currencySymbol: '$',
        otherNetworkStartIndex: -1,
        warningIndex: 0,
        warningText: 'Risk',
        warningIconColor: '#8b6b00',
      });
      expect(built.snapshot.rows[0]).toMatchObject({
        key: 'unverified-token-warning',
        leading: { kind: 'icon', name: 'ErrorOutline', tintColor: '#8b6b00' },
      });
      expect(built.snapshot.rows[0]).not.toHaveProperty(
        'leading.backgroundColor',
      );
    } finally {
      platformEnv.isNative = isNative;
    }
  });

  it('opens the menu of a native token when the selector has an action for it', () => {
    const built = buildSwapTokenNativeListSnapshot({
      tokens: [
        { ...token('ETH', 'evm--1', ''), isNative: true },
        token('USDC', 'evm--1', '0x1234'),
      ],
      theme,
      disabledNetworkIds: [],
      isMediumScreen: false,
      isDesktopSelector: true,
      currencySymbol: '$',
      otherNetworkStartIndex: -1,
      warningIndex: -1,
      warningText: 'Unknown token',
      warningIconColor: '#8b6b00',
      nativeTokenMenuEnabled: true,
    });
    const [nativeRow, contractRow] = rows(built.snapshot);
    expect(nativeRow?.trailing?.[1]).toEqual(
      expect.objectContaining({ actionKey: 'menu', disabled: false }),
    );
    expect(contractRow?.trailing?.[1]).toEqual(
      expect.objectContaining({ actionKey: 'menu' }),
    );
    expect(contractRow?.trailing?.[1]).not.toEqual(
      expect.objectContaining({ disabled: true }),
    );
  });

  it('shows a placeholder while a token or group logo loads', () => {
    const built = buildSwapTokenNativeListSnapshot({
      tokens: [
        {
          kind: 'group',
          key: 'stock:GOOGL',
          symbol: 'GOOGL',
          name: 'Alphabet',
          logoURI: 'https://example.com/GOOGL.png',
          expanded: false,
          members: [{ token: token('GOOGLon', 'evm--56', '0xa1') }],
        },
        token('USDC', 'evm--1', '0x1234'),
      ],
      theme,
      disabledNetworkIds: [],
      isMediumScreen: false,
      isDesktopSelector: true,
      currencySymbol: '$',
      otherNetworkStartIndex: -1,
      warningIndex: -1,
      warningText: 'Unknown token',
      warningIconColor: '#8b6b00',
    });

    expect(rows(built.snapshot).map((row) => row.leading)).toEqual([
      expect.objectContaining({
        image: expect.objectContaining({
          uri: 'https://example.com/GOOGL.png',
          loadingStrategy: 'skeleton',
        }),
      }),
      expect.objectContaining({
        image: expect.objectContaining({
          uri: 'https://example.com/USDC.png',
          loadingStrategy: 'skeleton',
        }),
      }),
    ]);
  });

  describe('a favorite traded as several tokens', () => {
    const members = [
      {
        token: token('GOOGLon', 'evm--56', '0xa1'),
        subtitle: 'Ondo · BNB Chain',
      },
      {
        token: { ...token('GOOGLx', 'sol--101', 'Xs1'), fiatValue: '7.5' },
        subtitle: 'xStocks · Solana',
      },
    ];
    const buildParams = (
      expanded: boolean,
      favorites?: { favoriteStarColor: string; structuralTransitionId: string },
    ): Parameters<typeof buildSwapTokenNativeListSnapshot>[0] => ({
      ...favorites,
      tokens: [
        {
          kind: 'group',
          key: 'stock:GOOGL',
          symbol: 'GOOGL',
          name: 'Alphabet',
          expanded,
          members,
        },
        token('USDC', 'evm--1', '0x1234'),
      ],
      theme,
      disabledNetworkIds: [],
      isMediumScreen: false,
      isDesktopSelector: true,
      currencySymbol: '$',
      otherNetworkStartIndex: -1,
      warningIndex: -1,
      warningText: 'Unknown token',
      warningIconColor: '#8b6b00',
    });
    const build = (
      expanded: boolean,
      favorites?: { favoriteStarColor: string; structuralTransitionId: string },
    ) => buildSwapTokenNativeListSnapshot(buildParams(expanded, favorites));

    it('is one row with the value held across its tokens while collapsed', () => {
      const built = build(false);
      const [groupRow, tokenRow] = rows(built.snapshot);

      expect(rows(built.snapshot)).toHaveLength(2);
      expect(groupRow).toMatchObject({
        key: 'group:stock:GOOGL',
        title: 'GOOGL',
        subtitle: 'Alphabet',
        titleIcon: { name: 'ChevronRightSmallOutline' },
      });
      expect(groupRow?.trailing?.[0]).toMatchObject({ primary: '$50.00' });
      expect(groupRow?.trailing?.[1]).toMatchObject({ actionKey: 'menu' });
      expect(tokenRow?.title).toBe('USDC');
      // A press reaches the group, not a token.
      expect(getSwapTokenListGroupKey(groupRow?.key ?? '')).toBe('stock:GOOGL');
      expect(built.tokensByKey.has('group:stock:GOOGL')).toBe(false);
    });

    it('lists its tokens under it as one card while expanded', () => {
      const built = build(true);
      const [groupRow, firstMember, lastMember, tokenRow] = rows(
        built.snapshot,
      );

      expect(groupRow).toMatchObject({
        titleIcon: { name: 'ChevronDownSmallOutline' },
        groupId: 'group:stock:GOOGL',
        groupPosition: 'first',
      });
      expect(firstMember).toMatchObject({
        title: 'GOOGLon',
        subtitle: 'Ondo · BNB Chain',
        groupId: 'group:stock:GOOGL',
        groupPosition: 'middle',
      });
      expect(lastMember).toMatchObject({
        title: 'GOOGLx',
        subtitle: 'xStocks · Solana',
        groupPosition: 'last',
      });
      expect(tokenRow).not.toHaveProperty('groupId');
      // Its tokens are set in from the header and from ordinary rows.
      expect(firstMember?.style?.leadingInset).toBe(36);
      expect(lastMember?.style?.leadingInset).toBe(36);
      expect(groupRow?.style).not.toHaveProperty('leadingInset');
      expect(tokenRow?.style).not.toHaveProperty('leadingInset');
      // A press on a listed token selects that token.
      expect(built.tokensByKey.get(firstMember?.key ?? '')?.symbol).toBe(
        'GOOGLon',
      );
      expect(built.tokensByKey.get(lastMember?.key ?? '')?.symbol).toBe(
        'GOOGLx',
      );
      // A press knows which group it came from; a row of its own has none.
      expect(built.groupKeysByRowKey.get(lastMember?.key ?? '')).toBe(
        'stock:GOOGL',
      );
      expect(built.groupKeysByRowKey.has(tokenRow?.key ?? '')).toBe(false);
    });

    it('leads a favorite with the star that removes it', () => {
      const built = build(true, {
        favoriteStarColor: '#111111',
        structuralTransitionId: 'favorite-group:1',
      });
      const [groupRow, firstMember, lastMember, tokenRow] = rows(
        built.snapshot,
      );
      const star = {
        name: 'StarSolid',
        actionKey: 'unfavorite',
        tintColor: '#111111',
      };

      expect(groupRow?.leadingAction).toMatchObject(star);
      expect(tokenRow?.leadingAction).toMatchObject(star);
      // The star is the one action a group's menu held.
      expect(groupRow?.trailing?.[1]).toMatchObject({
        actionKey: 'menu',
        disabled: true,
      });
      // The size of Market's own star.
      expect(groupRow?.style?.leadingActionSize).toBe(16);
      expect(tokenRow?.style?.leadingActionSize).toBe(16);
      // A group's tokens are not favorites themselves: they stand clear of
      // the star column, under the group's image.
      expect(firstMember).not.toHaveProperty('leadingAction');
      expect(lastMember).not.toHaveProperty('leadingAction');
      expect(firstMember?.style?.leadingInset).toBe(64);
    });

    it("keeps the star column of a native list clear for a group's tokens", () => {
      // The native list has no inset for a row: an unseen icon takes the place
      // of the star, and a tap on it is one on the row.
      const restore = jest.replaceProperty(platformEnv, 'isNative', true);
      const starred = build(true, {
        favoriteStarColor: '#111111',
        structuralTransitionId: 'favorite-group:1',
      });
      const plain = build(true);
      restore.restore();

      const unseen = { actionKey: 'press', tintColor: '#00000000' };
      const [groupRow, firstMember, lastMember] = rows(starred.snapshot);
      expect(groupRow?.leadingAction?.actionKey).toBe('unfavorite');
      expect(firstMember?.leadingAction).toMatchObject(unseen);
      expect(lastMember?.leadingAction).toMatchObject(unseen);
      expect(rows(plain.snapshot)[1]).not.toHaveProperty('leadingAction');
    });

    it('says what it holds under the pointer while closed', () => {
      const formatGroupTokenCount = (count: number) => `${count} tokens`;
      const closed = buildSwapTokenNativeListSnapshot({
        ...buildParams(false),
        formatGroupTokenCount,
      });
      const open = buildSwapTokenNativeListSnapshot({
        ...buildParams(true),
        formatGroupTokenCount,
      });

      expect(rows(closed.snapshot)[0]).toMatchObject({
        subtitle: 'Alphabet',
        hoverSubtitle: { text: '2 tokens' },
      });
      // Open, its tokens are in sight.
      expect(rows(open.snapshot)[0]).not.toHaveProperty('hoverSubtitle');
      expect(rows(build(false).snapshot)[0]).not.toHaveProperty(
        'hoverSubtitle',
      );
    });

    it('has no star outside the favorites', () => {
      const [groupRow, , , tokenRow] = rows(build(true).snapshot);

      expect(groupRow).not.toHaveProperty('leadingAction');
      expect(tokenRow).not.toHaveProperty('leadingAction');
    });

    it('keeps row keys across a toggle and names it for the animation', () => {
      const collapsed = build(false, {
        favoriteStarColor: '#111111',
        structuralTransitionId: 'favorite-group:1',
      }).snapshot;
      const expanded = build(true, {
        favoriteStarColor: '#111111',
        structuralTransitionId: 'favorite-group:2',
      }).snapshot;

      // Rows that stay are the same rows: only then do they slide.
      const expandedKeys = rows(expanded).map((row) => row.key);
      rows(collapsed).forEach((row) => {
        expect(expandedKeys).toContain(row.key);
      });
      expect(expanded.structuralTransition).toEqual({
        id: 'favorite-group:2',
      });
      expect(build(true).snapshot).not.toHaveProperty('structuralTransition');
    });
  });
});
