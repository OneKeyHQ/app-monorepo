import * as ethUtils from 'ethereumjs-util';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { IMPL_CFX } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  isEip712DomainMessage,
  isEip712DomainOnlySigner,
  isEip712TypedDataMethod,
} from '@onekeyhq/shared/src/utils/eip712Utils';
import {
  getExternalTypedDataArgument,
  getValidUnsignedMessage,
  isEvmSoftwareMessageSigner,
  normalizeTypedDataJsonNumbers,
  projectTypedDataValue,
} from '@onekeyhq/shared/src/utils/messageUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import {
  EMessageTypesAptos,
  EMessageTypesBtc,
  EMessageTypesCommon,
  EMessageTypesEth,
  EMessageTypesSolana,
  EMessageTypesTron,
} from '@onekeyhq/shared/types/message';

type ITypedDataV1 = {
  type: string;
  name: string;
  value: string;
};

export type ISignatureConfirmMessageField =
  | { label: string; value: string }
  | { label: string; fields: ISignatureConfirmMessageField[] };

export type ISignatureConfirmMessageContent =
  | { kind: 'text'; text: string }
  | {
      kind: 'typedData';
      title?: string;
      app?: string;
      fields: ISignatureConfirmMessageField[];
    }
  | { kind: 'raw'; raw: string };

export type ISignatureConfirmMessageSigner = {
  networkId: string;
  accountId: string;
  hardwareVendor?: EHardwareVendor;
};

export function isEvmHardwareMessageSigner({
  networkId,
  accountId,
}: ISignatureConfirmMessageSigner) {
  return (
    networkUtils.isEvmNetwork({ networkId }) &&
    accountUtils.isHwAccount({ accountId })
  );
}

export function getMessageViewerText(
  request: IUnsignedMessage,
  signer?: ISignatureConfirmMessageSigner,
) {
  const { unsignedMessage, verbatim } = getReviewInput(request, signer);
  if (verbatim !== undefined) return verbatim;
  const domain = getDomainConfirmation(unsignedMessage, signer);
  if (domain) {
    return domain.kind === 'raw'
      ? domain.raw
      : JSON.stringify(
          domain.message
            ? { domain: domain.data, message: domain.message }
            : domain.data,
          null,
          2,
        );
  }
  const { message, type, payload } = unsignedMessage;

  switch (type) {
    case EMessageTypesBtc.ECDSA:
    case EMessageTypesBtc.BIP322_SIMPLE:
    case EMessageTypesEth.ETH_SIGN:
    case EMessageTypesCommon.SIMPLE_SIGN: {
      return message;
    }

    case EMessageTypesSolana.SIGN_OFFCHAIN_MESSAGE: {
      // Version 1 carries the UTF-8 body verbatim, so it is already displayable.
      // Version 0 keeps the shared path below.
      if (payload?.version === 1) {
        return message;
      }
      try {
        const buffer = ethUtils.toBuffer(message);
        return buffer.toString('utf8');
      } catch (e) {
        console.error('Failed to parse personal sign message: ', e);
        return message;
      }
    }

    case EMessageTypesEth.PERSONAL_SIGN:
    case EMessageTypesCommon.SIGN_MESSAGE:
    case EMessageTypesTron.SIGN_MESSAGE_V2: {
      try {
        const buffer = ethUtils.toBuffer(message);
        return buffer.toString('utf8');
      } catch (e) {
        console.error('Failed to parse personal sign message: ', e);
        return message;
      }
    }

    case EMessageTypesCommon.HEX_MESSAGE: {
      return Buffer.from(message, 'hex').toString('utf8');
    }

    case EMessageTypesAptos.SIGN_MESSAGE: {
      return payload?.message ?? message;
    }

    case EMessageTypesAptos.SIGN_IN: {
      return payload?.message ?? message;
    }

    case EMessageTypesTron.SIGN_MESSAGE: {
      return message;
    }

    case EMessageTypesEth.TYPED_DATA_V1: {
      let messageObject = JSON.parse(message) ?? {};
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      messageObject = messageObject.message ?? messageObject;
      if (Array.isArray(messageObject)) {
        const v1Message: ITypedDataV1[] = messageObject;
        messageObject = v1Message.reduce(
          (acc, cur) => {
            acc[cur.name] = cur.value;
            return acc;
          },
          {} as Record<string, string>,
        );
      }
      return JSON.stringify(messageObject, null, 2);
    }

    case EMessageTypesEth.TYPED_DATA_V3:
    case EMessageTypesEth.TYPED_DATA_V4: {
      try {
        let messageObject = JSON.parse(message);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        messageObject = messageObject?.message ?? messageObject;
        return JSON.stringify(
          typeof messageObject === 'string'
            ? (JSON.parse(messageObject) ?? {})
            : messageObject,
          null,
          2,
        );
      } catch {
        return message;
      }
    }

    default: {
      return message;
    }
  }
}

// The message as Show more opens it (S7.3): typed data whole, its domain and types included, laid out; anything else
// as the message viewer reads it.
export type IMessagePageReview = {
  text: string;
  original?: string;
  invalid?: boolean;
};

export function getMessagePageReview(
  request: IUnsignedMessage,
  signer?: ISignatureConfirmMessageSigner,
  originalRequest: IUnsignedMessage = request,
): IMessagePageReview {
  const { unsignedMessage, verbatim, invalid } = getReviewInput(
    request,
    signer,
  );
  if (invalid) return { text: '', invalid: true };
  const text = verbatim ?? formatMessagePageText(unsignedMessage, signer);
  if (!isEip712TypedDataMethod(request.type)) return { text };
  const raw: unknown = originalRequest.message;
  const original = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const effective = verbatim ?? unsignedMessage.message;
  // Compare inputs before pretty printing. Formatting alone needs no switch.
  return effective === original || text === original
    ? { text }
    : { text, original };
}

export function getMessagePageText(
  request: IUnsignedMessage,
  signer?: ISignatureConfirmMessageSigner,
) {
  return getMessagePageReview(request, signer).text;
}

function formatMessagePageText(
  unsignedMessage: IUnsignedMessage,
  signer?: ISignatureConfirmMessageSigner,
) {
  const { message, type } = unsignedMessage;
  if (
    type === EMessageTypesEth.TYPED_DATA_V1 ||
    type === EMessageTypesEth.TYPED_DATA_V3 ||
    type === EMessageTypesEth.TYPED_DATA_V4
  ) {
    try {
      return JSON.stringify(
        typeof message === 'string' ? parseDisplayJson(message) : message,
        null,
        2,
      );
    } catch {
      // Signer-aware inputs were already resolved before formatting.
      return signer
        ? message
        : getValidUnsignedMessage({ ...unsignedMessage }).message;
    }
  }
  // Aptos signs the full message (prefix, address, application, chain ID, nonce); the page's body is only the site's part.
  if (type === EMessageTypesAptos.SIGN_MESSAGE) {
    return message;
  }
  return getMessageViewerText(unsignedMessage);
}

const TYPED_DATA_TYPES = new Set<string>([
  EMessageTypesEth.TYPED_DATA_V1,
  EMessageTypesEth.TYPED_DATA_V3,
  EMessageTypesEth.TYPED_DATA_V4,
]);

function toFieldLabel(name: string) {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// Labels as the page writes them (first letter up), unless two names side by side would then read the same: those keep
// their names as written, so the page never shows two fields under one label.
function toFieldLabels(names: string[]) {
  const counts = new Map<string, number>();
  for (const name of names) {
    const label = toFieldLabel(name);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return names.map((name) =>
    (counts.get(toFieldLabel(name)) ?? 0) > 1 ? name : toFieldLabel(name),
  );
}

type ITypedDataTypes = Record<string, { name: string; type: string }[]>;

const ARRAY_SUFFIX = /\[\d*\]$/;

// A JSON round trip would silently rewrite large unquoted integers. If the
// display cannot represent them, let the caller show the verbatim source.
function parseDisplayJson(source: string): unknown {
  return JSON.parse(source, (_key, value: unknown) => {
    if (
      typeof value === 'number' &&
      (!Number.isFinite(value) ||
        (Number.isInteger(value) && !Number.isSafeInteger(value)))
    ) {
      throw new OneKeyLocalError('Unsafe display number');
    }
    return value;
  }) as unknown;
}

// Confirm the same input as the keyring. An external connector forwards
// its RPC argument. Local signers get cleanup first, then either parse JSON
// or forward the string itself (Keystone and QR).
function getReviewInput(
  request: IUnsignedMessage,
  signer?: ISignatureConfirmMessageSigner,
): { unsignedMessage: IUnsignedMessage; verbatim?: string; invalid?: boolean } {
  if (!signer || !isEip712TypedDataMethod(request.type))
    return { unsignedMessage: request };
  const isEvm = networkUtils.isEvmNetwork(signer);
  // Conflux V4 shares the local cleanup and JSON parsing path, but does
  // not use the external EVM connector or EVM domain-only projection.
  if (!isEvm && networkUtils.getNetworkImpl(signer) !== IMPL_CFX)
    return { unsignedMessage: request };
  const external = isEvm && accountUtils.isExternalAccount(signer);
  const forwardsText =
    isEvm &&
    (external ||
      accountUtils.isQrAccount(signer) ||
      (isEvmHardwareMessageSigner(signer) &&
        signer.hardwareVendor === EHardwareVendor.keystone));
  let { message } = request;
  if (external) {
    const argument = getExternalTypedDataArgument(request.payload);
    if (typeof argument === 'string') {
      message = argument;
    } else if (argument && typeof argument === 'object') {
      // Match the connector's JSON representation for display only.
      message = JSON.stringify(argument);
    }
  } else {
    message = getValidUnsignedMessage({ ...request }).message;
  }
  if (typeof message !== 'string') {
    // A bridged object can survive a failed cleanup. React text nodes must
    // still get the JSON representation, never the object itself.
    message = JSON.stringify(message);
  } else if (external || message === request.message) {
    const normalized = normalizeTypedDataJsonNumbers(message, {
      isConflux: !isEvm,
    });
    if (forwardsText) {
      // An ordinary display parse must never round a forwarded literal.
      if (normalized !== message)
        return { unsignedMessage: request, verbatim: message };
      try {
        parseDisplayJson(message);
      } catch {
        return { unsignedMessage: request, verbatim: message };
      }
    } else if (normalized === undefined) {
      return { unsignedMessage: request, verbatim: '', invalid: true };
    } else {
      message = normalized;
    }
  }
  return {
    unsignedMessage:
      message === request.message ? request : { ...request, message },
  };
}

function getDomainConfirmation(
  unsignedMessage: IUnsignedMessage,
  signer?: ISignatureConfirmMessageSigner,
) {
  const { message, type } = unsignedMessage;
  if (
    !isEip712TypedDataMethod(type) ||
    !signer ||
    !networkUtils.isEvmNetwork(signer)
  )
    return undefined;
  const hardwareVendor = isEvmHardwareMessageSigner(signer)
    ? signer.hardwareVendor
    : undefined;
  const signerKind = isEvmSoftwareMessageSigner(signer)
    ? 'software'
    : hardwareVendor;
  // External wallets and unclassified devices can hash either scope.
  // Only omit Message when the implementation is known to sign Domain alone.
  const includesMessage = !isEip712DomainOnlySigner(signerKind);
  let data: {
    primaryType?: unknown;
    types?: ITypedDataTypes;
    domain?: Record<string, unknown>;
    message?: Record<string, unknown>;
  } | null;
  try {
    data = typeof message === 'string' ? JSON.parse(message) : message;
  } catch {
    return undefined;
  }
  if (!data || !isEip712DomainMessage(type, data.primaryType)) return undefined;

  const fallback = {
    kind: 'raw',
    raw: typeof message === 'string' ? message : JSON.stringify(message),
  } as const;
  const { types, domain } = data;
  if (
    !types ||
    !Object.hasOwn(types, 'EIP712Domain') ||
    !domain ||
    typeof domain !== 'object' ||
    Array.isArray(domain)
  ) {
    return fallback;
  }
  try {
    if (
      includesMessage &&
      (!data.message ||
        typeof data.message !== 'object' ||
        Array.isArray(data.message))
    )
      return fallback;
    const projected = projectTypedDataValue(domain, 'EIP712Domain', types);
    return {
      kind: 'domain',
      data: projected as Record<string, unknown>,
      message: includesMessage
        ? (projectTypedDataValue(data.message, 'EIP712Domain', types) as Record<
            string,
            unknown
          >)
        : undefined,
      types,
    } as const;
  } catch {
    return fallback;
  }
}

// A struct's fields as EIP-712 signs them: only those its type declares, in that order. What a site adds beside them
// isn't signed, so it isn't shown here; the message itself, under Show more, keeps everything.
function toTypedFields(
  value: Record<string, unknown>,
  typeName: string,
  types: ITypedDataTypes,
): ISignatureConfirmMessageField[] {
  const declared = (types[typeName] ?? []).filter(
    (field) =>
      typeof field?.name === 'string' && typeof field.type === 'string',
  );
  const labels = toFieldLabels(declared.map((field) => field.name));
  return declared.map((field, index) =>
    toTypedField(labels[index], value[field.name], field.type, types),
  );
}

function toTypedField(
  label: string,
  item: unknown,
  type: string,
  types: ITypedDataTypes,
): ISignatureConfirmMessageField {
  if (ARRAY_SUFFIX.test(type)) {
    const itemType = type.replace(ARRAY_SUFFIX, '');
    return {
      label,
      fields: (Array.isArray(item) ? item : []).map((entry, index) =>
        toTypedField(`#${index + 1}`, entry, itemType, types),
      ),
    };
  }
  if (Array.isArray(types[type])) {
    return {
      label,
      fields:
        item && typeof item === 'object' && !Array.isArray(item)
          ? toTypedFields(item as Record<string, unknown>, type, types)
          : [],
    };
  }
  return { label, value: toFieldValue(item) };
}

function toFieldValue(value: unknown) {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

function toFields(
  value: Record<string, unknown> | unknown[],
): ISignatureConfirmMessageField[] {
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [`#${index + 1}`, item])
    : Object.entries(value);
  const labels = toFieldLabels(entries.map(([name]) => name));
  return entries.map(([, item], index) => {
    const label = labels[index];
    if (item && typeof item === 'object') {
      return {
        label,
        fields: toFields(item as Record<string, unknown> | unknown[]),
      };
    }
    return { label, value: toFieldValue(item) };
  });
}

function getTypedDataContent(
  unsignedMessage: IUnsignedMessage,
): ISignatureConfirmMessageContent | undefined {
  try {
    const parsed: unknown = JSON.parse(unsignedMessage.message);
    if (unsignedMessage.type === EMessageTypesEth.TYPED_DATA_V1) {
      const items = Array.isArray(parsed)
        ? parsed
        : (parsed as { message?: unknown } | null)?.message;
      if (!Array.isArray(items)) {
        return undefined;
      }
      const labels = toFieldLabels(
        (items as ITypedDataV1[]).map((item) => item.name),
      );
      return {
        kind: 'typedData',
        fields: (items as ITypedDataV1[]).map((item, index) => ({
          label: labels[index],
          value: toFieldValue(item.value),
        })),
      };
    }
    if (!parsed || typeof parsed !== 'object') {
      return undefined;
    }
    const { primaryType, domain, message, types } = parsed as {
      primaryType?: unknown;
      domain?: { name?: unknown };
      message?: unknown;
      types?: unknown;
    };
    if (!message || typeof message !== 'object') {
      return undefined;
    }
    const schema =
      types && typeof types === 'object'
        ? (types as ITypedDataTypes)
        : undefined;
    // The domain's name is signed only when EIP712Domain declares it; one it leaves out could say anything.
    const domainFields = schema?.EIP712Domain;
    const isNameSigned =
      Array.isArray(domainFields) &&
      domainFields.some((field) => field.name === 'name');
    return {
      kind: 'typedData',
      title: typeof primaryType === 'string' ? primaryType : undefined,
      app:
        isNameSigned && typeof domain?.name === 'string'
          ? domain.name
          : undefined,
      fields:
        schema &&
        typeof primaryType === 'string' &&
        Array.isArray(schema[primaryType])
          ? toTypedFields(
              message as Record<string, unknown>,
              primaryType,
              schema,
            )
          : toFields(message as Record<string, unknown>),
    };
  } catch {
    return undefined;
  }
}

// Text that decodes with stray control characters or invalid bytes isn't text.
function isReadableText(text: string) {
  if (!text.trim()) {
    return false;
  }
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const isLineSpace = char === '\n' || char === '\r' || char === '\t';
    if (code === 0xff_fd || code === 0x7f || (code < 0x20 && !isLineSpace)) {
      return false;
    }
  }
  return true;
}

// What the page shows for a message: its words when it reads as text, typed data field by field, and the bytes as sent
// otherwise (an eth_sign hash always).
export function getSignatureConfirmMessageContent(
  request: IUnsignedMessage,
  signer?: ISignatureConfirmMessageSigner,
): ISignatureConfirmMessageContent {
  const { unsignedMessage, verbatim } = getReviewInput(request, signer);
  if (verbatim !== undefined) return { kind: 'raw', raw: verbatim };
  const domain = getDomainConfirmation(unsignedMessage, signer);
  if (domain) {
    if (domain.kind === 'raw') return domain;
    return {
      kind: 'typedData',
      title: 'EIP712Domain',
      app: typeof domain.data.name === 'string' ? domain.data.name : undefined,
      fields: domain.message
        ? [
            toTypedField('Domain', domain.data, 'EIP712Domain', domain.types),
            toTypedField(
              'Message',
              domain.message,
              'EIP712Domain',
              domain.types,
            ),
          ]
        : toTypedFields(domain.data, 'EIP712Domain', domain.types),
    };
  }
  if (TYPED_DATA_TYPES.has(unsignedMessage.type)) {
    const typedData = getTypedDataContent(unsignedMessage);
    if (typedData) {
      return typedData;
    }
  }
  if (unsignedMessage.type !== EMessageTypesEth.ETH_SIGN) {
    const text = getMessageViewerText(unsignedMessage);
    if (isReadableText(text)) {
      return { kind: 'text', text };
    }
  }
  return { kind: 'raw', raw: unsignedMessage.message };
}
