import * as ethUtils from 'ethereumjs-util';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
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

export function getMessageViewerText(unsignedMessage: IUnsignedMessage) {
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
export function getMessagePageText(unsignedMessage: IUnsignedMessage) {
  const { message, type } = unsignedMessage;
  if (
    type === EMessageTypesEth.TYPED_DATA_V1 ||
    type === EMessageTypesEth.TYPED_DATA_V3 ||
    type === EMessageTypesEth.TYPED_DATA_V4
  ) {
    try {
      return JSON.stringify(JSON.parse(message), null, 2);
    } catch {
      return message;
    }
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
  return entries.map(([name, item]) => {
    const label = toFieldLabel(name);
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
      return {
        kind: 'typedData',
        fields: (items as ITypedDataV1[]).map((item) => ({
          label: toFieldLabel(item.name),
          value: toFieldValue(item.value),
        })),
      };
    }
    if (!parsed || typeof parsed !== 'object') {
      return undefined;
    }
    const { primaryType, domain, message } = parsed as {
      primaryType?: unknown;
      domain?: { name?: unknown };
      message?: unknown;
    };
    if (!message || typeof message !== 'object') {
      return undefined;
    }
    return {
      kind: 'typedData',
      title: typeof primaryType === 'string' ? primaryType : undefined,
      app: typeof domain?.name === 'string' ? domain.name : undefined,
      fields: toFields(message as Record<string, unknown>),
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
  unsignedMessage: IUnsignedMessage,
): ISignatureConfirmMessageContent {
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
