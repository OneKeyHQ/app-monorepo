import { ANALYTICS_EVENT_PATH } from '@onekeyhq/shared/src/analytics';
import {
  SENTRY_IPC,
  TOKEN_DETAIL_REQUEST_PATH,
} from '@onekeyhq/shared/src/modules3rdParty/sentry/basicOptions';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export const isEnableLogNetwork = (path = '') =>
  !(
    path.includes(ANALYTICS_EVENT_PATH) ||
    (platformEnv.isDesktop && path.includes(SENTRY_IPC))
  );

// A service can repeat what it was sent in its message, and this request can
// carry pasted text that is a private key (see TOKEN_DETAIL_REQUEST_PATH). Its
// log lines keep the method, path, status, request id and response code only.
export const isNetworkLogMessageWithheld = (path = '') =>
  path.includes(TOKEN_DETAIL_REQUEST_PATH);
