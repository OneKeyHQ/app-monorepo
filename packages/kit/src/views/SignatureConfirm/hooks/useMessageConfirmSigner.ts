import { useCallback, useMemo, useRef } from 'react';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { parsePrimaryType } from '@onekeyhq/shared/src/signMessage';
import { isEip712DomainMessage } from '@onekeyhq/shared/src/utils/eip712Utils';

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
    isEip712DomainMessage(
      unsignedMessage.type,
      parsePrimaryType({ unsignedMessage }),
    );
  // Match results to this lookup, including when the account changes back.
  const lookup = useMemo(
    () => (needsVendor ? { networkId, accountId } : undefined),
    [needsVendor, networkId, accountId],
  );
  const retryLookup = useRef<typeof lookup>(undefined);
  const { result, run } = usePromiseResult(
    async () => {
      if (!lookup) return undefined;
      const attempt = retryLookup.current === lookup ? 'retry' : 'initial';
      retryLookup.current = undefined;
      const device = await backgroundApiProxy.serviceAccount
        .getMessageSignerDevice({ accountId: lookup.accountId })
        .catch(() => ({ status: 'request_failed' }) as const);
      defaultLogger.signatureRecord.normal.messageSignerLookup(
        attempt,
        device.status,
      );
      return {
        lookup,
        vendor: device.status === 'resolved' ? device.vendor : null,
      };
    },
    [lookup],
    { checkIsFocused: false, undefinedResultIfReRun: true },
  );
  const retry = useCallback(async () => {
    retryLookup.current = lookup;
    await run();
  }, [lookup, run]);
  const vendor = result?.lookup === lookup ? result?.vendor : undefined;
  const signer = useMemo(() => {
    if (needsVendor && !vendor) return undefined;
    return { networkId, accountId, hardwareVendor: vendor ?? undefined };
  }, [needsVendor, vendor, networkId, accountId]);

  return { signer, lookupFailed: vendor === null, retry };
}
