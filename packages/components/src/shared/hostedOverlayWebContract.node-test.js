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
  getOverlayLayerRoot,
  registerOverlayDismissRequester,
  restoreOverlayEntryFocus,
} = require(join(packageRoot, 'lib/module/web/overlayLayers.js'));

test('keeps hosted overlay roots, focus and Escape in their owning documents', async (t) => {
  const main = new JSDOM('<div id="root"></div>');
  const hosted = new JSDOM('<button>Open</button>');
  const mainDocument = main.window.document;
  const hostedDocument = hosted.window.document;
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    'document',
  );
  globalThis.document = mainDocument;
  t.after(() => {
    main.window.close();
    hosted.window.close();
    if (previousDocument) {
      Object.defineProperty(globalThis, 'document', previousDocument);
    } else {
      delete globalThis.document;
    }
  });

  const mainLayer = getOverlayLayerRoot('modal', mainDocument);
  const hostedLayer = getOverlayLayerRoot('modal', hostedDocument);
  assert.equal(mainLayer.parentNode, mainDocument.body);
  assert.equal(hostedLayer.parentNode, hostedDocument.body);

  const entry = hostedDocument.createElement('div');
  entry.tabIndex = -1;
  entry.setAttribute(ENTRY_ATTRIBUTE, 'hosted-modal');
  hostedLayer.appendChild(entry);
  const opener = hostedDocument.querySelector('button');
  opener.focus();
  focusOverlayEntry(entry);
  assert.equal(hostedDocument.activeElement, entry);
  restoreOverlayEntryFocus(entry);
  assert.equal(hostedDocument.activeElement, opener);

  function pressEscape(owner, options) {
    const { KeyboardEvent } = owner.defaultView;
    return owner.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        cancelable: true,
        ...options,
      }),
    );
  }

  function open(context, owner, id, options) {
    overlayStore.request({
      id,
      blocking: false,
      dismissible: true,
      ...options,
    });
    const reasons = [];
    const removeRequester = registerOverlayDismissRequester(
      id,
      (reason) => {
        reasons.push(reason);
        overlayStore.finalize(id);
      },
      owner,
    );
    const close = () => {
      removeRequester();
      overlayStore.finalize(id);
    };
    context.after(close);
    return { close, reasons };
  }

  await t.test(
    'only dismisses the local top in both opening orders',
    (context) => {
      for (const [first, second] of [
        [mainDocument, hostedDocument],
        [hostedDocument, mainDocument],
      ]) {
        const lower = open(context, first, 'first');
        const other = open(context, second, 'second');
        const localTop = open(context, second, 'local-top');
        assert.equal(pressEscape(first), false);
        assert.deepEqual(lower.reasons, ['back']);
        assert.deepEqual(other.reasons, []);
        assert.deepEqual(localTop.reasons, []);
        assert.equal(pressEscape(first), true);
        assert.equal(pressEscape(second), false);
        assert.deepEqual(localTop.reasons, ['back']);
        assert.deepEqual(other.reasons, []);
        assert.equal(pressEscape(second), false);
        assert.deepEqual(other.reasons, ['back']);
        assert.equal(pressEscape(second), true);
        lower.close();
        localTop.close();
        other.close();
      }
    },
  );

  await t.test(
    'consumes Escape at a nondismissible local blocker',
    (context) => {
      const local = open(context, hostedDocument, 'under-blocker');
      const blocker = open(context, hostedDocument, 'blocker', {
        blocking: true,
        dismissible: false,
      });
      const remote = open(context, mainDocument, 'other-document');
      assert.equal(pressEscape(hostedDocument), false);
      assert.deepEqual(local.reasons, []);
      assert.deepEqual(blocker.reasons, []);
      assert.equal(pressEscape(mainDocument), false);
      assert.deepEqual(remote.reasons, ['back']);
      blocker.close();
      assert.equal(pressEscape(hostedDocument), false);
      assert.deepEqual(local.reasons, ['back']);
    },
  );

  await t.test('preserves IME handling and the app lock', (context) => {
    const local = open(context, hostedDocument, 'hosted');
    assert.equal(pressEscape(mainDocument), true);
    assert.equal(pressEscape(hostedDocument, { isComposing: true }), true);
    assert.equal(pressEscape(hostedDocument, { keyCode: 229 }), true);
    const lock = open(context, mainDocument, 'lock', {
      level: 'lock',
      blocking: true,
      dismissible: false,
    });
    assert.equal(hostedLayer.hidden, true);
    assert.equal(pressEscape(hostedDocument), true);
    assert.deepEqual(local.reasons, []);
    assert.equal(pressEscape(mainDocument), false);
    assert.deepEqual(lock.reasons, []);
    lock.close();
    assert.equal(hostedLayer.hidden, false);
    assert.equal(pressEscape(hostedDocument), false);
    assert.deepEqual(local.reasons, ['back']);
    local.close();
    assert.equal(pressEscape(hostedDocument), true);
  });
});
