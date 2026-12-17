import { getNativeListTokenFallback } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import {
  MAX_NATIVE_LIST_TEXT_LENGTH,
  truncateNativeListText,
} from '@onekeyhq/kit/src/utils/nativeListSnapshot';
import { formatHistoryNumber } from '@onekeyhq/kit/src/utils/nativeListText';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { formatTime } from '@onekeyhq/shared/src/utils/dateUtils';
import { ETransactionType } from '@onekeyhq/shared/types/signatureRecord';
import type {
  IBaseToken,
  IConnectedSite,
  ISignedMessage,
  ISignedTransaction,
} from '@onekeyhq/shared/types/signatureRecord';
import type { EEarnLabels } from '@onekeyhq/shared/types/staking';

import {
  formatSignedJsonPreview,
  isEvmTypedDataRecord,
  scanSignedJsonPrimaryType,
} from './signTextDetailModel';

import type {
  ActionRow,
  ActivityAmount,
  ActivityRow,
  IdentityRow,
  LeadingVisual,
  MessageRow,
  RowModel,
  SectionHeaderRow,
  SystemRow,
  TrailingAccessory,
} from '@onekeyfe/react-native-native-list';

// Geometry of the original cards: `pb="$3"` between cards, `p="$3"` blocks.
const CARD_GAP = 12;
const CARD_PADDING = 12;
const FOOTER_AVATAR_SIZE = 16;
const FOOTER_LINE_HEIGHT = 16;
const SECTION_HEADER_HEIGHT = 36;
// `pt="$3" pb="$1"` around a $bodyMd title; a small IconButton adds 8.
const CARD_HEADER_HEIGHT = 36;
const CARD_HEADER_WITH_ACTION_HEIGHT = 44;
// `p="$3"` around a 44-point content line.
const CARD_BODY_HEIGHT = 68;
// `p="$3"` around the read-only TextArea, which shows about three 19-point
// lines of 16-point text.
const SIGN_TEXT_BODY_HEIGHT = 97;

export const SIGNATURE_ROW_ACTION = {
  explorer: 'explorer',
  copy: 'copy',
} as const;

export type ISignatureRowColors = {
  text: string;
  textSubdued: string;
  iconSubdued: string;
  iconBackground: string;
  footerBackground: string;
  inverseBackground: string;
  inverseText: string;
  badgeInfoText: string;
  badgeInfoBackground: string;
};

export type ISignatureSection<T> = { title: string; data: T[] };

type ITranslate = (id: ETranslations) => string;

type IBuildContext = {
  colors: ISignatureRowColors;
  translate: ITranslate;
};

// The second amount is a 14 subdued line under the first, as in the original
// swap and earn rows. Native renders it as the entry's secondary line; the Web
// stacked template shows secondary lines only in table mode, so Web gets a
// second entry with the secondary tone instead.
function stackedAmounts(amounts: IAmountText[]): ActivityAmount[] {
  const [first, second] = amounts;
  if (platformEnv.isNative || !second) {
    return [
      {
        key: 'amount',
        text: first.text,
        textSegments: first.textSegments,
        secondaryText: second?.text,
        secondaryTextSegments: second?.textSegments,
        tone: 'primary',
      },
    ];
  }
  return [
    {
      key: 'amount',
      text: first.text,
      textSegments: first.textSegments,
      tone: 'primary',
    },
    {
      key: 'amount:secondary',
      text: second.text,
      textSegments: second.textSegments,
      tone: 'secondary',
    },
  ];
}

function formatRecordTime(createdAt: number) {
  return formatTime(new Date(createdAt), { hideSeconds: true });
}

function tokenVisual(
  token: IBaseToken | undefined,
  colors: ISignatureRowColors,
  size = 40,
): LeadingVisual {
  return {
    kind: 'token',
    ...(token?.logoURI
      ? {
          image: {
            uri: token.logoURI,
            width: size,
            height: size,
            loadingStrategy: 'static' as const,
          },
        }
      : {}),
    shape: 'circle',
    ...getNativeListTokenFallback({
      symbol: token?.symbol,
      size,
      theme: colors,
      fallbackIcon: { name: 'CryptoCoinOutline' },
    }),
  };
}

type IFooterNetwork = Pick<
  ISignedMessage['network'],
  'logoURI' | 'name' | 'isCustomNetwork'
>;

function networkVisual(
  network: IFooterNetwork | undefined,
  colors: ISignatureRowColors,
): LeadingVisual {
  const custom = network?.isCustomNetwork;
  const name = network?.name?.trim();
  const letter =
    custom && name ? Array.from(name)[0]?.toUpperCase() : undefined;
  const logoURI = custom ? undefined : network?.logoURI;
  return {
    kind: 'network',
    ...(logoURI
      ? {
          image: {
            uri: logoURI,
            width: FOOTER_AVATAR_SIZE,
            height: FOOTER_AVATAR_SIZE,
          },
        }
      : {}),
    shape: 'circle',
    ...(letter
      ? {
          fallbackText: letter,
          backgroundColor: colors.inverseBackground,
          fallbackTextSize: 9,
          fallbackTextColor: colors.inverseText,
          fallbackTextBackgroundColor: colors.inverseBackground,
        }
      : { fallbackIcon: { name: 'GlobusOutline' } }),
  };
}

type IAmountText = Pick<ActivityAmount, 'text' | 'textSegments'>;

function balanceAmount(value: string, symbol: string): IAmountText {
  return formatHistoryNumber(value, {
    balance: true,
    symbol,
    signs: true,
  });
}

/** Assigns contiguous group positions; the list draws the outlined card. */
function card(
  groupId: string,
  sectionKey: string,
  rows: RowModel[],
): RowModel[] {
  const positioned = rows.map((row, index) => {
    let groupPosition: RowModel['groupPosition'] = 'middle';
    if (rows.length === 1) groupPosition = 'single';
    else if (index === 0) groupPosition = 'first';
    else if (index === rows.length - 1) groupPosition = 'last';
    return { ...row, groupId, groupPosition, sectionKey } as RowModel;
  });
  const gap: SystemRow = {
    type: 'system',
    variant: 'spacer',
    height: CARD_GAP,
    key: `${groupId}:gap`,
    sectionKey,
    pressDisabled: true,
  };
  return [...positioned, gap];
}

function cardHeader({
  key,
  title,
  trailing,
  colors,
}: {
  key: string;
  title: string;
  trailing?: TrailingAccessory[];
  colors: ISignatureRowColors;
}): ActionRow {
  return {
    type: 'action',
    key,
    title: truncateNativeListText(title),
    actionKey: 'header',
    tone: 'neutral',
    pressDisabled: true,
    trailing,
    style: {
      horizontalPadding: CARD_PADDING,
      verticalPadding: 4,
      container: trailing?.length
        ? { height: CARD_HEADER_WITH_ACTION_HEIGHT }
        : // The title sits 12 below the top edge and 4 above the body.
          { height: CARD_HEADER_HEIGHT, contentVerticalAlignment: 'bottom' },
      title: {
        fontSize: 14,
        lineHeight: 20,
        fontWeight: 'regular',
        color: colors.text,
      },
    },
  };
}

function headerIcon(
  name: string,
  actionKey: string,
  testID: string,
  accessibilityLabel: string,
  colors: ISignatureRowColors,
): TrailingAccessory {
  return {
    kind: 'icon',
    name,
    buttonStyle: 'tertiary',
    tintColor: colors.iconSubdued,
    actionKey,
    testID,
    accessibilityLabel,
  };
}

type IFooterLine = 'single' | 'first' | 'middle' | 'last';

/** Avatar and short address; several lines stack inside one `p="$3"` strip. */
function cardFooter({
  key,
  network,
  address,
  colors,
  backgroundColor,
  trailing,
  line = 'single',
}: {
  key: string;
  network?: IFooterNetwork;
  address: string;
  colors: ISignatureRowColors;
  backgroundColor?: string;
  trailing?: TrailingAccessory[];
  line?: IFooterLine;
}): IdentityRow {
  const height = {
    single: CARD_PADDING * 2 + FOOTER_LINE_HEIGHT,
    first: CARD_PADDING + FOOTER_LINE_HEIGHT,
    middle: FOOTER_LINE_HEIGHT,
    last: CARD_PADDING + FOOTER_LINE_HEIGHT,
  }[line];
  const contentVerticalAlignment = (
    {
      single: 'center',
      first: 'bottom',
      middle: 'center',
      last: 'top',
    } as const
  )[line];
  return {
    type: 'identity',
    key,
    leading: networkVisual(network, colors),
    title: truncateNativeListText(
      accountUtils.shortenAddress({ address }) || address,
    ),
    trailing,
    collapseEmptyTrailing: !trailing?.length,
    pressDisabled: true,
    backgroundColor,
    style: {
      horizontalPadding: CARD_PADDING,
      verticalPadding: 0,
      leadingGap: 8,
      container: { height, contentVerticalAlignment },
      image: { width: FOOTER_AVATAR_SIZE, height: FOOTER_AVATAR_SIZE },
      title: {
        fontSize: 12,
        lineHeight: 16,
        fontWeight: 'medium',
        color: colors.textSubdued,
      },
    },
  };
}

function sectionHeader(
  sectionKey: string,
  title: string,
  colors: ISignatureRowColors,
): SectionHeaderRow {
  return {
    type: 'sectionHeader',
    key: sectionKey,
    sectionKey,
    title: truncateNativeListText(title),
    pressDisabled: true,
    // SectionList.SectionHeader: 36 high, $headingSm in $textSubdued.
    style: {
      horizontalPadding: 0,
      verticalPadding: 0,
      container: {
        height: SECTION_HEADER_HEIGHT,
        contentVerticalAlignment: 'center',
      },
      title: {
        fontSize: 14,
        lineHeight: 20,
        fontWeight: 'semibold',
        color: colors.textSubdued,
      },
    },
  };
}

/** Builds unique, stable item keys even when two records share an id. */
function uniqueKeys<T>(items: T[], getKey: (item: T) => string) {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = getKey(item);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count ? `${base}#${count}` : base;
  });
}

function buildSectionedRows<T>(
  sections: ISignatureSection<T>[],
  colors: ISignatureRowColors,
  getKey: (item: T) => string,
  buildCard: (item: T, key: string, sectionKey: string) => RowModel[],
): { rows: RowModel[]; itemsByKey: Map<string, T> } {
  const rows: RowModel[] = [];
  const itemsByKey = new Map<string, T>();
  const allItems = sections.flatMap((section) => section.data);
  const keys = uniqueKeys(allItems, getKey);
  let index = 0;
  sections.forEach((section) => {
    if (!section.data.length) return;
    const sectionKey = `section:${keys[index]}`;
    rows.push(sectionHeader(sectionKey, section.title, colors));
    section.data.forEach((item) => {
      const key = keys[index];
      index += 1;
      itemsByKey.set(key, item);
      rows.push(...buildCard(item, key, sectionKey));
    });
  });
  return { rows, itemsByKey };
}

// ---------------------------------------------------------------------------
// Transactions

type ITransactionContext = IBuildContext & {
  earnLabel: (label: EEarnLabels) => string;
};

function transactionBody(
  item: ISignedTransaction,
  key: string,
  { translate, colors, earnLabel }: ITransactionContext,
): ActivityRow | IdentityRow {
  const { data } = item;
  let leading: LeadingVisual;
  let secondaryLeading: LeadingVisual | undefined;
  let title: string;
  let amounts: IAmountText[] = [];
  switch (data.type) {
    case ETransactionType.SEND:
      leading = tokenVisual(data.token, colors);
      title = translate(ETranslations.global_send);
      amounts = [
        balanceAmount(`-${data.amount}`, data.token.symbol.toUpperCase()),
      ];
      break;
    case ETransactionType.APPROVE:
      leading = tokenVisual(data.token, colors);
      title = translate(ETranslations.global_approve);
      amounts = [
        data.isUnlimited
          ? {
              text: translate(
                ETranslations.swap_page_provider_approve_amount_un_limit,
              ),
            }
          : balanceAmount(`-${data.amount}`, data.token.symbol.toUpperCase()),
      ];
      break;
    case ETransactionType.SWAP:
      // The activity template stacks the pair diagonally, like the original
      // 24-point from/to tokens in a 40-point box.
      leading = tokenVisual(data.fromToken, colors, 24);
      secondaryLeading = tokenVisual(data.toToken, colors, 24);
      title = translate(ETranslations.global_swap);
      amounts = [
        balanceAmount(`+${data.toAmount}`, data.toToken.symbol.toUpperCase()),
        balanceAmount(
          `-${data.fromAmount}`,
          data.fromToken.symbol.toUpperCase(),
        ),
      ];
      break;
    case ETransactionType.EARN: {
      const entries = [
        data.receive ? { value: data.receive, sign: '+' } : undefined,
        data.send ? { value: data.send, sign: '-' } : undefined,
      ].filter((entry): entry is NonNullable<typeof entry> => !!entry);
      leading = tokenVisual(entries[0]?.value.token, colors);
      title = earnLabel(data.label);
      amounts = entries.map((entry) =>
        balanceAmount(
          `${entry.sign}${entry.value.amount}`,
          entry.value.token.symbol,
        ),
      );
      break;
    }
    default:
      leading = {
        kind: 'icon',
        name: 'Document2Outline',
        tintColor: colors.iconSubdued,
        backgroundColor: colors.iconBackground,
      };
      title = translate(ETranslations.transaction__contract_interaction);
  }
  const displayTitle = truncateNativeListText(title);
  if (!amounts.length) {
    // The iOS activity template truncates the title when it has no amounts;
    // the identity template lays out the same geometry without them.
    return {
      type: 'identity',
      key,
      leading,
      title: displayTitle,
      collapseEmptyTrailing: true,
      pressDisabled: true,
      style: {
        horizontalPadding: CARD_PADDING,
        verticalPadding: CARD_PADDING,
        leadingGap: 12,
        container: { height: CARD_BODY_HEIGHT },
        title: {
          fontSize: 16,
          lineHeight: 24,
          fontWeight: 'medium',
          color: colors.text,
        },
      },
    };
  }
  return {
    type: 'activity',
    key,
    leading,
    secondaryLeading,
    title: displayTitle,
    amounts: stackedAmounts(amounts),
    presentation: 'stacked',
    pressDisabled: true,
    separator: false,
    style: {
      horizontalPadding: CARD_PADDING,
      verticalPadding: CARD_PADDING,
      leadingGap: 12,
      lineGap: 0,
      container: { height: CARD_BODY_HEIGHT },
      title: {
        fontSize: 16,
        lineHeight: 24,
        fontWeight: 'medium',
        lines: 1,
        color: colors.text,
      },
      primaryAmount: { fontSize: 16, lineHeight: 24, fontWeight: 'medium' },
      secondaryAmount: { fontSize: 14, lineHeight: 20 },
    },
  };
}

export function getSignedTransactionKey(item: ISignedTransaction) {
  // Lightning / Sui transactions have no hash.
  return item.hash || String(item.createdAt);
}

export function buildSignedTransactionRows(
  sections: ISignatureSection<ISignedTransaction>[],
  context: ITransactionContext,
) {
  const { colors, translate } = context;
  return buildSectionedRows(
    sections,
    colors,
    getSignedTransactionKey,
    (item, key, sectionKey) =>
      card(key, sectionKey, [
        cardHeader({
          key: `${key}:header`,
          title: `${formatRecordTime(item.createdAt)} • ${item.title}`,
          colors,
          trailing: item.vaultSettings?.hideBlockExplorer
            ? undefined
            : [
                headerIcon(
                  item.hash ? 'OpenOutline' : 'GlobusOutline',
                  SIGNATURE_ROW_ACTION.explorer,
                  'setting-on-press-icon-btn',
                  translate(
                    item.hash
                      ? ETranslations.settings_view_transaction_in_explorer
                      : ETranslations.settings_view_address_in_explorer,
                  ),
                  colors,
                ),
              ],
        }),
        transactionBody(item, `${key}:body`, context),
        cardFooter({
          key: `${key}:footer`,
          network: item.network,
          address: item.address,
          colors,
          backgroundColor: colors.footerBackground,
        }),
      ]),
  );
}

// ---------------------------------------------------------------------------
// Signed messages

export function getSignedMessagePreview(item: ISignedMessage): {
  body: string;
  primaryType?: string;
} {
  const source = item.signingContext?.signedPayload ?? item.message;
  const body = truncateNativeListText(source);
  if (item.contentType !== 'json') return { body };

  const showPrimaryType =
    isEvmTypedDataRecord(item) ||
    (item.network?.impl === IMPL_EVM && item.signingContext === undefined);
  if (source.length > MAX_NATIVE_LIST_TEXT_LENGTH) {
    const primaryType = showPrimaryType
      ? scanSignedJsonPrimaryType(source)
      : undefined;
    return primaryType ? { body, primaryType } : { body };
  }

  const preview = formatSignedJsonPreview(source, MAX_NATIVE_LIST_TEXT_LENGTH);
  return showPrimaryType && preview ? preview : { body: preview?.body ?? body };
}

export function getSignedMessageKey(item: ISignedMessage) {
  return `${item.createdAt}:${item.address}`;
}

export function buildSignedMessageRows(
  sections: ISignatureSection<ISignedMessage>[],
  { colors, translate }: IBuildContext,
) {
  return buildSectionedRows(
    sections,
    colors,
    getSignedMessageKey,
    (item, key, sectionKey) => {
      // An empty title and time leave only the body, which keeps the
      // message's own line breaks (pretty-printed JSON).
      const { body: preview, primaryType } = getSignedMessagePreview(item);
      const body: MessageRow = {
        type: 'message',
        key: `${key}:body`,
        title: '',
        time: '',
        body: preview,
        bodyLines: 3,
        // Opens the full content; the card shows only the first lines.
        accessibilityLabel: preview.trim()
          ? preview
          : truncateNativeListText(item.title),
        style: {
          // The TextArea adds its own inset inside the 12-point block.
          horizontalPadding: CARD_PADDING * 2,
          verticalPadding: 14,
          container: {
            height: SIGN_TEXT_BODY_HEIGHT,
            contentVerticalAlignment: 'top',
          },
          body: { fontSize: 16, lineHeight: 19, color: colors.text },
        },
      };
      return card(key, sectionKey, [
        cardHeader({
          key: `${key}:header`,
          title: `${formatRecordTime(item.createdAt)} • ${item.title}`,
          colors,
          trailing: [
            headerIcon(
              'Copy3Outline',
              SIGNATURE_ROW_ACTION.copy,
              'setting-result-icon-btn',
              translate(ETranslations.global_copy),
              colors,
            ),
          ],
        }),
        body,
        cardFooter({
          key: `${key}:footer`,
          network: item.network,
          address: item.address,
          colors,
          trailing: primaryType
            ? [
                {
                  kind: 'badge',
                  text: truncateNativeListText(primaryType),
                  textColor: colors.badgeInfoText,
                  backgroundColor: colors.badgeInfoBackground,
                },
              ]
            : undefined,
        }),
      ]);
    },
  );
}

// ---------------------------------------------------------------------------
// Connected sites

export function getConnectedSiteTitle(url: string) {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

export function getConnectedSiteKey(item: IConnectedSite) {
  return `${item.url}${item.createdAt}`;
}

function footerLine(index: number, count: number): IFooterLine {
  if (count === 1) return 'single';
  if (index === 0) return 'first';
  return index === count - 1 ? 'last' : 'middle';
}

export function buildConnectedSiteRows(
  sections: ISignatureSection<IConnectedSite>[],
  { colors }: Pick<IBuildContext, 'colors'>,
) {
  return buildSectionedRows(
    sections,
    colors,
    getConnectedSiteKey,
    (item, key, sectionKey) => {
      const networks = new Map(
        (item.networks ?? []).map((network) => [network.id, network]),
      );
      const site: IdentityRow = {
        type: 'identity',
        key: `${key}:body`,
        // A token visual keeps the bare globe when the logo fails to load.
        leading: {
          kind: 'token',
          ...(item.logo
            ? { image: { uri: item.logo, width: 40, height: 40 } }
            : {}),
          shape: 'circle',
          fallbackIcon: {
            name: 'GlobusOutline',
            tintColor: colors.iconSubdued,
            size: 40,
            backgroundColor: '#00000000',
          },
        },
        title: truncateNativeListText(getConnectedSiteTitle(item.url)),
        collapseEmptyTrailing: true,
        pressDisabled: true,
        style: {
          horizontalPadding: CARD_PADDING,
          verticalPadding: CARD_PADDING,
          leadingGap: 12,
          container: { height: 64 },
          title: {
            fontSize: 16,
            lineHeight: 24,
            fontWeight: 'medium',
            color: colors.text,
          },
        },
      };
      return card(key, sectionKey, [
        cardHeader({
          key: `${key}:header`,
          title: formatRecordTime(item.createdAt),
          colors,
        }),
        site,
        ...item.networkIds.map((networkId, index) =>
          cardFooter({
            key: `${key}:network:${index}`,
            network: networks.get(networkId),
            address: item.addresses[index] ?? '',
            colors,
            backgroundColor: colors.footerBackground,
            line: footerLine(index, item.networkIds.length),
          }),
        ),
      ]);
    },
  );
}
