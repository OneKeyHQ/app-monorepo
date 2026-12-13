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

// This request can carry pasted text that is a private key (see
// TOKEN_DETAIL_REQUEST_PATH): in the query of its URL, and in whatever a
// service or a failed transport repeats of it. Its log lines hold this fixed
// route in place of the URL they were given, no message, and a status or
// response code only when it is a number.
export const getRestrictedNetworkLogRoute = (path = '') =>
  path.includes(TOKEN_DETAIL_REQUEST_PATH)
    ? TOKEN_DETAIL_REQUEST_PATH
    : undefined;
