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
const UINT160_MAX = '1461501637330902918203684832716283019655932542975';
const UINT256_MAX =
  '115792089237316195423570985008687907853269984665640564039457584007913129639935';
const MAX_PREVIEW_TREE_DEPTH = 16;

const ERC2612_FIELDS = [
  ['owner', 'address'],
  ['spender', 'address'],
  ['value', 'uint256'],
  ['nonce', 'uint256'],
  ['deadline', 'uint256'],
] as const;
const PERMIT_DETAILS_FIELDS = [
  ['token', 'address'],
  ['amount', 'uint160'],
  ['expiration', 'uint48'],
  ['nonce', 'uint48'],
] as const;

function valueKind(value: string, isNumber: boolean): ISignTextValueKind {
  if (!value) return 'empty';
  if (ADDRESS_PATTERN.test(value)) return 'address';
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

function objectFields(node?: Node) {
  return node?.type === 'object' ? objectProperties(node) : undefined;
}

function stringValue(node?: Node): string | undefined {
  return node?.type === 'string' && typeof node.value === 'string'
    ? node.value
    : undefined;
}

function isTypeDeclaration(declaration: Node): boolean {
  return (
    declaration.type === 'array' &&
    (declaration.children ?? []).every((node) => {
      const field = objectFields(node);
      return Boolean(
        stringValue(field?.get('name')) && stringValue(field?.get('type')),
      );
    })
  );
}

function matchesFields(
  declaration: Node | undefined,
  fields: ReadonlyArray<readonly [string, string]>,
): boolean {
  return (
    declaration?.type === 'array' &&
    declaration.children?.length === fields.length &&
    fields.every(([name, type], index) => {
      const field = objectFields(declaration.children?.[index]);
      return (
        stringValue(field?.get('name')) === name &&
        stringValue(field?.get('type')) === type
      );
    })
  );
}

// Resolve the allowance path against the declared schema before walking the
// overview. Identity ties the badge to the exact signed field, including when
// another field happens to have the same name or value.
function permitAllowances(
  primaryType: string,
  types: Map<string, Node>,
  message: Node,
): Map<Node, string> {
  const allowances = new Map<Node, string>();
  const fields = objectFields(message);
  if (primaryType === 'Permit') {
    const value = fields?.get('value');
    if (value && matchesFields(types.get('Permit'), ERC2612_FIELDS)) {
      allowances.set(value, UINT256_MAX);
    }
    return allowances;
  }
  const batch = primaryType === 'PermitBatch';
  if (primaryType !== 'PermitSingle' && !batch) return allowances;
  if (
    !matchesFields(types.get(primaryType), [
      ['details', batch ? 'PermitDetails[]' : 'PermitDetails'],
      ['spender', 'address'],
      ['sigDeadline', 'uint256'],
    ]) ||
    !matchesFields(types.get('PermitDetails'), PERMIT_DETAILS_FIELDS)
  ) {
    return allowances;
  }
  const details = fields?.get('details');
  if (!details || details.type !== (batch ? 'array' : 'object')) {
    return allowances;
  }
  const entries = batch ? (details.children ?? []) : [details];
  for (const entry of entries) {
    const amount = objectFields(entry)?.get('amount');
    if (amount) allowances.set(amount, UINT160_MAX);
  }
  return allowances;
}

function toNode(
  key: string,
  node: Node,
  source: string,
  allowances?: Map<Node, string>,
): ISignTextNode {
  if (isContainer(node)) {
    return { type: 'group', key, children: toNodes(node, source, allowances) };
  }
  // The parsed numeric value can already be rounded or overflowed.
  const isNumber = node.type === 'number';
  let text = '';
  if (isNumber) text = source.slice(node.offset, node.offset + node.length);
  else if (node.type !== 'null') text = String(node.value);
  return {
    type: 'value',
    key,
    value: text,
    kind:
      allowances?.get(node) === text ? 'unlimited' : valueKind(text, isNumber),
  };
}

function toNodes(
  node: Node,
  source: string,
  allowances?: Map<Node, string>,
): ISignTextNode[] {
  if (node.type === 'array') {
    return (node.children ?? []).map((item, index) =>
      toNode(String(index), item, source, allowances),
    );
  }
  return Array.from(objectProperties(node), ([key, value]) =>
    toNode(key, value, source, allowances),
  );
}

function fitsPreviewDepth(
  node: Node,
  remaining = MAX_PREVIEW_TREE_DEPTH,
): boolean {
  return (
    !node.children?.length ||
    (remaining > 0 &&
      node.children.every((child) => fitsPreviewDepth(child, remaining - 1)))
  );
}

export function formatSignedJsonPreview(
  source: string,
  maxLength: number,
): { body: string; primaryType?: string } | undefined {
  if (source.length > maxLength) return undefined;
  try {
    const root = parseSignedJson(source);
    if (!root) return undefined;
    const primaryType =
      stringValue(objectFields(root)?.get('primaryType')) || undefined;
    if (!fitsPreviewDepth(root)) return { body: source, primaryType };

    // Apply whitespace edits to the original text to keep exact JSON literals.
    const edits = format(source, undefined, { insertSpaces: true, tabSize: 2 });
    const outputLength = edits.reduce(
      (length, edit) => length + edit.content.length - edit.length,
      source.length,
    );
    return {
      body: outputLength <= maxLength ? applyEdits(source, edits) : source,
      primaryType,
    };
  } catch {
    return undefined;
  }
}

export function buildSignTextDetail(item: ISignedMessage): ISignTextDetail {
  const raw = item.message;
  const fallback = { kind: 'text', text: raw } as const;
  if (item.contentType !== 'json') return fallback;
  try {
    const root = parseSignedJson(raw);
    if (!root || !isContainer(root)) return fallback;
    const properties = objectFields(root);
    const message = properties?.get('message');
    const types = objectFields(properties?.get('types'));
    const primaryType = stringValue(properties?.get('primaryType'));
    if (
      !properties ||
      !message ||
      message.type !== 'object' ||
      !types ||
      !primaryType ||
      !/^[A-Za-z_]\w*$/.test(primaryType) ||
      !types.has(primaryType) ||
      !Array.from(types.values()).every(isTypeDeclaration)
    ) {
      return { kind: 'json', overview: toNodes(root, raw), raw };
    }

    const allowances = permitAllowances(primaryType, types, message);
    const domain = properties.get('domain');
    const overview = [
      ...(domain ? [toNode('domain', domain, raw)] : []),
      toNode('message', message, raw, allowances),
    ];
    for (const [key, value] of properties) {
      if (
        key !== 'domain' &&
        key !== 'message' &&
        key !== 'types' &&
        key !== 'primaryType'
      ) {
        overview.push(toNode(key, value, raw));
      }
    }
    return { kind: 'json', primaryType, overview, raw };
  } catch {
    return fallback;
  }
}
