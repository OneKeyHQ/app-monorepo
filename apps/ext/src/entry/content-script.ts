import '@onekeyhq/shared/src/polyfills/polyfillsExtContentScript';

import { shouldInject } from '../content-script/shouldInject';

if (shouldInject()) {
  require('./content-script-init');
}
