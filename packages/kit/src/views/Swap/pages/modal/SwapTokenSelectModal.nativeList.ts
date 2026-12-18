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

// How far a group's tokens are set in from its header.
const GROUP_MEMBER_INSET = 36;
// The star is drawn at the size Market gives its own.
const FAVORITE_STAR_SIZE = 16;
// What a row's star takes before the token image: the star and the gap.
const FAVORITE_STAR_WIDTH = FAVORITE_STAR_SIZE + 12;
// As many logos as Market shows for a stock's tokens.
const GROUP_HOVER_LOGO_LIMIT = 4;
const GROUP_ROW_KEY_PREFIX = 'group:';

/** A row that stands for several tokens, listed under it while expanded. */
export type ISwapTokenListGroup = {
  kind: 'group';
  key: string;
  symbol: string;
  name: string;
  logoURI?: string;
  expanded: boolean;
  members: { token: ISwapToken; subtitle?: string }[];
};

type ISwapTokenItem =
  | ISwapToken
  | IFuseResult<ISwapToken>
  | ISwapTokenListGroup;

function isSwapTokenListGroup(
  item: ISwapTokenItem,
): item is ISwapTokenListGroup {
  return (item as ISwapTokenListGroup).kind === 'group';
}

/** The key of the group a row key is the header of. */
export function getSwapTokenListGroupKey(rowKey: string) {
  return rowKey.startsWith(GROUP_ROW_KEY_PREFIX)
    ? rowKey.slice(GROUP_ROW_KEY_PREFIX.length)
    : undefined;
}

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
  // A native token has no contract actions; its menu opens only when the
  // selector adds one that applies to it.
  nativeTokenMenuEnabled?: boolean;
  // Set where every row is a favorite: each row leads with a star in this
  // color that takes it out of the favorites (action `unfavorite`).
  favoriteStarColor?: string;
  // Names the change of rows to animate: a group the user opened or closed.
  structuralTransitionId?: string;
  // Words the count of a group's tokens. With it a closed group shows, under
  // the pointer, the count and its tokens' logos in place of its name.
  formatGroupTokenCount?: (count: number) => string;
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
  nativeTokenMenuEnabled = false,
  favoriteStarColor,
  structuralTransitionId,
  formatGroupTokenCount,
}: IBuildSwapTokenNativeListParams): {
  snapshot: NativeListSnapshot;
  tokensByKey: Map<string, ISwapToken>;
  // The group a token row is listed under.
  groupKeysByRowKey: Map<string, string>;
} {
  const rows: RowModel[] = [];
  const tokensByKey = new Map<string, ISwapToken>();
  const groupKeysByRowKey = new Map<string, string>();
  // Other platforms end a long name with an ellipsis on their own; iOS cuts it
  // off mid-letter
  const longNameStyle = isNativeIOS ? ({ truncate: 'tail' } as const) : {};
  const rowBoxStyle = {
    // iOS uses the default leading inset and compensates the trailing
    // button's internal padding when horizontalPadding is omitted.
    ...(isNativeIOS ? {} : { horizontalPadding: 12 }),
    leadingGap: 12,
    trailingGap: 8,
    image: { width: 40, height: 40, shape: 'circle' },
    title: {
      fontSize: 16,
      lineHeight: 24,
      fontWeight: 'medium',
      ...longNameStyle,
    },
    subtitle: { fontSize: 14, lineHeight: 20, ...longNameStyle },
  } as const;
  const favoriteStar = favoriteStarColor
    ? ({
        kind: 'icon',
        name: 'StarSolid',
        buttonStyle: 'tertiary',
        actionKey: 'unfavorite',
        tintColor: favoriteStarColor,
      } as const)
    : undefined;
  const favoriteStarStyle = favoriteStar
    ? { leadingActionSize: FAVORITE_STAR_SIZE }
    : {};
  // A group's tokens have no star of their own: they stand under the group's.
  // The native list has no inset for a row, so there an unseen icon takes the
  // star's place, and a tap on it is one on the row.
  const groupMemberSpacer =
    favoriteStar && platformEnv.isNative
      ? ({
          ...favoriteStar,
          actionKey: 'press',
          tintColor: '#00000000',
        } as const)
      : undefined;
  const groupMemberInset =
    GROUP_MEMBER_INSET + (favoriteStar ? FAVORITE_STAR_WIDTH : 0);
  // An expanded group is one card: its rows share a fill and take their
  // corners from their place in the group.
  const groupContainerStyle = { backgroundColor: theme.subduedBackground };
  // Logos of other networks' tokens are often not loaded yet: show a
  // placeholder rather than a blank spot until they arrive.
  const tokenImage = (uri: string | undefined) =>
    uri
      ? { uri, width: 40, height: 40, loadingStrategy: 'skeleton' as const }
      : undefined;
  const tokenFallback = (symbol: string) =>
    getNativeListTokenFallback({
      symbol,
      size: 40,
      theme: tokenFallbackTheme ?? {},
      fallbackIcon: {
        name: 'CryptoCoinOutline',
        tintColor: theme.iconSubdued,
      },
    });
  const pushRows = (
    item: ISwapTokenItem,
    index: number,
    // Set for a token listed under its group.
    member?: {
      key: string;
      subtitle?: string;
      group: { groupId: string; groupPosition: 'middle' | 'last' };
    },
  ) => {
    if (isSwapTokenListGroup(item)) {
      const groupId = `${GROUP_ROW_KEY_PREFIX}${item.key}`;
      const heldValue = item.members.reduce(
        (total, { token }) => total.plus(new BigNumber(token.fiatValue || 0)),
        new BigNumber(0),
      );
      const formattedValue =
        heldValue.isFinite() && !heldValue.isZero()
          ? formatSwapListAmount(heldValue.toFixed(), 'value', currencySymbol)
          : undefined;
      rows.push({
        key: groupId,
        type: 'identity',
        height: 60,
        heightRounding: 'nearest',
        ...(item.expanded ? { groupId, groupPosition: 'first' } : {}),
        ...(favoriteStar ? { leadingAction: favoriteStar } : {}),
        leading: {
          kind: 'token',
          image: tokenImage(item.logoURI),
          ...tokenFallback(item.symbol),
        },
        title: item.symbol,
        titleIcon: {
          // Points right while closed and down while open.
          name: item.expanded
            ? 'ChevronDownSmallOutline'
            : 'ChevronRightSmallOutline',
          tintColor: theme.iconSubdued,
        },
        subtitle: item.name,
        ...(formatGroupTokenCount && !item.expanded
          ? {
              hoverSubtitle: {
                text: formatGroupTokenCount(item.members.length),
                images: item.members
                  .flatMap(({ token }) =>
                    token.logoURI
                      ? [{ uri: token.logoURI, width: 16, height: 16 }]
                      : [],
                  )
                  .slice(0, GROUP_HOVER_LOGO_LIMIT),
              },
            }
          : {}),
        trailing: [
          {
            kind: 'valuePair',
            primary: formattedValue?.text ?? '',
            secondary: '',
            primaryTextSegments: formattedValue?.segments,
          },
          {
            kind: 'icon',
            name: 'DotVerSolid',
            buttonStyle: 'tertiary',
            actionKey: 'menu',
            // A group has no actions of its own: its star removes it.
            disabled: true,
          },
        ],
        style: {
          container: item.expanded
            ? groupContainerStyle
            : TOKEN_ROW_CONTAINER_STYLE,
          ...favoriteStarStyle,
          ...rowBoxStyle,
        },
      });
      if (item.expanded) {
        item.members.forEach(({ token, subtitle }, memberIndex) => {
          const memberKey = `token:${token.networkId}:${token.contractAddress}:${index}.${memberIndex}`;
          groupKeysByRowKey.set(memberKey, item.key);
          pushRows(token, index, {
            key: memberKey,
            subtitle,
            group: {
              groupId,
              groupPosition:
                memberIndex === item.members.length - 1 ? 'last' : 'middle',
            },
          });
        });
      }
      return;
    }
    const token = (item as IFuseResult<ISwapToken>).item
      ? (item as IFuseResult<ISwapToken>).item
      : (item as ISwapToken);
    const key =
      member?.key ??
      `token:${token.networkId}:${token.contractAddress}:${index}`;
    tokensByKey.set(key, token);
    let sectionTitle: string | undefined;
    if (member) {
      // A group's tokens stay under its header.
    } else if (index === otherNetworkStartIndex) {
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
    if (!member && index === warningIndex) {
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
    const leadingAction = member ? groupMemberSpacer : favoriteStar;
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
      ...member?.group,
      ...(leadingAction ? { leadingAction } : {}),
      leading: {
        kind: 'token',
        image: tokenImage(token.logoURI),
        networkImage: token.networkLogoURI
          ? { uri: token.networkLogoURI, width: 16, height: 16 }
          : undefined,
        ...tokenFallback(token.symbol),
      },
      title: token.symbol,
      titleMatch,
      subtitle: member?.subtitle ?? token.name,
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
          disabled: token.isNative && !nativeTokenMenuEnabled,
        },
      ],
      style: {
        // A grouped row takes its corners from its place in the group.
        container: member ? groupContainerStyle : TOKEN_ROW_CONTAINER_STYLE,
        ...rowBoxStyle,
        ...(member ? { leadingInset: groupMemberInset } : favoriteStarStyle),
        tertiary: {
          fontSize: 14,
          lineHeight: 20,
          color: theme.disabledText,
        },
      },
    });
  };
  tokens.forEach((item, index) => pushRows(item, index));
  return {
    snapshot: {
      schemaVersion: 1,
      generation: 1,
      ...(structuralTransitionId
        ? { structuralTransition: { id: structuralTransitionId } }
        : {}),
      layout: {
        kind: 'linear',
        contentPaddingHorizontal: SWAP_TOKEN_LIST_CONTENT_INSET,
      },
      selection: { mode: 'none', selectedKeys: [] },
      theme,
      rows,
    },
    tokensByKey,
    groupKeysByRowKey,
  };
}
