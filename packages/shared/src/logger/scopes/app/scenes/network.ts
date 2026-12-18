import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

import { getRestrictedNetworkLogRoute } from './networkFilter';

import type { IAvailabilitySnapshotParams } from '../types';

export { isEnableLogNetwork } from './networkFilter';

// Users export this log, and a code that a service or an engine sends can be
// text that repeats what it was sent, such as an account address. Every line
// holds a status or a code only when it is a number.
const numberOrNothing = (value: unknown) =>
  typeof value === 'number' ? value : '';

// A line of a request whose log is restricted: see getRestrictedNetworkLogRoute.
const restrictedLine = ({
  requestType,
  method,
  route,
  statusCode,
  requestId,
  responseCode,
}: {
  requestType: string;
  method: string;
  route: string;
  statusCode: unknown;
  requestId?: string;
  responseCode: unknown;
}) =>
  `${requestType}:${method}:${route}:${numberOrNothing(
    statusCode,
  )}, requestId: ${requestId || ''}, responseCode: ${numberOrNothing(
    responseCode,
  )}, errorMessage: `;

const LIGHTNING_INVOICE_DECODE_PATH_RE = /(\/invoices\/decode\/)[^/?#]+/i;

const sanitizeLightningDecodePath = (path: string) =>
  LIGHTNING_INVOICE_DECODE_PATH_RE.test(path)
    ? path
        .replace(LIGHTNING_INVOICE_DECODE_PATH_RE, '$1:invoice')
        .replace(/[?#].*$/, '')
    : undefined;

export class NetworkScene extends BaseScene {
  /**
   * Aggregated client API availability counters for one or more time windows.
   * Only availabilityAggregator emits it, at most once per
   * AVAILABILITY_MIN_SEND_GAP_MS (2h) per runtime, so volume does not scale
   * with request count or failure storms. Params are numeric counters plus
   * sanitized failure details and configured public server IPs. No user IPs,
   * URLs, query strings, wallet addresses, payloads or free-form errors.
   */
  @LogToServer({ level: 'info', waitForServer: true })
  @LogToLocal({ level: 'debug' })
  private availabilitySnapshot(params: IAvailabilitySnapshotParams) {
    return params;
  }

  public reportAvailabilitySnapshot(
    params: IAvailabilitySnapshotParams,
  ): Promise<void> {
    return this.availabilitySnapshot(params) as unknown as Promise<void>;
  }

  /**
   * Why a flush did or did not send, so an aggregator that goes quiet can be
   * diagnosed from an exported log. Local only: fixed tokens, no user data.
   */
  @LogToLocal({ level: 'debug' })
  public availabilityFlush(reason: string, result: string) {
    return `${reason} -> ${result}`;
  }

  /** Why the network type could not be read. Local only, fixed tokens. */
  @LogToLocal({ level: 'debug' })
  public availabilityNetworkType(reason: string) {
    return `unread: ${reason}`;
  }

  @LogToLocal({ level: 'debug' })
  public start(
    requestType: string,
    method = 'GET',
    path = '/',
    requestId?: string,
  ) {
    const redactedPath = sanitizeLightningDecodePath(path);
    if (redactedPath) return `${requestType}:${method}:${redactedPath}`;
    return `${requestType}:${method}:${
      getRestrictedNetworkLogRoute(path) ?? path
    }, requestId: ${requestId || ''}`;
  }

  // The end line takes no message: a service's message can repeat what it was
  // sent, and the field stays empty.
  @LogToLocal({ level: 'debug' })
  public end({
    requestType,
    method = 'GET',
    path = '/',
    statusCode,
    requestId,
    responseCode = 0,
  }: {
    requestType: string;
    method: string;
    path: string;
    statusCode: number;
    requestId?: string;
    responseCode?: number;
  }) {
    const redactedPath = sanitizeLightningDecodePath(path);
    if (redactedPath)
      return `${requestType}:${method}:${redactedPath}:${numberOrNothing(statusCode)}`;
    const route = getRestrictedNetworkLogRoute(path);
    if (route) {
      return restrictedLine({
        requestType,
        method,
        route,
        statusCode,
        requestId,
        responseCode,
      });
    }
    return `${requestType}:${method}:${path}:${numberOrNothing(
      statusCode,
    )}, requestId: ${requestId || ''}, responseCode: ${numberOrNothing(
      responseCode,
    )}, errorMessage: `;
  }

  @LogToLocal({ level: 'debug' })
  public error({
    requestType,
    method = 'GET',
    path = '/',
    statusCode,
    requestId,
    responseCode = 0,
    errorMessage,
  }: {
    requestType: string;
    method: string;
    path: string;
    statusCode: number;
    requestId?: string;
    responseCode?: number;
    errorMessage?: string;
  }) {
    const redactedPath = sanitizeLightningDecodePath(path);
    if (redactedPath)
      return `${requestType}:${method}:${redactedPath}:${numberOrNothing(statusCode)}`;
    const route = getRestrictedNetworkLogRoute(path);
    if (route) {
      return restrictedLine({
        requestType,
        method,
        route,
        statusCode,
        requestId,
        responseCode,
      });
    }
    return `${requestType}:${method}:${path}:${numberOrNothing(
      statusCode,
    )}, requestId: ${requestId || ''}, responseCode: ${numberOrNothing(
      responseCode,
    )}, errorMessage: ${errorMessage || ''}`;
  }
}
