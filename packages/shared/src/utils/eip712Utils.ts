import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

export function isEip712DomainOnlySigner(
  signer: 'software' | EHardwareVendor | undefined,
) {
  return (
    signer === 'software' ||
    signer === EHardwareVendor.trezor ||
    signer === EHardwareVendor.keystone
  );
}

export function isEip712TypedDataMethod(method: string | undefined) {
  return (
    method === EMessageTypesEth.TYPED_DATA_V3 ||
    method === EMessageTypesEth.TYPED_DATA_V4
  );
}

export function isEip712DomainMessage(
  method: string | undefined,
  primaryType: unknown,
) {
  return primaryType === 'EIP712Domain' && isEip712TypedDataMethod(method);
}

export function readEip712TypeFields(fields: unknown) {
  if (!Array.isArray(fields)) return undefined;
  const declarations = new Map<string, string>();
  for (const entry of fields as unknown[]) {
    const { name, type } = (entry ?? {}) as { name?: unknown; type?: unknown };
    if (
      typeof name !== 'string' ||
      !name ||
      typeof type !== 'string' ||
      !type ||
      declarations.has(name)
    ) {
      return undefined;
    }
    declarations.set(name, type);
  }
  return declarations;
}
