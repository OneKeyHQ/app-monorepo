import {
  getUtmParamsFromUrl,
  normalizeUtmValue,
} from '../utils/webOpenInAppLinkCore';

import type {
  IWebOpenAttribution,
  IWebUtmParams,
} from '../utils/webOpenInAppLinkCore';

export type ILoggerUtmParams = IWebUtmParams;
export type ILoggerWebOpenParams = IWebOpenAttribution & ILoggerUtmParams;

const loggerGlobalUtmParams: ILoggerUtmParams = {};
const reportedUtmParamSnapshots = new Set<string>();

export const normalizeLoggerUtmValue = normalizeUtmValue;

function buildReportSnapshot(params: ILoggerUtmParams): string {
  return Object.keys(params)
    .toSorted()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
}

function replaceLoggerGlobalUtmParams(params: ILoggerUtmParams) {
  Object.keys(loggerGlobalUtmParams).forEach((key) => {
    delete loggerGlobalUtmParams[key];
  });
  Object.assign(loggerGlobalUtmParams, params);
}

export const getLoggerUtmParamsFromUrl = getUtmParamsFromUrl;

export function captureLoggerUtmParamsFromUrl(url: string | undefined | null):
  | {
      params: ILoggerUtmParams;
      shouldReport: boolean;
    }
  | undefined {
  const params = getLoggerUtmParamsFromUrl(url);
  // Replace first so a plain URL clears attribution from the previous route.
  replaceLoggerGlobalUtmParams(params);
  if (Object.keys(params).length === 0) {
    return undefined;
  }

  const snapshot = buildReportSnapshot(params);
  const shouldReport = !reportedUtmParamSnapshots.has(snapshot);
  reportedUtmParamSnapshots.add(snapshot);

  return { params, shouldReport };
}

export function getLoggerGlobalUtmParams(): ILoggerUtmParams {
  return { ...loggerGlobalUtmParams };
}
