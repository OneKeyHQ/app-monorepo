import { addHexPrefix, isHexString, isValidAddress } from '@ethereumjs/util';
import BigNumber from 'bignumber.js';
import { TYPED_MESSAGE_SCHEMA, typedSignatureHash } from 'eth-sig-util';
import { validate } from 'jsonschema';
import { isEqual } from 'lodash';

import type {
  IUnsignedMessage,
  IUnsignedMessageEth,
} from '@onekeyhq/core/src/types';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { IMPL_CFX } from '../engine/engineConsts';
import { OneKeyError } from '../errors';
import { OneKeyLocalError } from '../errors/errors/localError';

import accountUtils from './accountUtils';
import { readEip712TypeFields } from './eip712Utils';
import networkUtils from './networkUtils';
import { stableStringify } from './stringUtils';

type ITypedDataTypes = Record<string, { name: string; type: string }[]>;
const ARRAY_SUFFIX = /\[\d*\]$/;
export function projectTypedDataValue(
  value: unknown,
  type: string,
  schema: ITypedDataTypes,
): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value) && ARRAY_SUFFIX.test(type)) {
    const itemType = type.replace(ARRAY_SUFFIX, '');
    return value.map((item: unknown) =>
      projectTypedDataValue(item, itemType, schema),
    );
  }
  if (!Object.hasOwn(schema, type)) return value;

  const fields = readEip712TypeFields(schema[type]);
  if (!fields || typeof value !== 'object' || Array.isArray(value)) {
    throw new OneKeyLocalError('Invalid typed data declaration');
  }
  const data = value as Record<string, unknown>;
  return Object.fromEntries(
    Array.from(fields)
      .filter(([name]) => Object.hasOwn(data, name))
      .map(([name, fieldType]) => [
        name,
        projectTypedDataValue(data[name], fieldType, schema),
      ]),
  );
}

// If a non-finite, undeclared value prevents normal cleanup, JSON-based
// signers still parse the request and hash only the declared fields. Build
// that projection for review and history without changing the signing bytes.
function projectParsedTypedData(source: string, isConflux: boolean) {
  try {
    const { types, domain, primaryType, message } = JSON.parse(source) as {
      types: ITypedDataTypes;
      domain: unknown;
      primaryType: string;
      message: unknown;
    };
    if (!Object.hasOwn(types, primaryType)) return undefined;
    const domainType =
      isConflux && types.CIP23Domain?.length ? 'CIP23Domain' : 'EIP712Domain';
    // The type hash uses the ordered name/type pairs, never declaration
    // metadata. Do not reintroduce rejected values through the schema.
    const declarations = Object.fromEntries(
      Object.entries(types).map(([key, entries]) => {
        const fields = readEip712TypeFields(entries);
        if (!fields)
          throw new OneKeyLocalError('Invalid typed data declaration');
        return [key, Array.from(fields, ([name, type]) => ({ name, type }))];
      }),
    );
    return serializeEip712Message({
      types: declarations,
      primaryType,
      domain: projectTypedDataValue(domain, domainType, {
        EIP712Domain: [],
        ...types,
      }),
      message: projectTypedDataValue(message, primaryType, types),
    });
  } catch {
    return undefined;
  }
}

export function normalizeTypedDataJsonNumbers(
  source: string,
  { isConflux = false }: { isConflux?: boolean } = {},
): string | undefined {
  let hasNonFinite = false;
  // Match whole strings first so quoted numbers and escaped text stay intact.
  const normalized = source.replace(
    /"(?:[^"\\]|\\[\s\S])*"?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (token) => {
      if (token.startsWith('"')) return token;
      const value = Number(token);
      if (!Number.isFinite(value)) {
        hasNonFinite = true;
        return token;
      }
      return Object.is(value, -0) ? '-0' : String(value);
    },
  );
  // Never fall back to the unparsed text for a JSON signer. It can
  // contain duplicate keys and show an amount the signer discarded.
  return hasNonFinite ? projectParsedTypedData(source, isConflux) : normalized;
}

// Keep external confirmation, history and the connector on the same RPC
// argument. The legacy typed-data RPC also accepts data before the address.
export function getExternalTypedDataArgument(payload: unknown): unknown {
  if (!Array.isArray(payload)) return undefined;
  const [first, second] = payload as unknown[];
  if (typeof first === 'string' && isValidAddress(addHexPrefix(first)))
    return second;
  if (typeof second === 'string' && isValidAddress(addHexPrefix(second)))
    return first;
  return undefined;
}

export function isEvmSoftwareMessageSigner({
  networkId,
  accountId,
}: {
  networkId: string;
  accountId: string;
}) {
  return (
    networkUtils.isEvmNetwork({ networkId }) &&
    (accountUtils.isHdAccount({ accountId }) ||
      accountUtils.isImportedAccount({ accountId }))
  );
}

/**
 * Fixes a personal sign message by ensuring it has a valid hex prefix.
 * If the message is not a valid hex-prefixed buffer input, it tries prepending '0x'.
 *
 * Migrated from @onekeyhq/core/src/chains/evm/sdkEvm/signMessage.ts
 * to avoid core dependency in kit/shared.
 */
export function autoFixPersonalSignMessage({ message }: { message: string }) {
  let messageFixed = message;
  // isHexString from @ethereumjs/util requires 0x prefix
  if (!isHexString(message)) {
    const tmpMsg = `0x${message}`;
    if (isHexString(tmpMsg)) {
      messageFixed = tmpMsg;
    }
  }
  return messageFixed;
}

const solidityTypes = () => {
  const types = [
    'bool',
    'address',
    'string',
    'bytes',
    'int',
    'uint',
    'fixed',
    'ufixed',
  ];

  const ints = Array.from(new Array(32)).map(
    (_, index) => `int${(index + 1) * 8}`,
  );
  const uints = Array.from(new Array(32)).map(
    (_, index) => `uint${(index + 1) * 8}`,
  );
  const bytes = Array.from(new Array(32)).map(
    (_, index) => `bytes${index + 1}`,
  );

  const fixedM = Array.from(new Array(32)).map(
    (_, index) => `fixed${(index + 1) * 8}`,
  );
  const ufixedM = Array.from(new Array(32)).map(
    (_, index) => `ufixed${(index + 1) * 8}`,
  );
  const fixed = Array.from(new Array(80)).map((_, index) =>
    fixedM.map((aFixedM) => `${aFixedM}x${index + 1}`),
  );
  const ufixed = Array.from(new Array(80)).map((_, index) =>
    ufixedM.map((auFixedM) => `${auFixedM}x${index + 1}`),
  );

  return [
    ...types,
    ...ints,
    ...uints,
    ...bytes,
    ...fixed.flat(),
    ...ufixed.flat(),
  ];
};

const SOLIDITY_TYPES = solidityTypes();

const stripArrayType = (potentialArrayType: string) =>
  potentialArrayType.replace(/\[[[0-9]*\]*/gu, '');

const stripOneLayerOfNesting = (potentialArrayType: string) =>
  potentialArrayType.replace(/\[[[0-9]*\]/u, '');

const isArrayType = (potentialArrayType: string) =>
  potentialArrayType.match(/\[[[0-9]*\]*/u) !== null;

const isSolidityType = (type: string) => SOLIDITY_TYPES.includes(type);

export function sanitizeMessage(
  msg: { [key: string]: any },
  primaryType: string,
  types: { [key: string]: { name: string; type: string }[] },
) {
  if (!types) {
    throw new OneKeyLocalError(`Invalid types definition`);
  }

  // Primary type can be an array.
  const isArray = primaryType && isArrayType(primaryType);
  if (isArray) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call
    return msg.map((value: { [key: string]: any }) =>
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      sanitizeMessage(value, stripOneLayerOfNesting(primaryType), types),
    );
  }
  if (isSolidityType(primaryType)) {
    return msg;
  }

  // If not, assume to be struct
  const baseType = isArray ? stripArrayType(primaryType) : primaryType;

  const baseTypeDefinitions = types[baseType];
  if (!baseTypeDefinitions) {
    throw new OneKeyLocalError(`Invalid primary type definition`);
  }

  const sanitizedStruct: { [index: string]: any } = {};
  const msgKeys = Object.keys(msg);
  msgKeys.forEach((msgKey) => {
    const definedType = Object.values(baseTypeDefinitions).find(
      (baseTypeDefinition) => baseTypeDefinition.name === msgKey,
    );

    if (!definedType) {
      return;
    }

    sanitizedStruct[msgKey] = sanitizeMessage(
      msg[msgKey],
      definedType.type,
      types,
    );
  });
  return sanitizedStruct;
}

function trySanitizeEip712Message(message: string) {
  try {
    const data: {
      types: Record<string, { name: string; type: string }[]>;
      primaryType: string;
      message: Record<string, unknown>;
    } = typeof message === 'object' ? message : JSON.parse(message);
    return {
      ...data,
      message: sanitizeMessage(
        data.message,
        data.primaryType,
        data.types,
      ) as Record<string, unknown>,
    };
  } catch {
    return undefined;
  }
}

// Stable serialization can substitute values (e.g. non-finite numbers).
// Only pass through a representation that preserves the entire structure.
function serializeEip712Message(data: unknown) {
  try {
    const serialized = stableStringify(data);
    return isEqual(JSON.parse(serialized), data) ? serialized : undefined;
  } catch {
    return undefined;
  }
}

export function getValidUnsignedMessage(unsignedMessage: IUnsignedMessage) {
  const { type, message } = unsignedMessage;
  if (
    type === EMessageTypesEth.TYPED_DATA_V3 ||
    type === EMessageTypesEth.TYPED_DATA_V4
  ) {
    const cleaned = trySanitizeEip712Message(message);
    const sanitized = cleaned && serializeEip712Message(cleaned);
    if (sanitized !== undefined) unsignedMessage.message = sanitized;
  }
  return unsignedMessage;
}

// OK-18748: preserve the legacy alias only where cleanup would have passed it
// through. Prepare it before consent, with the same data for RPC validation.
export function prepareEvmSoftwareMessageForConfirmation({
  unsignedMessage,
  networkId,
  accountId,
}: {
  unsignedMessage: IUnsignedMessage;
  networkId: string;
  accountId: string;
}): IUnsignedMessage {
  if (
    (unsignedMessage.type !== EMessageTypesEth.TYPED_DATA_V3 &&
      unsignedMessage.type !== EMessageTypesEth.TYPED_DATA_V4) ||
    !isEvmSoftwareMessageSigner({ networkId, accountId })
  ) {
    return unsignedMessage;
  }
  const { message, payload } = unsignedMessage;
  if (!Array.isArray(payload)) return unsignedMessage;

  try {
    // The bridge may deserialize the same object twice. Keep the RPC input
    // check for both representations before deriving the confirmed payload.
    if (!isEqual(payload[1], message)) return unsignedMessage;
    // A declared value1 may survive cleanup. The legacy alias only ran when
    // the signer received a string, including a successfully cleaned object.
    const cleaned = trySanitizeEip712Message(message);
    if (!cleaned && typeof message !== 'string') return unsignedMessage;
    const typedData =
      cleaned ??
      (JSON.parse(message) as {
        primaryType?: string;
        types?: Record<string, unknown>;
        message?: Record<string, unknown>;
      });
    const { primaryType, types, message: body } = typedData;
    if (
      typeof primaryType !== 'string' ||
      primaryType === 'EIP712Domain' ||
      !types ||
      !Object.hasOwn(types, primaryType) ||
      !readEip712TypeFields(types[primaryType])?.has('value') ||
      !body ||
      Array.isArray(body) ||
      !Object.hasOwn(body, 'value1') ||
      Object.hasOwn(body, 'value')
    ) {
      return unsignedMessage;
    }
    const effectiveData = {
      ...typedData,
      message: { ...body, value: body.value1 },
    };
    const effectiveMessage = serializeEip712Message(effectiveData);
    if (effectiveMessage === undefined) return unsignedMessage;
    const effectivePayload: unknown[] = [...payload];
    effectivePayload[1] = effectiveMessage;
    return {
      ...unsignedMessage,
      message: effectiveMessage,
      payload: effectivePayload,
    };
  } catch {
    return unsignedMessage;
  }
}

function isValidHexAddress(
  possibleAddress: string,
  { allowNonPrefixed = true } = {},
) {
  const addressToCheck = allowNonPrefixed
    ? addHexPrefix(possibleAddress)
    : possibleAddress;
  if (!isHexString(addressToCheck)) {
    return false;
  }

  return isValidAddress(addressToCheck);
}

async function validateAddress({
  address,
  propertyName,
  impl,
}: {
  address: string | undefined;
  propertyName: string;
  impl?: string;
}) {
  let isValid = false;

  if (address && typeof address === 'string') {
    if (impl === IMPL_CFX) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      const { isValidCfxAddress } =
        await import('@conflux-dev/conflux-address-js');
      isValid = (isValidCfxAddress as (addr: string) => boolean)(address);
    } else {
      isValid = isValidHexAddress(address);
    }
  }

  if (!isValid) {
    throw new OneKeyLocalError(
      `Invalid "${propertyName}" address: ${String(
        address,
      )} must be a valid string.`,
    );
  }
}

export async function validateSignMessageData(
  unsignedMessage: IUnsignedMessageEth,
  impl?: string,
) {
  const { payload = [] } = unsignedMessage;
  let message;
  let from;

  if (unsignedMessage.type === EMessageTypesEth.PERSONAL_SIGN) {
    [message, from] = payload as [string, string];
  } else if (unsignedMessage.type === EMessageTypesEth.ETH_SIGN) {
    [from, message] = payload as [string, string];
  }
  await validateAddress({
    address: from,
    propertyName: 'from',
    impl,
  });
  if (!message || typeof message !== 'string') {
    throw new OneKeyError(
      `Invalid message: ${String(message)} must be a valid string.`,
    );
  }
}

export async function validateTypedSignMessageDataV1(
  unsignedMessage: IUnsignedMessageEth,
  impl?: string,
) {
  const { payload = [] } = unsignedMessage;
  const [message, from] = payload as [
    Array<{ name: string; type: string; value: string }>,
    string,
  ];
  await validateAddress({
    address: from,
    propertyName: 'from',
    impl,
  });

  if (!message || !Array.isArray(message)) {
    throw new OneKeyError(
      `Invalid message: ${String(message)} must be a valid array.`,
    );
  }

  try {
    // typedSignatureHash will throw if the data is invalid.
    typedSignatureHash(message as any);
  } catch (_e) {
    throw new OneKeyLocalError(`Expected EIP712 typed data.`);
  }
}

export async function validateTypedSignMessageDataV3V4(
  unsignedMessage: IUnsignedMessageEth,
  currentChainId: string | undefined,
  impl?: string,
) {
  const { payload = [] } = unsignedMessage;
  const [from, message] = payload as [string, string];
  let messageObject: {
    domain: { chainId: string };
    types: { EIP712Domain: { name: string; type: string }[] };
  };

  await validateAddress({
    address: from,
    propertyName: 'from',
    impl,
  });

  if (
    !message ||
    Array.isArray(message) ||
    (typeof message !== 'object' && typeof message !== 'string')
  ) {
    throw new OneKeyLocalError(
      `Invalid message: Must be a valid string or object.`,
    );
  }

  if (typeof message === 'object') {
    messageObject = message;
  } else {
    try {
      messageObject = JSON.parse(message);
    } catch (_e) {
      throw new OneKeyLocalError(
        'Message data must be passed as a valid JSON string.',
      );
    }
  }

  const validation = validate(messageObject, TYPED_MESSAGE_SCHEMA);
  if (validation.errors.length > 0) {
    throw new OneKeyError('Message Data must conform to EIP-712 schema.');
  }

  if (!currentChainId) {
    throw new OneKeyError('Current chainId cannot be null or undefined.');
  }

  const { chainId } = messageObject.domain;
  if (chainId) {
    const activeChainIdBN = new BigNumber(currentChainId);
    const chainIdBN = new BigNumber(chainId);

    if (activeChainIdBN.isNaN()) {
      throw new OneKeyError(
        `Cannot sign messages for chainId "${chainIdBN.toFixed()}", because OneKey is switching networks.`,
      );
    }

    if (!activeChainIdBN.isEqualTo(chainIdBN)) {
      throw new OneKeyError(
        `OneKey Sign Message ERROR: Provided chainId "${chainIdBN.toFixed()}" must match the active chainId "${activeChainIdBN.toFixed()}"`,
      );
    }
  }
}
