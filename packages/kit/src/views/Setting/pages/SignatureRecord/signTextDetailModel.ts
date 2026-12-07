import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

export type ISignTextValueKind =
  | 'address'
  | 'unlimited'
  | 'number'
  | 'text'
  | 'empty';

export type ISignTextNode =
  | { type: 'value'; key: string; value: string; kind: ISignTextValueKind }
  | { type: 'group'; key: string; children: ISignTextNode[] };

export type ISignTextRawLine = { indent: number; text: string };

export type ISignTextDetail =
  | { kind: 'text'; text: string }
  | {
      kind: 'json';
      primaryType?: string;
      overview: ISignTextNode[];
      raw: string;
      rawLines: ISignTextRawLine[];
    };

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const INTEGER_PATTERN = /^\d+$/;
// Max uint160 (Permit2) and max uint256: the amounts dApps use for "no limit".
const UNLIMITED_VALUES = new Set([
  '1461501637330902918203684832716283019655932542975',
  '115792089237316195423570985008687907853269984665640564039457584007913129639935',
]);
// EIP-712 type definitions describe the payload; the overview shows the payload.
const HIDDEN_TYPED_DATA_KEYS = new Set(['types', 'primaryType']);

function valueKind(value: string): ISignTextValueKind {
  if (!value) return 'empty';
  if (ADDRESS_PATTERN.test(value)) return 'address';
  if (UNLIMITED_VALUES.has(value)) return 'unlimited';
  if (INTEGER_PATTERN.test(value)) return 'number';
  return 'text';
}

function toNodes(value: unknown): ISignTextNode[] {
  if (Array.isArray(value)) {
    return value.map((item, index) => toNode(String(index), item));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).map(([k, v]) =>
      toNode(k, v),
    );
  }
  return [];
}

function toNode(key: string, value: unknown): ISignTextNode {
  if (value && typeof value === 'object') {
    return { type: 'group', key, children: toNodes(value) };
  }
  const text = value === null || value === undefined ? '' : String(value);
  return { type: 'value', key, value: text, kind: valueKind(text) };
}

/** Splits pretty JSON into lines with their indent depth, for hanging indents. */
export function toRawLines(raw: string): ISignTextRawLine[] {
  return raw.split('\n').map((line) => {
    const text = line.trimStart();
    return { indent: (line.length - text.length) / 2, text };
  });
}

export function buildSignTextDetail(item: ISignedMessage): ISignTextDetail {
  if (item.contentType !== 'json') return { kind: 'text', text: item.message };
  let parsed: unknown;
  try {
    parsed = JSON.parse(item.message);
  } catch {
    return { kind: 'text', text: item.message };
  }
  if (!parsed || typeof parsed !== 'object')
    return { kind: 'text', text: item.message };
  const raw = JSON.stringify(parsed, null, 2);
  const record = parsed as Record<string, unknown>;
  const isTypedData =
    !Array.isArray(parsed) &&
    record.message !== undefined &&
    typeof record.message === 'object';
  // Typed data shows the domain first, then the signed message.
  const overview = isTypedData
    ? (['domain', 'message'] as const)
        .filter((key) => record[key] && typeof record[key] === 'object')
        .map(
          (key): ISignTextNode => ({
            type: 'group',
            key,
            children: toNodes(record[key]),
          }),
        )
    : toNodes(parsed).filter(
        (node) =>
          !(node.type === 'value' && HIDDEN_TYPED_DATA_KEYS.has(node.key)),
      );
  return {
    kind: 'json',
    primaryType:
      typeof record.primaryType === 'string' && record.primaryType
        ? record.primaryType
        : undefined,
    overview,
    raw,
    rawLines: toRawLines(raw),
  };
}
