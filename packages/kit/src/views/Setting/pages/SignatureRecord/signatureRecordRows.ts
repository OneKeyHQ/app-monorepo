import { formatHistoryNumber } from '@onekeyhq/kit/src/views/Home/components/HomeHistoryListView/historyActivityRows';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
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

import type {
  ActionRow,
  ActivityAmount,
  IdentityRow,
  LeadingVisual,
  MessageRow,
  RowModel,
  SectionHeaderRow,
  SystemRow,
  TrailingAccessory,
} from '@onekeyfe/react-native-native-list';

// Matches the NativeList per-text limit; longer strings fail validation.
const MAX_TEXT_LENGTH = 4096;
const CARD_GAP = 12;
const CARD_PADDING = 12;
const FOOTER_AVATAR_SIZE = 16;

export const SIGNATURE_ROW_ACTION = {
  explorer: 'explorer',
  copy: 'copy',
} as const;

export type ISignatureRowColors = {
  card: string;
  text: string;
  textSubdued: string;
  iconSubdued: string;
  iconBackground: string;
};

export type ISignatureSection<T> = { title: string; data: T[] };

type ITranslate = (id: ETranslations) => string;

type IBuildContext = {
  colors: ISignatureRowColors;
  translate: ITranslate;
};

function truncateText(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) return text;
  let end = MAX_TEXT_LENGTH;
  // NativeList counts UTF-16 code units; avoid cutting a surrogate pair.
  if (/^[\uD800-\uDBFF]$/.test(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

function formatRecordTime(createdAt: number) {
  return formatTime(new Date(createdAt), { hideSeconds: true });
}

function tokenVisual(token?: IBaseToken): LeadingVisual {
  return {
    kind: 'token',
    ...(token?.logoURI
      ? { image: { uri: token.logoURI, width: 40, height: 40 } }
      : {}),
    shape: 'circle',
    fallbackIcon: { name: 'CryptoCoinOutline' },
  };
}

function networkVisual(logoURI?: string): LeadingVisual {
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
    fallbackIcon: { name: 'GlobusOutline' },
  };
}

type IAmountText = Pick<ActivityAmount, 'text' | 'textSegments'>;

function balanceAmount(value: string, symbol: string): IAmountText {
  return formatHistoryNumber(value, {
    balance: true,
    symbol: symbol.toUpperCase(),
    signs: true,
  });
}

function amountsTrailing(
  amounts: IAmountText[],
): TrailingAccessory[] | undefined {
  const [primary, secondary] = amounts;
  if (!primary) return undefined;
  if (!secondary)
    return [
      {
        kind: 'value',
        text: primary.text,
        textSegments: primary.textSegments,
      },
    ];
  return [
    {
      kind: 'valuePair',
      primary: primary.text,
      primaryTextSegments: primary.textSegments,
      primaryFontWeight: 'medium',
      secondary: secondary.text,
      secondaryTextSegments: secondary.textSegments,
      secondaryTone: 'secondary',
    },
  ];
}

/** Assigns contiguous group positions and the shared card fill. */
function card(
  groupId: string,
  sectionKey: string,
  rows: RowModel[],
  colors: ISignatureRowColors,
): RowModel[] {
  const positioned = rows.map((row, index) => {
    let groupPosition: RowModel['groupPosition'] = 'middle';
    if (rows.length === 1) groupPosition = 'single';
    else if (index === 0) groupPosition = 'first';
    else if (index === rows.length - 1) groupPosition = 'last';
    return {
      ...row,
      groupId,
      groupPosition,
      sectionKey,
      backgroundColor: colors.card,
    } as RowModel;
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
    title: truncateText(title),
    actionKey: 'header',
    tone: 'neutral',
    pressDisabled: true,
    trailing,
    style: {
      horizontalPadding: CARD_PADDING,
      verticalPadding: 4,
      container: { height: 44 },
      title: { token: '$bodyMd', color: colors.text },
    },
  };
}

function cardFooter({
  key,
  logoURI,
  address,
  colors,
  badge,
  trailing,
}: {
  key: string;
  logoURI?: string;
  address: string;
  colors: ISignatureRowColors;
  badge?: string;
  trailing?: TrailingAccessory[];
}): IdentityRow {
  return {
    type: 'identity',
    key,
    leading: networkVisual(logoURI),
    title: truncateText(accountUtils.shortenAddress({ address }) || address),
    badges: badge
      ? [{ key: 'type', text: truncateText(badge), tone: 'info' }]
      : undefined,
    trailing,
    collapseEmptyTrailing: !trailing?.length,
    pressDisabled: true,
    style: {
      horizontalPadding: CARD_PADDING,
      verticalPadding: 4,
      leadingGap: 8,
      container: { height: 40 },
      image: { width: FOOTER_AVATAR_SIZE, height: FOOTER_AVATAR_SIZE },
      title: {
        token: '$bodySm',
        fontWeight: 'medium',
        color: colors.textSubdued,
      },
    },
  };
}

function sectionHeader(sectionKey: string, title: string): SectionHeaderRow {
  return {
    type: 'sectionHeader',
    key: sectionKey,
    sectionKey,
    title: truncateText(title),
    pressDisabled: true,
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
    rows.push(sectionHeader(sectionKey, section.title));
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

function transactionBody(
  item: ISignedTransaction,
  key: string,
  {
    translate,
    colors,
    earnLabel,
  }: IBuildContext & { earnLabel: (label: EEarnLabels) => string },
): IdentityRow {
  const { data } = item;
  let leading: LeadingVisual;
  let title: string;
  let amounts: IAmountText[] = [];
  switch (data.type) {
    case ETransactionType.SEND:
      leading = tokenVisual(data.token);
      title = translate(ETranslations.global_send);
      amounts = [balanceAmount(`-${data.amount}`, data.token.symbol)];
      break;
    case ETransactionType.APPROVE:
      leading = tokenVisual(data.token);
      title = translate(ETranslations.global_approve);
      amounts = [
        data.isUnlimited
          ? {
              text: translate(
                ETranslations.swap_page_provider_approve_amount_un_limit,
              ),
            }
          : balanceAmount(`-${data.amount}`, data.token.symbol),
      ];
      break;
    case ETransactionType.SWAP:
      leading =
        data.fromToken.logoURI && data.toToken.logoURI
          ? {
              kind: 'stackedImages',
              images: [
                { uri: data.fromToken.logoURI, width: 40, height: 40 },
                { uri: data.toToken.logoURI, width: 40, height: 40 },
              ],
            }
          : tokenVisual(data.toToken);
      title = translate(ETranslations.global_swap);
      amounts = [
        balanceAmount(`+${data.toAmount}`, data.toToken.symbol),
        balanceAmount(`-${data.fromAmount}`, data.fromToken.symbol),
      ];
      break;
    case ETransactionType.EARN: {
      const entries = [
        data.receive ? { value: data.receive, sign: '+' } : undefined,
        data.send ? { value: data.send, sign: '-' } : undefined,
      ].filter((entry): entry is NonNullable<typeof entry> => !!entry);
      leading = tokenVisual(entries[0]?.value.token);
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
  const trailing = amountsTrailing(amounts);
  return {
    type: 'identity',
    key,
    leading,
    title: truncateText(title),
    trailing,
    collapseEmptyTrailing: !trailing,
    pressDisabled: true,
    separator: true,
    style: {
      horizontalPadding: CARD_PADDING,
      verticalPadding: CARD_PADDING,
      leadingGap: 12,
      container: { height: 64 },
      title: { token: '$bodyLg', fontWeight: 'medium', color: colors.text },
    },
  };
}

export function getSignedTransactionKey(item: ISignedTransaction) {
  // Lightning / Sui transactions have no hash.
  return item.hash || String(item.createdAt);
}

export function buildSignedTransactionRows(
  sections: ISignatureSection<ISignedTransaction>[],
  context: IBuildContext & { earnLabel: (label: EEarnLabels) => string },
) {
  const { colors, translate } = context;
  return buildSectionedRows(
    sections,
    getSignedTransactionKey,
    (item, key, sectionKey) =>
      card(
        key,
        sectionKey,
        [
          cardHeader({
            key: `${key}:header`,
            title: `${formatRecordTime(item.createdAt)} • ${item.title}`,
            colors,
            trailing: item.vaultSettings?.hideBlockExplorer
              ? undefined
              : [
                  {
                    kind: 'icon',
                    name: item.hash ? 'OpenOutline' : 'GlobusOutline',
                    buttonStyle: 'tertiary',
                    tintColor: colors.iconSubdued,
                    actionKey: SIGNATURE_ROW_ACTION.explorer,
                    testID: 'setting-on-press-icon-btn',
                    accessibilityLabel: translate(
                      item.hash
                        ? ETranslations.settings_view_transaction_in_explorer
                        : ETranslations.settings_view_address_in_explorer,
                    ),
                  },
                ],
          }),
          transactionBody(item, `${key}:body`, context),
          cardFooter({
            key: `${key}:footer`,
            logoURI: item.network?.logoURI,
            address: item.address,
            colors,
          }),
        ],
        colors,
      ),
  );
}

// ---------------------------------------------------------------------------
// Signed messages

export function getSignedMessageDisplayText(item: ISignedMessage) {
  if (item.contentType !== 'json') return item.message;
  try {
    // Compact JSON fits more of the payload into the clamped preview.
    return JSON.stringify(JSON.parse(item.message));
  } catch {
    return item.message;
  }
}

export function getSignedMessagePrimaryType(item: ISignedMessage) {
  if (item.network?.impl !== IMPL_EVM || item.contentType !== 'json')
    return undefined;
  try {
    const parsed = JSON.parse(item.message) as { primaryType?: unknown };
    return typeof parsed.primaryType === 'string' && parsed.primaryType
      ? parsed.primaryType
      : undefined;
  } catch {
    return undefined;
  }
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
    getSignedMessageKey,
    (item, key, sectionKey) => {
      const body: MessageRow = {
        type: 'message',
        key: `${key}:body`,
        title: truncateText(item.title),
        time: formatRecordTime(item.createdAt),
        body: truncateText(getSignedMessageDisplayText(item)),
        bodyLines: 3,
        pressDisabled: true,
        separator: true,
        style: {
          horizontalPadding: CARD_PADDING,
          verticalPadding: CARD_PADDING,
          title: { token: '$bodyMd', color: colors.text },
          time: { token: '$bodyMd', color: colors.textSubdued },
          body: { token: '$bodyMd', color: colors.text },
        },
      };
      return card(
        key,
        sectionKey,
        [
          body,
          cardFooter({
            key: `${key}:footer`,
            logoURI: item.network?.logoURI,
            address: item.address,
            badge: getSignedMessagePrimaryType(item),
            colors,
            trailing: [
              {
                kind: 'icon',
                name: 'Copy3Outline',
                buttonStyle: 'tertiary',
                tintColor: colors.iconSubdued,
                actionKey: SIGNATURE_ROW_ACTION.copy,
                testID: 'setting-result-icon-btn',
                accessibilityLabel: translate(ETranslations.global_copy),
              },
            ],
          }),
        ],
        colors,
      );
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

export function buildConnectedSiteRows(
  sections: ISignatureSection<IConnectedSite>[],
  { colors }: Pick<IBuildContext, 'colors'>,
) {
  return buildSectionedRows(
    sections,
    getConnectedSiteKey,
    (item, key, sectionKey) => {
      const logos = new Map(
        (item.networks ?? []).map((network) => [network.id, network.logoURI]),
      );
      const site: IdentityRow = {
        type: 'identity',
        key: `${key}:body`,
        // A token visual keeps the globe fallback when the logo fails to load.
        leading: {
          kind: 'token',
          ...(item.logo
            ? { image: { uri: item.logo, width: 40, height: 40 } }
            : {}),
          shape: 'circle',
          fallbackIcon: {
            name: 'GlobusOutline',
            tintColor: colors.iconSubdued,
            backgroundColor: colors.iconBackground,
          },
        },
        title: truncateText(getConnectedSiteTitle(item.url)),
        collapseEmptyTrailing: true,
        pressDisabled: true,
        separator: true,
        style: {
          horizontalPadding: CARD_PADDING,
          verticalPadding: CARD_PADDING,
          leadingGap: 12,
          container: { height: 64 },
          title: { token: '$bodyLg', fontWeight: 'medium', color: colors.text },
        },
      };
      return card(
        key,
        sectionKey,
        [
          cardHeader({
            key: `${key}:header`,
            title: formatRecordTime(item.createdAt),
            colors,
          }),
          site,
          ...item.networkIds.map((networkId, index) =>
            cardFooter({
              key: `${key}:network:${index}`,
              logoURI: logos.get(networkId),
              address: item.addresses[index] ?? '',
              colors,
            }),
          ),
        ],
        colors,
      );
    },
  );
}
