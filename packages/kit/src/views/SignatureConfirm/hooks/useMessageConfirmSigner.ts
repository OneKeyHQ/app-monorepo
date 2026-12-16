import { useMemo } from 'react';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { parsePrimaryType } from '@onekeyhq/shared/src/signMessage';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { isEvmHardwareMessageSigner } from '../pageModel/signatureConfirmMessage';

export function useMessageConfirmSigner({
  unsignedMessage,
  networkId,
  accountId,
}: {
  unsignedMessage: IUnsignedMessage;
  networkId: string;
  accountId: string;
}) {
  const needsVendor =
    isEvmHardwareMessageSigner({ networkId, accountId }) &&
    parsePrimaryType({ unsignedMessage }) === 'EIP712Domain';
  // Match results to this lookup, including when the account changes back.
  const lookup = useMemo(
    () => (needsVendor ? { networkId, accountId } : undefined),
    [needsVendor, networkId, accountId],
  );
  const { result, run: retry } = usePromiseResult(
    async () => {
      if (!lookup) return undefined;
      const device = await backgroundApiProxy.serviceAccount
        .getAccountDeviceSafe({ accountId: lookup.accountId })
        .catch(() => null);
      return {
        lookup,
        // Legacy OneKey device records can omit the vendor.
        vendor: device ? (device.vendor ?? EHardwareVendor.onekey) : null,
      };
    },
    [lookup],
    { checkIsFocused: false, undefinedResultIfReRun: true },
  );
  const vendor = result?.lookup === lookup ? result?.vendor : undefined;
  const signer = useMemo(() => {
    if (needsVendor && !vendor) return undefined;
    return { networkId, accountId, hardwareVendor: vendor ?? undefined };
  }, [needsVendor, vendor, networkId, accountId]);

  return { signer, lookupFailed: vendor === null, retry };
}
