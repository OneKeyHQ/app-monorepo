const assert = require('node:assert/strict');
const { dirname, join } = require('node:path');
const test = require('node:test');

const { JSDOM } = require('jsdom');

const packageRoot = dirname(
  require.resolve('@onekeyfe/react-native-native-overlay/package.json'),
);
const { overlayStore } = require(
  join(packageRoot, 'lib/module/OverlayStore.js'),
);
const {
  ENTRY_ATTRIBUTE,
  focusOverlayEntry,
  getOverlayHostDocumentLayerRoot,
  getOverlayLayerRoot,
  registerOverlayDismissRequester,
  restoreOverlayEntryFocus,
} = require(join(packageRoot, 'lib/module/web/overlayLayers.js'));

test('keeps layer roots, focus and Escape in the hosted overlay document', (t) => {
  const main = new JSDOM('<div id="root"></div>');
  const hosted = new JSDOM('<button>Open</button>');
  const mainDocument = main.window.document;
  const hostedDocument = hosted.window.document;
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    'document',
  );
  globalThis.document = mainDocument;
  const overlayId = 'hosted-modal';
  t.after(() => {
    overlayStore.finalize(overlayId);
    main.window.close();
    hosted.window.close();
    if (previousDocument) {
      Object.defineProperty(globalThis, 'document', previousDocument);
    } else {
      delete globalThis.document;
    }
  });

  const mainLayer = getOverlayLayerRoot('modal');
  const hostedLayer = getOverlayHostDocumentLayerRoot('modal', hostedDocument);
  assert.equal(mainLayer.parentNode, mainDocument.body);
  assert.equal(hostedLayer.parentNode, hostedDocument.body);

  const entry = hostedDocument.createElement('div');
  entry.tabIndex = -1;
  entry.setAttribute(ENTRY_ATTRIBUTE, overlayId);
  hostedLayer.appendChild(entry);
  const opener = hostedDocument.querySelector('button');
  opener.focus();
  focusOverlayEntry(entry);
  assert.equal(hostedDocument.activeElement, entry);
  restoreOverlayEntryFocus(entry);
  assert.equal(hostedDocument.activeElement, opener);

  overlayStore.request({ id: overlayId, blocking: false, dismissible: true });
  const reasons = [];
  t.after(
    registerOverlayDismissRequester(overlayId, (reason) =>
      reasons.push(reason),
    ),
  );
  const pressEscape = (window) =>
    window.document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }),
    );
  assert.equal(pressEscape(main.window), true);
  assert.deepEqual(reasons, []);
  assert.equal(pressEscape(hosted.window), false);
  assert.deepEqual(reasons, ['back']);
});
