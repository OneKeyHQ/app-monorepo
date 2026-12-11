// cspell:ignore Actived
import { useEffect } from 'react';

import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';

// Whether the TRON account is activated on chain. An inactive account cannot
// claim energy, so the claim button gives way to a top-up action. Polled (and
// revalidated on focus) so that a user who leaves to top up TRX finds the
// claim available on return.
export function useTronAccountActivation({
  account,
  network,
}: {
  account: INetworkAccount | undefined;
  network: IServerNetwork | undefined;
}) {
  const { result, setStopPolling } = usePromiseResult(
    async () => {
      if (!account || !network) {
        return;
      }

      try {
        const resp =
          await backgroundApiProxy.serviceAccountProfile.sendProxyRequestWithTrxRes<{
            code: number;
            message?: string;
            data?: {
              isActived?: boolean;
            };
            success?: boolean;
            error?: string;
          }>({
            networkId: network.id,
            body: {
              method: 'get',
              url: '/api/account',
              data: {
                fromAddress: account.address,
              },
              params: {},
            },
            returnRawData: true,
          });

        if (resp.code !== 0) {
          return undefined;
        }

        if (typeof resp.data?.isActived !== 'boolean') {
          return undefined;
        }

        return {
          accountId: account.id,
          networkId: network.id,
          isActived: resp.data.isActived,
        };
      } catch (_error) {
        return undefined;
      }
    },
    [account, network],
    {
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 15 }),
      revalidateOnFocus: true,
      undefinedResultIfError: true,
    },
  );

  // Ignore stale results from a previous account/network without clearing the
  // same-account polling result while a refresh is in flight.
  const activation =
    result &&
    result.accountId === account?.id &&
    result.networkId === network?.id
      ? result
      : undefined;

  // Stop hammering the backend once activation is confirmed. Polling
  // auto-resumes when deps (account/network) change to another inactive one.
  useEffect(() => {
    if (activation?.isActived === true) {
      setStopPolling(true);
    }
  }, [activation?.isActived, setStopPolling]);

  // Only a check that has definitively resolved to false counts, so the
  // top-up state never flashes while loading.
  return { isAccountNotActivated: activation?.isActived === false };
}
