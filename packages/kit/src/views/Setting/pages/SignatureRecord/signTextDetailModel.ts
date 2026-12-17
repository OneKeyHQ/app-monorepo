import { IMPL_CFX, IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { applyEdits, format, parseTree, visit } from './signedJsonParser';

import type { Node, ParseError } from 'jsonc-parser';

export type ISignTextValueKind = 'address' | 'number' | 'text' | 'empty';

export type ISignTextNode =
  | {
      type: 'value';
      key: string;
      value: string;
      kind: ISignTextValueKind;
    }
  | {
      type: 'group';
      key: string;
      children: ISignTextNode[];
    };

export type ISignTextDetail =
  | { kind: 'text'; text: string; raw?: string }
  | {
      kind: 'json';
      overview: ISignTextNode[];
      raw: string;
    };

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const INTEGER_PATTERN = /^\d+$/;
const MAX_SIGNED_JSON_LENGTH = 64 * 1024;
const MAX_PREVIEW_TREE_DEPTH = 16;
const DETAIL_SCAN_LIMITS = { maxDepth: 16, maxEntries: 512 };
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

// Count property names and values, including containers, before building an AST.
function scanSignedJson(
  source: string,
  { maxDepth, maxEntries }: { maxDepth: number; maxEntries: number },
): { primaryType?: string } | undefined {
  if (source.length > MAX_SIGNED_JSON_LENGTH) return undefined;

  let entries = 0;
  let depth = 0;
  let isPrimaryType = false;
  let primaryType: string | undefined;
  const stop = Symbol('invalid or oversized signed JSON');
  const countEntry = () => {
    entries += 1;
    if (entries > maxEntries) throw stop;
  };
  const beginContainer = () => {
    countEntry();
    if (depth === 1 && isPrimaryType) primaryType = undefined;
    depth += 1;
    if (depth > maxDepth) throw stop;
  };
  const endContainer = () => {
    depth -= 1;
  };

  try {
    visit(
      source,
      {
        onObjectBegin: beginContainer,
        onArrayBegin: beginContainer,
        onObjectEnd: endContainer,
        onArrayEnd: endContainer,
        onObjectProperty: (key) => {
          countEntry();
          if (depth === 1) isPrimaryType = key === 'primaryType';
        },
        onLiteralValue: (value: unknown) => {
          countEntry();
          if (depth === 1 && isPrimaryType) {
            primaryType =
              typeof value === 'string' && value ? value : undefined;
          }
        },
        onError: () => {
          throw stop;
        },
      },
      { disallowComments: true },
    );
    return { primaryType };
  } catch (error) {
    if (error !== stop) throw error;
    return undefined;
  }
}

export function scanSignedJsonPrimaryType(source: string): string | undefined {
  return scanSignedJson(source, { maxDepth: 32, maxEntries: 4096 })
    ?.primaryType;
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

function toNode(key: string, node: Node, source: string): ISignTextNode {
  if (isContainer(node)) {
    return { type: 'group', key, children: toNodes(node, source) };
  }
  // Keep literal precision, including exponent notation and negative zero.
  const isNumber = node.type === 'number';
  let value = '';
  if (isNumber) value = source.slice(node.offset, node.offset + node.length);
  else if (node.type !== 'null') value = String(node.value);
  return { type: 'value', key, value, kind: valueKind(value, isNumber) };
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
    if (!scanSignedJson(raw, DETAIL_SCAN_LIMITS)) return fallback;
    // History lacks the signing method. Keep EVM and Conflux requests
    // intact without offering copy actions for individual JSON addresses.
    const impl = networkUtils.getNetworkImpl({ networkId: item.networkId });
    if (impl === IMPL_EVM || impl === IMPL_CFX) {
      const preview = formatSignedJsonPreview(raw, MAX_SIGNED_JSON_LENGTH);
      return preview ? { kind: 'text', text: preview.body, raw } : fallback;
    }
    const root = parseSignedJson(raw);
    if (!root || !isContainer(root)) return fallback;
    return { kind: 'json', overview: toNodes(root, raw), raw };
  } catch {
    return fallback;
  }
}
