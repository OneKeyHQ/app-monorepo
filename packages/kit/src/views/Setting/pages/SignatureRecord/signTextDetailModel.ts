import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { applyEdits, format, parseTree } from './signedJsonParser';

import type { Node, ParseError } from 'jsonc-parser';

export type ISignTextValueKind =
  | 'address'
  | 'unlimited'
  | 'number'
  | 'text'
  | 'empty';

export type ISignTextNode =
  | { type: 'value'; key: string; value: string; kind: ISignTextValueKind }
  | { type: 'group'; key: string; children: ISignTextNode[] };

export type ISignTextDetail =
  | { kind: 'text'; text: string }
  | {
      kind: 'json';
      primaryType?: string;
      overview: ISignTextNode[];
      raw: string;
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

function valueKind(value: string, isNumber: boolean): ISignTextValueKind {
  if (!value) return 'empty';
  if (ADDRESS_PATTERN.test(value)) return 'address';
  if (UNLIMITED_VALUES.has(value)) return 'unlimited';
  if (isNumber || INTEGER_PATTERN.test(value)) return 'number';
  return 'text';
}

function parseSignedJson(source: string): Node | undefined {
  const errors: ParseError[] = [];
  const root = parseTree(source, errors, { disallowComments: true });
  return errors.length === 0 ? root : undefined;
}

function isContainer(node: Node): boolean {
  return node.type === 'object' || node.type === 'array';
}

function objectProperties(node: Node): Map<string, Node> {
  // Match JSON.parse's last-value behavior for repeated object keys.
  const properties = new Map<string, Node>();
  for (const property of node.children ?? []) {
    const [key, value] = property.children ?? [];
    if (key && value) properties.set(String(key.value), value);
  }
  return properties;
}

function toNode(key: string, node: Node, source: string): ISignTextNode {
  if (isContainer(node)) {
    return { type: 'group', key, children: toNodes(node, source) };
  }
  // The parsed numeric value can already be rounded or overflowed.
  const isNumber = node.type === 'number';
  let text = '';
  if (isNumber) text = source.slice(node.offset, node.offset + node.length);
  else if (node.type !== 'null') text = String(node.value);
  return { type: 'value', key, value: text, kind: valueKind(text, isNumber) };
}

function toNodes(node: Node, source: string): ISignTextNode[] {
  if (node.type === 'array') {
    return (node.children ?? []).map((item, index) =>
      toNode(String(index), item, source),
    );
  }
  return Array.from(objectProperties(node), ([key, value]) =>
    toNode(key, value, source),
  );
}

export function getSignedMessageDisplayText(item: ISignedMessage) {
  const { message } = item;
  if (item.contentType !== 'json') return message;
  try {
    // Only validate here. The formatter edits whitespace in the source.
    JSON.parse(message);
    return applyEdits(
      message,
      format(message, undefined, { insertSpaces: true, tabSize: 2 }),
    );
  } catch {
    return message;
  }
}

export function buildSignTextDetail(item: ISignedMessage): ISignTextDetail {
  const raw = item.message;
  const fallback = { kind: 'text', text: raw } as const;
  if (item.contentType !== 'json') return fallback;
  try {
    const root = parseSignedJson(raw);
    if (!root || !isContainer(root)) return fallback;
    const properties = root.type === 'object' ? objectProperties(root) : null;
    const message = properties?.get('message');
    const primaryType = properties?.get('primaryType');
    // Typed data shows the domain first, then the signed message.
    const overview =
      properties && message && isContainer(message)
        ? (['domain', 'message'] as const).flatMap((key) => {
            const value = properties.get(key);
            return value && isContainer(value) ? [toNode(key, value, raw)] : [];
          })
        : toNodes(root, raw).filter(
            (node) =>
              !(node.type === 'value' && HIDDEN_TYPED_DATA_KEYS.has(node.key)),
          );
    return {
      kind: 'json',
      primaryType:
        primaryType?.type === 'string'
          ? String(primaryType.value) || undefined
          : undefined,
      overview,
      raw,
    };
  } catch {
    return fallback;
  }
}
