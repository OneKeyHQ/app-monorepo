import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  isEip712TypedDataMethod,
  readEip712TypeFields,
} from '@onekeyhq/shared/src/utils/eip712Utils';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { applyEdits, format, parseTree, visit } from './signedJsonParser';

import type { Node, ParseError } from 'jsonc-parser';

export type ISignTextValueKind =
  | 'address'
  | 'unlimited'
  | 'number'
  | 'text'
  | 'empty';

export type ISignTextNode =
  | {
      type: 'value';
      key: string;
      value: string;
      kind: ISignTextValueKind;
      undeclared?: true;
    }
  | {
      type: 'group';
      key: string;
      children: ISignTextNode[];
      undeclared?: true;
    };

export type ISignTextDetail =
  | { kind: 'text'; text: string; raw?: string }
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
const MAX_SIGNED_JSON_LENGTH = 64 * 1024;
const MAX_PREVIEW_TREE_DEPTH = 16;
const DETAIL_SCAN_LIMITS = { maxDepth: 16, maxEntries: 512 };
const TYPED_DATA_NAME = /^[A-Za-z_]\w*(?::[A-Za-z_]\w*)*$/;

type ITypeDeclarations = Map<string, Map<string, string>>;

type IDisplayContext = {
  source: string;
  declarations?: ITypeDeclarations;
  allowances?: Map<Node, string>;
};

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

function valueKind(
  value: string,
  isNumber: boolean,
  allowAddress: boolean,
): ISignTextValueKind {
  if (!value) return 'empty';
  if (allowAddress && ADDRESS_PATTERN.test(value)) return 'address';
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

function readDeclarations(types: Map<string, Node>) {
  const declarations: ITypeDeclarations = new Map();
  for (const [typeName, declaration] of types) {
    if (declaration.type !== 'array') return undefined;
    const fields = readEip712TypeFields(
      declaration.children?.map((node) => {
        const field = objectFields(node);
        return {
          name: stringValue(field?.get('name')),
          type: stringValue(field?.get('type')),
        };
      }) ?? [],
    );
    if (!fields) return undefined;
    declarations.set(typeName, fields);
  }
  return declarations;
}

function matchesFields(
  declaration: Map<string, string> | undefined,
  fields: ReadonlyArray<readonly [string, string]>,
): boolean {
  return (
    declaration?.size === fields.length &&
    Array.from(declaration).every(
      ([name, type], index) =>
        name === fields[index]?.[0] && type === fields[index]?.[1],
    )
  );
}

// Resolve the allowance path against the declared schema before walking the
// overview. Identity ties the badge to the exact signed field, including when
// another field happens to have the same name or value.
function permitAllowances(
  primaryType: string,
  types: ITypeDeclarations,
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

function allowanceKind(
  text: string,
  max: string,
): ISignTextValueKind | undefined {
  if (INTEGER_PATTERN.test(text)) {
    return text.replace(/^0+/, '') === max ? 'unlimited' : 'number';
  }
  if (/^0x[\da-f]+$/i.test(text)) {
    const hex = text.slice(2).replace(/^0+/, '');
    const maxDigits = max === UINT160_MAX ? 40 : 64;
    return hex.length === maxDigits && /^f+$/i.test(hex)
      ? 'unlimited'
      : 'number';
  }
  return undefined;
}

function toNode(
  key: string,
  node: Node,
  context: IDisplayContext,
  declaredType?: string,
): ISignTextNode {
  const undeclared =
    context.declarations && !declaredType
      ? { undeclared: true as const }
      : undefined;
  if (isContainer(node)) {
    return {
      type: 'group',
      key,
      children: toNodes(node, context, declaredType),
      ...undeclared,
    };
  }
  // The parsed numeric value can already be rounded or overflowed.
  const isNumber = node.type === 'number';
  let text = '';
  if (isNumber)
    text = context.source.slice(node.offset, node.offset + node.length);
  else if (node.type !== 'null') text = String(node.value);
  const max = context.allowances?.get(node);
  const kind = max ? allowanceKind(text, max) : undefined;
  return {
    type: 'value',
    key,
    value: text,
    kind:
      kind ??
      valueKind(
        text,
        isNumber,
        !context.declarations || declaredType === 'address',
      ),
    ...undeclared,
  };
}

function toNodes(
  node: Node,
  context: IDisplayContext,
  declaredType?: string,
): ISignTextNode[] {
  if (node.type === 'array') {
    const elementType = declaredType?.match(/^(.*)\[\d*\]$/)?.[1];
    return (node.children ?? []).map((item, index) =>
      toNode(String(index), item, context, elementType),
    );
  }
  const fields = declaredType
    ? context.declarations?.get(declaredType)
    : undefined;
  return Array.from(objectProperties(node), ([key, value]) =>
    toNode(key, value, context, fields?.get(key)),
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

export function isEvmTypedDataRecord(item: ISignedMessage): boolean {
  const method = item.signingContext?.method;
  return item.network?.impl === IMPL_EVM && isEip712TypedDataMethod(method);
}

export function buildSignTextDetail(item: ISignedMessage): ISignTextDetail {
  const raw = item.message;
  const source = item.signingContext?.signedPayload ?? raw;
  const fallback = {
    kind: 'text',
    text: source,
    ...(source !== raw && { raw }),
  } as const;
  if (item.contentType !== 'json') return fallback;
  try {
    if (!scanSignedJson(source, DETAIL_SCAN_LIMITS)) return fallback;
    if (item.network?.impl === IMPL_EVM && !item.signingContext?.method) {
      // Legacy history does not identify a signing method. Only edit whitespace.
      return {
        ...fallback,
        text:
          formatSignedJsonPreview(source, MAX_SIGNED_JSON_LENGTH)?.body ??
          source,
      };
    }
    const root = parseSignedJson(source);
    if (!root || !isContainer(root)) return fallback;
    if (!isEvmTypedDataRecord(item)) {
      return { kind: 'json', overview: toNodes(root, { source }), raw };
    }

    const properties = objectFields(root);
    const types = objectFields(properties?.get('types'));
    const declarations = types && readDeclarations(types);
    const primaryType = stringValue(properties?.get('primaryType'));
    if (
      !properties ||
      !primaryType ||
      !TYPED_DATA_NAME.test(primaryType) ||
      !declarations?.has(primaryType)
    ) {
      return fallback;
    }

    const domain = properties.get('domain');
    if (primaryType === 'EIP712Domain') {
      // Without a recorded scope the request cannot establish which fields
      // were signed. Keep the whole text, without per-field copy actions.
      if (item.signingContext?.typedDataScope !== 'domain_only')
        return fallback;
      if (domain?.type !== 'object') return fallback;
      return {
        kind: 'json',
        primaryType,
        overview: [
          toNode('domain', domain, { source, declarations }, primaryType),
        ],
        raw,
      };
    }

    const message = properties.get('message');
    if (message?.type !== 'object') return fallback;
    const context = {
      source,
      declarations,
      allowances: permitAllowances(primaryType, declarations, message),
    };
    const overview = [
      ...(domain ? [toNode('domain', domain, context, 'EIP712Domain')] : []),
      toNode('message', message, context, primaryType),
    ];
    for (const [key, value] of properties) {
      if (
        key !== 'domain' &&
        key !== 'message' &&
        key !== 'types' &&
        key !== 'primaryType'
      ) {
        overview.push(toNode(key, value, context));
      }
    }
    return { kind: 'json', primaryType, overview, raw };
  } catch {
    return fallback;
  }
}
