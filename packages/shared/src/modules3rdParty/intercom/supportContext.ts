import type { IKeyOfIcons } from '@onekeyhq/components';

import { ETranslations } from '../../locale';

import { INTERCOM_MESSAGE_MAX_LENGTH } from './messengerModels';

import type { IIntercomPart } from './messengerTypes';

// What a page hands to support when the user opens it from there. The user sees
// it on a card and decides whether it is sent; it goes out as plain text.
//
// To connect a page:
//   showIntercom({
//     context: {
//       key: `buy:${order.id}`,
//       title: 'buyOrder',
//       description: '$100 → 0.03 ETH',
//       fields: [{ name: 'orderId', value: order.id }],
//     },
//   });
// - Title or field missing? Add an entry to SUPPORT_TITLES or SUPPORT_FIELDS and
//   its label to onekey-i18n. Nothing else knows the names.
// - Status and error texts in the user's language; the raw value of an API goes
//   into `statusCode`.
// - Never pass private keys, recovery phrases, passwords, tokens, signatures or
//   unsigned transactions. `clean` below only catches what slips through.
type IName = {
  // What support reads. Never change one: sent messages are read back by it.
  wire: string;
  label: ETranslations;
};
type ITitle = IName & { icon: IKeyOfIcons };
type IField = Omit<IName, 'label'> & {
  // None: the user reads the name that support reads.
  label?: ETranslations;
  // Holds a transaction hash, the only place a 64-digit hex value may appear:
  // anywhere else it could be a private key.
  hash?: boolean;
};
const registry =
  <N extends ITitle | IField>() =>
  <T extends string>(names: Record<T, N>) =>
    names;

export const SUPPORT_TITLES = registry<ITitle>()({
  buyOrder: {
    wire: 'Buy order',
    label: ETranslations.support_context_buy_order__title,
    icon: 'CurrencyDollarOutline',
  },
  // Not from a page: tells where uploaded logs are (supportLogUpload).
  logs: {
    wire: 'Diagnostic logs',
    label: ETranslations.support_diagnostic_logs__action,
    icon: 'CodeLinesOutline',
  },
});

export const SUPPORT_FIELDS = registry<IField>()({
  // In words the user knows. The value of the API goes into `statusCode`.
  status: { wire: 'Status', label: ETranslations.global_status },
  statusCode: {
    wire: 'Status code',
    label: ETranslations.support_context_status_code__title,
  },
  orderId: { wire: 'Order ID', label: ETranslations.buy_order_id__title },
  provider: {
    wire: 'Provider',
    label: ETranslations.swap_history_detail_provider,
  },
  createdAt: {
    wire: 'Created',
    label: ETranslations.export_history_created__title,
  },
  txHash: {
    wire: 'Transaction hash',
    label: ETranslations.global_transaction_id,
    hash: true,
  },
  instanceId: { wire: 'Instance ID' },
  uploadedAt: { wire: 'Uploaded' },
  // Always added, see buildSupportContext.
  app: {
    wire: 'App version',
    label: ETranslations.support_context_app_version__title,
  },
});

type ISupportTitleName = keyof typeof SUPPORT_TITLES;
type ISupportFieldName = keyof typeof SUPPORT_FIELDS;

export type ISupportContextInput = {
  // The same for the same thing, say `buy:<order id>`. Never sent.
  key: string;
  title: Exclude<ISupportTitleName, 'logs'>;
  // The headline: a few words that tell this one from others, cut at 120
  // characters. A long text, say an error, belongs in a field.
  description?: string;
  // In the order they matter to support. One without a value is left out.
  fields: {
    name: Exclude<ISupportFieldName, 'app'>;
    value?: string | number | null;
  }[];
};

export type ISupportContext = {
  title: ISupportTitleName;
  description?: string;
  fields: { name: ISupportFieldName; value: string }[];
};

const PREFIX = '[OneKey] ';
const MAX_DESCRIPTION = 120;
const MAX_VALUE = 500;
const MAX_FIELDS = 30;

// The last line of defense: pages must not pass key material at all.
const PRIVATE_HEX = /(?:0x)?[0-9a-fA-F]{64}/g;
const SECRETS = [
  // WIF and extended private keys
  /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g,
  /\b[xyzXYZ]prv[1-9A-HJ-NP-Za-km-z]{107,108}\b/g,
  // A recovery phrase
  /(?:\b[a-z]{3,8}\b[\s,]+){11,}\b[a-z]{3,8}\b/g,
  // Tokens
  /(?:Bearer|token[=:]?)\s*[A-Za-z0-9_.\-+/=]{20,}/gi,
  /eyJ[A-Za-z0-9+/=_.-]{40,}/g,
];

function clean(value: unknown, maxLength: number, isHash = false) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  // A no-break space stays: it does not end a line.
  let text = String(value)
    .replace(/[^\S\u00A0]+/g, ' ')
    .trim();
  for (const pattern of isHash ? SECRETS : [PRIVATE_HEX, ...SECRETS])
    text = text.replace(pattern, '[REDACTED]');
  if (text.length <= maxLength) return text;
  // Not through the middle of an emoji: half of one is no valid text.
  return `${text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

// Everything that changes a value happens here, before the card shows it, so
// what the user reads is what goes out.
export function buildSupportContext(
  input: ISupportContextInput,
  app: string,
): ISupportContext {
  const build = (maxLength: number): ISupportContext => ({
    title: input.title,
    description: clean(input.description, MAX_DESCRIPTION) || undefined,
    fields: [
      ...input.fields
        .map(({ name, value }) => ({
          name,
          value: clean(value, maxLength, SUPPORT_FIELDS[name].hash),
        }))
        .filter((field) => field.value)
        .slice(0, MAX_FIELDS - 1),
      { name: 'app', value: clean(app, maxLength) },
    ],
  });
  // A message too long as a whole shortens its longest values first and keeps
  // every field. 30 of them fit at 300, far more than a hash needs.
  let maxLength = MAX_VALUE;
  let context = build(maxLength);
  while (supportContextToText(context).length > INTERCOM_MESSAGE_MAX_LENGTH) {
    maxLength -= 50;
    context = build(maxLength);
  }
  return context;
}

export function supportContextToText(context: ISupportContext) {
  return [
    `${PREFIX}${SUPPORT_TITLES[context.title].wire}`,
    ...(context.description ? [context.description] : []),
    '',
    ...context.fields.map(
      ({ name, value }) => `${SUPPORT_FIELDS[name].wire}: ${value}`,
    ),
  ].join('\n');
}

const byWire = <T extends string>(names: Record<T, { wire: string }>) =>
  new Map((Object.keys(names) as T[]).map((name) => [names[name].wire, name]));
const titleByWire = byWire(SUPPORT_TITLES);
const fieldByWire = byWire(SUPPORT_FIELDS);

function parseField(line: string) {
  const end = line.indexOf(': ');
  const name = end > 0 ? fieldByWire.get(line.slice(0, end)) : undefined;
  return name ? { name, value: line.slice(end + 2) } : undefined;
}

// Reads a sent message back. The blank line tells a headline that looks like a
// field; the server may drop it, so nothing else depends on it. Anything that
// does not match line by line stays an ordinary message.
export function parseSupportContext(text: string): ISupportContext | undefined {
  if (!text.startsWith(PREFIX)) return undefined;
  const lines = text.split('\n').map((line) => line.trim());
  const [first, ...rest] = lines.filter(Boolean);
  const title = titleByWire.get(first.slice(PREFIX.length));
  if (!title || !rest.length) return undefined;
  const hasHeadline = !!lines[1] && lines[2] === '' && rest.length > 1;
  const description =
    hasHeadline || !parseField(rest[0]) ? rest.shift() : undefined;
  const fields = rest.flatMap((line) => parseField(line) ?? []);
  return fields.length && fields.length === rest.length
    ? { title, description, fields }
    : undefined;
}

// The user's own message: this text, alone or followed by images.
export function parseSupportContextPart(part: IIntercomPart) {
  const [first, ...rest] = part.blocks;
  if (part.isAdmin || !first || rest.some((block) => block.type !== 'image'))
    return undefined;
  return parseSupportContext(first.text ?? '');
}
