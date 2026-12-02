import {
  ONEKEY_HEALTH_CHECK_URL,
  buildServiceEndpoint,
} from '@onekeyhq/shared/src/config/appConfig';
import { getCfRay } from '@onekeyhq/shared/src/request/helpers/cfRay';
import { safeSniLogValue } from '@onekeyhq/shared/src/request/helpers/sniLogRedaction';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import type { OnHeadersReceivedListenerDetails } from 'electron';

export const WALLET_HEALTH_CHECK_URLS = (['prod', 'test'] as const).map(
  (env) =>
    `${buildServiceEndpoint({ serviceName: EServiceEndpointEnum.Wallet, env })}${ONEKEY_HEALTH_CHECK_URL}`,
);

export function getWalletHealthResponseLog(
  details: Pick<
    OnHeadersReceivedListenerDetails,
    'method' | 'responseHeaders' | 'statusCode' | 'url' | 'webContentsId'
  >,
  mainWebContentsId: number | undefined,
): string | undefined {
  if (
    mainWebContentsId === undefined ||
    details.webContentsId !== mainWebContentsId ||
    details.statusCode !== 403 ||
    (details.method !== 'GET' && details.method !== 'OPTIONS')
  ) {
    return undefined;
  }

  const cfRay = getCfRay(details.responseHeaders);
  if (!cfRay) {
    return undefined;
  }
  const { hostname } = new URL(details.url);
  return `[HealthCheck] event=health_check_http_response hostname=${hostname} method=${details.method} decision=fetch statusCode=403 cfRay=${safeSniLogValue(cfRay)}`;
}
