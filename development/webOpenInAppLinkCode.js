const fs = require('fs');
const path = require('path');

const swc = require('@swc/core');

const CORE_FILE = path.resolve(
  __dirname,
  '../packages/shared/src/utils/webOpenInAppLinkCore.ts',
);
const GLOBAL_NAME = '__onekeyWebOpenInAppLink';

/**
 * Inline script for index.html.ejs that exposes webOpenInAppLinkCore as
 * `globalThis.__onekeyWebOpenInAppLink`, so the Smart App Banner meta written
 * during head parsing uses the same serializer as the in-page banner.
 */
function readWebOpenInAppLinkCode() {
  const { code } = swc.transformSync(fs.readFileSync(CORE_FILE, 'utf8'), {
    filename: CORE_FILE,
    jsc: {
      parser: { syntax: 'typescript' },
      target: 'es2017',
    },
    module: { type: 'commonjs' },
    sourceMaps: false,
  });
  if (/require\(/u.test(code)) {
    throw new Error(`${CORE_FILE} must not import other modules`);
  }
  const script = [
    '(function () {',
    'var module = { exports: {} };',
    'var exports = module.exports;',
    code,
    `globalThis.${GLOBAL_NAME} = module.exports;`,
    '})();',
  ].join('\n');
  // Never let the inlined code close the surrounding <script>.
  return script.replace(/<\//gu, '<\\/');
}

module.exports = {
  readWebOpenInAppLinkCode,
  WEB_OPEN_IN_APP_LINK_GLOBAL_NAME: GLOBAL_NAME,
};
