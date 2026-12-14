import type { IEncodedTxZcash } from '@onekeyhq/kit-bg/src/vaults/impls/zcash/types';
import { IMPL_ZCASH } from '@onekeyhq/shared/src/engine/engineConsts';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IDisplayComponent } from '@onekeyhq/shared/types/signatureConfirm';
import { EParseTxComponentType } from '@onekeyhq/shared/types/signatureConfirm';

export function getZcashEncodedTx(
  encodedTx: unknown,
): IEncodedTxZcash | undefined {
  if (encodedTx && typeof encodedTx === 'object' && 'zcashMode' in encodedTx) {
    return encodedTx as IEncodedTxZcash;
  }
  return undefined;
}

export function isZcashShieldedSpend(encodedTx: unknown): boolean {
  return getZcashEncodedTx(encodedTx)?.zcashMode === 'privacy';
}

// The address the From row of the new page may show and copy for a request. Undefined keeps the account's own: a
// transparent spend, or another network. Null offers none: on Zcash the account's own address is its transparent one,
// which is never the one a private payment is asked to, so it is held back while the request isn't read yet and may
// still turn out shielded, and for a shielded spend until its private address is read.
export function getZcashFromSpendAddress({
  networkId,
  encodedTx,
  shieldedAddress,
}: {
  networkId: string;
  encodedTx: unknown;
  shieldedAddress: string | undefined;
}): string | null | undefined {
  if (!networkId || networkUtils.getNetworkImpl({ networkId }) !== IMPL_ZCASH) {
    return undefined;
  }
  if (!encodedTx) {
    return null;
  }
  return isZcashShieldedSpend(encodedTx)
    ? (shieldedAddress ?? null)
    : undefined;
}

export function replaceAccountAddressComponent({
  components,
  signer,
  address,
}: {
  components: IDisplayComponent[];
  signer: string;
  address: string | undefined;
}): IDisplayComponent[] {
  if (!address) return components;
  const index = components.findIndex(
    (component) => component.type === EParseTxComponentType.Address,
  );
  const target = components[index];
  if (
    !target ||
    target.type !== EParseTxComponentType.Address ||
    target.address !== signer ||
    target.address === address
  ) {
    return components;
  }
  const next = [...components];
  next[index] = { ...target, address };
  return next;
}
