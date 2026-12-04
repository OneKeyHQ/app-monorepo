import type { IFuseResult } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { buildSwapTokenNativeListSnapshot } from './SwapTokenSelectModal.nativeList';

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
      if (isNativeIOS && !isDesktopSelector) {
        // The native default retains a 12pt leading inset while allowing the
        // trailing action to use its own inset.
        expect(padding).toBeUndefined();
      } else {
        // Reserve the tertiary button's 7px overhang and its 2px focus ring.
        expect(padding).toBe(12);
      }
      expect(contentInset).toBe(8);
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
});
