import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import type { IMarketTokenKLineResponse } from '@onekeyhq/shared/types/marketV2';

import { getTradingViewNativeMarketRequestTokenKey } from '../TradingViewNative/data/getTradingViewNativeSource';

export interface IMarketKLineRequest {
  interval: string;
  networkId: string;
  timeFrom: number;
  timeTo: number;
  tokenAddress: string;
}

// The chart asks for the time it mounts at, a moment after the tap. Candles
// read this long before are still the latest ones for its first picture.
const EARLY_REQUEST_MAX_AGE_SECONDS = 10;

// The first request of the chart that is about to open, sent ahead of its
// page. Only the last one is kept: a newer tap replaces the page to open.
let earlyRequest:
  | {
      request: IMarketKLineRequest;
      response: Promise<IMarketTokenKLineResponse>;
    }
  | undefined;

function canAnswerMarketKLineRequest(
  early: IMarketKLineRequest,
  request: IMarketKLineRequest,
) {
  const age = request.timeTo - early.timeTo;
  return (
    getTradingViewNativeMarketRequestTokenKey(early) ===
      getTradingViewNativeMarketRequestTokenKey(request) &&
    early.interval === request.interval &&
    age >= 0 &&
    age <= EARLY_REQUEST_MAX_AGE_SECONDS &&
    Math.abs(request.timeFrom - early.timeFrom) <= EARLY_REQUEST_MAX_AGE_SECONDS
  );
}

/**
 * Sends the request a chart will make when it mounts. Nobody waits for it yet,
 * so it shows no error: one that fails before the chart asks is forgotten, and
 * the chart sends its own.
 */
export function sendMarketKLineRequestEarly(request: IMarketKLineRequest) {
  if (
    earlyRequest &&
    canAnswerMarketKLineRequest(earlyRequest.request, request)
  ) {
    return;
  }
  const sent = {
    request,
    response: backgroundApiProxy.serviceMarketV2.fetchMarketTokenKline({
      ...request,
      autoHandleError: false,
      autoToast: false,
    }),
  };
  earlyRequest = sent;
  const forget = () => {
    if (earlyRequest === sent) {
      earlyRequest = undefined;
    }
  };
  // With `autoHandleError` off, an API error resolves without candles.
  sent.response.then((data) => {
    if (!Array.isArray(data?.points)) forget();
  }, forget);
}

// The early request asked for no toast. With `autoHandleError` off, the only
// failure that raises one is an HTTP 403.
function showErrorToast(error: unknown) {
  const requestError = error as IOneKeyError | undefined;
  if (requestError?.httpStatusCode === 403) {
    requestError.autoToast = true;
    errorToastUtils.showToastOfError(requestError);
  }
}

/**
 * Takes over the matching early request, once, or sends the request. A chart
 * that took one over handles its failure like that of its own request, with
 * the toast unless it asked for none.
 */
export function fetchMarketTokenKLine({
  autoHandleError,
  autoToast,
  ...request
}: IMarketKLineRequest & {
  autoHandleError?: boolean;
  autoToast?: boolean;
}): Promise<IMarketTokenKLineResponse> {
  if (
    earlyRequest &&
    canAnswerMarketKLineRequest(earlyRequest.request, request)
  ) {
    const { response } = earlyRequest;
    earlyRequest = undefined;
    if (autoToast !== false) {
      response.catch(showErrorToast);
    }
    return response;
  }
  return backgroundApiProxy.serviceMarketV2.fetchMarketTokenKline({
    ...request,
    autoHandleError,
    autoToast,
  });
}

export function clearMarketKLineEarlyRequest() {
  earlyRequest = undefined;
}
