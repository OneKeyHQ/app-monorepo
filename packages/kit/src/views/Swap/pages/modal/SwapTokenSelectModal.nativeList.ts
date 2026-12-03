import BigNumber from 'bignumber.js';

import { getNativeListTokenFallback } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import type { INativeListTokenFallbackTheme } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import { TOKEN_ROW_CONTAINER_STYLE } from '@onekeyhq/kit/src/components/TokenListView/tokenListRowLayout';
import { getSwapDisplayAmount } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import type { IFuseResult } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { numberFormatAsRenderText } from '@onekeyhq/shared/src/utils/numberUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import type {
  NativeListSnapshot,
  NativeListTheme,
  RowModel,
  ValueTextSegment,
} from '@onekeyfe/react-native-native-list';

type ISwapTokenItem = ISwapToken | IFuseResult<ISwapToken>;

type IBuildSwapTokenNativeListParams = {
  tokens: ISwapTokenItem[];
  theme: NativeListTheme;
  // Inverse colors for a token's letter fallback (web lists only).
  tokenFallbackTheme?: INativeListTokenFallbackTheme;
  disabledNetworkIds: string[];
  searchKeyword?: string;
  isMediumScreen: boolean;
  isDesktopSelector: boolean;
  isNativeIOS?: boolean;
  currencySymbol: string;
  oppositeToken?: ISwapToken;
  otherNetworkStartIndex: number;
  warningIndex: number;
  warningText: string;
  warningIconColor: string;
  searchSectionTitles?: {
    selectedNetwork: string;
    otherNetworks: string;
  };
};

function formatSwapListAmount(
  value: string,
  formatter: 'balance' | 'value',
  currency?: string,
): { text: string; segments?: readonly ValueTextSegment[] } {
  const rendered = numberFormatAsRenderText(value, {
    formatter,
    formatterOptions: { currency },
  });
  if (typeof rendered === 'string') return { text: rendered };
  const segments = rendered.map<ValueTextSegment>((part) =>
    typeof part === 'string'
      ? { text: part }
      : {
          text: String(part.value),
          ...(part.type === 'sub' ? { style: 'subscript' as const } : {}),
        },
  );
  return { text: segments.map((part) => part.text).join(''), segments };
}

// NativeList applies this inset to the rows and to its header and empty slots.
export const SWAP_TOKEN_LIST_CONTENT_INSET = 8;

export function buildSwapTokenNativeListSnapshot({
  tokens,
  theme,
  tokenFallbackTheme,
  disabledNetworkIds,
  searchKeyword,
  isMediumScreen,
  isDesktopSelector,
  isNativeIOS,
  currencySymbol,
  oppositeToken,
  otherNetworkStartIndex,
  warningIndex,
  warningText,
  warningIconColor,
  searchSectionTitles,
}: IBuildSwapTokenNativeListParams): {
  snapshot: NativeListSnapshot;
  tokensByKey: Map<string, ISwapToken>;
} {
  const rows: RowModel[] = [];
  const tokensByKey = new Map<string, ISwapToken>();
  tokens.forEach((item, index) => {
    const token = (item as IFuseResult<ISwapToken>).item
      ? (item as IFuseResult<ISwapToken>).item
      : (item as ISwapToken);
    const key = `token:${token.networkId}:${token.contractAddress}:${index}`;
    tokensByKey.set(key, token);
    let sectionTitle: string | undefined;
    if (index === otherNetworkStartIndex) {
      sectionTitle = searchSectionTitles?.otherNetworks;
    } else if (index === 0) {
      sectionTitle = searchSectionTitles?.selectedNetwork;
    }
    if (sectionTitle) {
      rows.push({
        key: `section:${index}`,
        type: 'sectionHeader',
        sectionKey: `section:${index}`,
        title: sectionTitle,
        height: 36,
        heightRounding: 'nearest',
        pressDisabled: true,
        style: {
          horizontalPadding: 12,
          title: {
            fontSize: 14,
            lineHeight: 20,
            color: theme.secondaryText,
            offsetY: 4,
          },
        },
      });
    }
    if (index === warningIndex) {
      if (!isDesktopSelector) {
        rows.push({
          key: 'warning-gap-before',
          type: 'system',
          variant: 'spacer',
          height: 12,
          heightRounding: 'nearest',
          pressDisabled: true,
        });
      }
      rows.push({
        key: 'unverified-token-warning',
        type: 'message',
        title: '',
        body: warningText,
        time: '',
        bodyLines: 0,
        presentation: 'inlineWarning',
        pressDisabled: true,
        leading: {
          kind: 'icon',
          name: 'ErrorOutline',
          tintColor: warningIconColor,
          // The list puts icons on a disc; the alert's icon has none. On native
          // the disc also has a ring, which would be left on its own.
          ...(platformEnv.isNative ? {} : { backgroundColor: '#00000000' }),
        },
        style: {
          container: { backgroundColor: theme.strongBackground },
          horizontalPadding: isDesktopSelector ? 20 : 12,
          verticalPadding: 14,
          leadingGap: 8,
          image: { width: 20, height: 20 },
          body: {
            fontSize: 14,
            lineHeight: 20,
            fontWeight: 'medium',
            color: theme.primaryText,
          },
        },
      });
      if (!isDesktopSelector) {
        rows.push({
          key: 'warning-gap-after',
          type: 'system',
          variant: 'spacer',
          height: 8,
          heightRounding: 'nearest',
          pressDisabled: true,
        });
      }
    }
    const disabled = disabledNetworkIds.includes(token.networkId);
    const balance = new BigNumber(token.balanceParsed ?? 0);
    const fiatValue = new BigNumber(token.fiatValue ?? 0);
    const formattedBalance =
      !balance.isZero() && token.balanceParsed
        ? formatSwapListAmount(
            getSwapDisplayAmount(
              token.balanceParsed,
              token.balanceMultiplier,
            ) ?? '',
            'balance',
          )
        : undefined;
    const formattedValue =
      !fiatValue.isZero() && token.fiatValue
        ? formatSwapListAmount(token.fiatValue, 'value', currencySymbol)
        : undefined;
    const badgeText =
      oppositeToken &&
      token.freeFeeObject?.tokenList?.some((feeToken) =>
        equalTokenNoCaseSensitive({
          token1: oppositeToken,
          token2: feeToken,
        }),
      )
        ? token.freeFeeObject?.tag
        : undefined;
    const titleMatch = (item as IFuseResult<ISwapToken>).matches
      ?.find((match) => match.key === 'symbol')
      ?.indices.map(([start, end]) => ({ start, end: end + 1 }));
    const address = isMediumScreen
      ? accountUtils.shortenAddress({ address: token.contractAddress })
      : token.contractAddress;
    rows.push({
      key,
      type: 'identity',
      height: searchKeyword ? 76 : 60,
      // Explicit heights pair with unscaled style metrics, so they must not
      // take Android's legacy sub-400dp 0.9 row scale (OK-66072).
      heightRounding: 'nearest',
      opacity: disabled ? 0.5 : 1,
      leading: {
        kind: 'token',
        image: token.logoURI
          ? { uri: token.logoURI, width: 40, height: 40 }
          : undefined,
        networkImage: token.networkLogoURI
          ? { uri: token.networkLogoURI, width: 16, height: 16 }
          : undefined,
        ...getNativeListTokenFallback({
          symbol: token.symbol,
          size: 40,
          theme: tokenFallbackTheme ?? {},
          fallbackIcon: {
            name: 'CryptoCoinOutline',
            tintColor: theme.iconSubdued,
          },
        }),
      },
      title: token.symbol,
      titleMatch,
      subtitle: token.name,
      tertiary: searchKeyword ? address : undefined,
      badges: badgeText
        ? [{ key: 'fee', text: badgeText, tone: 'success' }]
        : undefined,
      trailing: [
        {
          kind: 'valuePair',
          primary: formattedBalance?.text ?? '',
          secondary: formattedValue?.text ?? '',
          primaryTextSegments: formattedBalance?.segments,
          secondaryTextSegments: formattedValue?.segments,
        },
        {
          kind: 'icon',
          name: 'DotVerSolid',
          buttonStyle: 'tertiary',
          actionKey: 'menu',
          disabled: token.isNative,
        },
      ],
      style: {
        container: TOKEN_ROW_CONTAINER_STYLE,
        // iOS uses the default leading inset and compensates the trailing
        // button's internal padding when horizontalPadding is omitted.
        ...(isNativeIOS && !isDesktopSelector ? {} : { horizontalPadding: 12 }),
        leadingGap: 12,
        trailingGap: 8,
        image: { width: 40, height: 40, shape: 'circle' },
        title: { fontSize: 16, lineHeight: 24, fontWeight: 'medium' },
        subtitle: { fontSize: 14, lineHeight: 20 },
        tertiary: {
          fontSize: 14,
          lineHeight: 20,
          color: theme.disabledText,
        },
      },
    });
  });
  return {
    snapshot: {
      schemaVersion: 1,
      generation: 1,
      layout: {
        kind: 'linear',
        contentPaddingHorizontal: SWAP_TOKEN_LIST_CONTENT_INSET,
      },
      selection: { mode: 'none', selectedKeys: [] },
      theme,
      rows,
    },
    tokensByKey,
  };
}
