import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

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

// The decode route and all that follows it: the invoice is text that a user can
// type. A slash of the route can be doubled, a `\` or encoded.
const LIGHTNING_INVOICE_DECODE_PATH_RE =
  /[/\\]invoices(?:[/\\]|%2f|%5c)+decode(?:[/\\]|%2f|%5c).+/is;

const cutInvoice = (path: string) =>
  path.replace(LIGHTNING_INVOICE_DECODE_PATH_RE, '/invoices/decode');

// Where a request went, as its lines say it. Callers pass the full URL: the cut
// needs its host, and the two checks need its whole path. They do not look at
// the query, which can name another route.
const describeTarget = (url: string, label?: string) => {
  const [given] = url.split(/[?#]/, 1);
  // The invoice is cut before the URL parser and once more after it. The parser
  // resolves a `..`, which can bring out a route (`/invoices/a/../decode/`) and,
  // in the text of an invoice, would move the rest of that text up.
  const parsed = uriUtils.safeParseURL(cutInvoice(given))?.href ?? given;
  return {
    // A line of a request that decodes an invoice holds no request ID.
    isInvoiceDecode: [given, parsed].some((path) =>
      LIGHTNING_INVOICE_DECODE_PATH_RE.test(path),
    ),
    route: getRestrictedNetworkLogRoute(parsed),
    // `label` is fixed words in place of a URL that a line must not name at
    // all. An invoice is dropped wherever it sits in the path.
    target: label ?? uriUtils.sanitizeUrlForRequestLog(cutInvoice(parsed)),
  };
};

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
    label?: string,
  ) {
    const { isInvoiceDecode, route, target } = describeTarget(path, label);
    if (isInvoiceDecode) return `${requestType}:${method}:${target}`;
    return `${requestType}:${method}:${route ?? target}, requestId: ${
      requestId || ''
    }`;
  }

  // The end line takes no message: a service's message can repeat what it was
  // sent, and the field stays empty.
  @LogToLocal({ level: 'debug' })
  public end({
    requestType,
    method = 'GET',
    path = '/',
    label,
    statusCode,
    requestId,
    responseCode = 0,
  }: {
    requestType: string;
    method: string;
    path: string;
    label?: string;
    statusCode: number;
    requestId?: string;
    responseCode?: number;
  }) {
    const { isInvoiceDecode, route, target } = describeTarget(path, label);
    if (isInvoiceDecode)
      return `${requestType}:${method}:${target}:${numberOrNothing(statusCode)}`;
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
    return `${requestType}:${method}:${target}:${numberOrNothing(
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
    label,
    statusCode,
    requestId,
    responseCode = 0,
    errorMessage,
  }: {
    requestType: string;
    method: string;
    path: string;
    label?: string;
    statusCode: number;
    requestId?: string;
    responseCode?: number;
    errorMessage?: string;
  }) {
    const { isInvoiceDecode, route, target } = describeTarget(path, label);
    if (isInvoiceDecode)
      return `${requestType}:${method}:${target}:${numberOrNothing(statusCode)}`;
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
    return `${requestType}:${method}:${target}:${numberOrNothing(
      statusCode,
    )}, requestId: ${requestId || ''}, responseCode: ${numberOrNothing(
      responseCode,
    )}, errorMessage: ${errorMessage || ''}`;
  }
}
