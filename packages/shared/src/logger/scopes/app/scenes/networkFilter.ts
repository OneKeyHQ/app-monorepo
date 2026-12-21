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

// The Add Token form posts the contract address it was given to this route,
// and on some networks the form takes 32-byte hex, which may be a private key.
export const ACCOUNT_TOKEN_SEARCH_REQUEST_PATH =
  '/wallet/v1/account/token/search';

// These requests can carry pasted text that is a private key: the lookup by
// contract address (see TOKEN_DETAIL_REQUEST_PATH) in the query of its URL, the
// Add Token lookup in its body, and either in whatever a service or a failed
// transport repeats of it. Their log lines hold the fixed route in place of the
// URL they were given, no message, and a status or response code only when it
// is a number. A route counts only as a whole path, so another endpoint whose
// path merely starts with it (`/token/search-batch`) is logged as before.
const RESTRICTED_NETWORK_LOG_ROUTES = [
  TOKEN_DETAIL_REQUEST_PATH,
  ACCOUNT_TOKEN_SEARCH_REQUEST_PATH,
  // The address check: "Look up by address" in universal search posts 32-byte
  // hex, which may be a private key, to it.
  '/wallet/v1/account/validate-address-batch',
];

// The route ends the path or comes before `/`, `?` or `#`.
const hasWholeRoute = (path: string, route: string) => {
  let index = path.indexOf(route);
  while (index !== -1) {
    if (/^(?:[/?#]|$)/.test(path.slice(index + route.length))) {
      return true;
    }
    index = path.indexOf(route, index + 1);
  }
  return false;
};

export const getRestrictedNetworkLogRoute = (path = '') =>
  RESTRICTED_NETWORK_LOG_ROUTES.find((route) => hasWholeRoute(path, route));
