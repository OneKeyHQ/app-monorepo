const assert = require('node:assert/strict');
const { dirname, join } = require('node:path');
const test = require('node:test');

const { JSDOM } = require('jsdom');

const packageRoot = dirname(
  require.resolve('@onekeyfe/react-native-native-list/package.json'),
);
const { emptyNativeListSnapshot, validateSnapshot } = require(
  join(packageRoot, 'lib/module/validation.js'),
);
const { NativeListWebEngine } = require(
  join(packageRoot, 'lib/module/web/NativeListWebEngine.js'),
);

function identityRow(key, fields = {}) {
  return {
    type: 'identity',
    key,
    title: key,
    height: 60,
    leading: { kind: 'token' },
    ...fields,
  };
}

function snapshot(rows, transitionId) {
  return {
    ...emptyNativeListSnapshot(),
    rows,
    ...(transitionId && { structuralTransition: { id: transitionId } }),
  };
}

const disabledSwap = {
  kind: 'button',
  label: 'Swap',
  actionKey: 'swap',
  disabled: true,
  hoverActionKey: 'swap-disabled-reason',
};

test('keeps both sets of identity fields in a production snapshot', () => {
  const row = identityRow('stock', {
    leading: {
      kind: 'image',
      image: { uri: '/stock.png', width: 32, height: 32 },
      fallbackText: 'S',
      fallbackTextSize: 16,
      fallbackTextBackgroundColor: '#334455',
    },
    style: { leadingInset: 36, leadingActionSize: 16 },
    hoverSubtitle: {
      text: '2 tokens',
      images: [{ uri: '/network.png', width: 16, height: 16 }],
    },
    trailing: [disabledSwap],
  });
  const [normalized] = validateSnapshot(snapshot([row])).rows;
  assert.deepEqual(normalized.leading, row.leading);
  assert.deepEqual(normalized.style, row.style);
  assert.deepEqual(normalized.hoverSubtitle, row.hoverSubtitle);
  assert.deepEqual(normalized.trailing, row.trailing);
});

function mountList(t, initialSnapshot, callbacks = {}) {
  const { window } = new JSDOM('<main></main>', { pretendToBeVisual: true });
  const host = window.document.querySelector('main');
  const { Node, Element, HTMLElement } = globalThis;
  Object.assign(globalThis, {
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
  });
  const animations = [];
  window.HTMLElement.prototype.animate = function animate(keyframes, options) {
    const animation = { cancel: () => animation.oncancel?.() };
    animations.push({ element: this, keyframes, options, animation });
    return animation;
  };
  const engine = new NativeListWebEngine(
    host,
    initialSnapshot,
    callbacks,
    false,
  );
  t.after(() => {
    engine.destroy();
    window.close();
    Object.assign(globalThis, { Node, Element, HTMLElement });
  });
  return { window, host, engine, animations };
}

test('animates opening and closing a group inside the list', (t) => {
  const header = identityRow('stock', {
    groupId: 'group:stock',
    groupPosition: 'single',
  });
  const token = identityRow('network-token', {
    groupId: 'group:stock',
    groupPosition: 'last',
    style: { leadingInset: 36 },
  });
  const tail = identityRow('other');
  const collapsed = [header, tail];
  const expanded = [{ ...header, groupPosition: 'first' }, token, tail];
  const { host, engine, animations } = mountList(t, snapshot(collapsed));
  const liveToken = () =>
    host.querySelector('[data-native-list-row-key="network-token"]');
  assert.equal(liveToken(), null);

  engine.applySnapshot(snapshot(expanded, 'open'));
  const shown = liveToken();
  assert.ok(shown);
  assert.equal(
    shown.firstElementChild.firstElementChild.style.flexBasis,
    '36px',
  );
  const opening = animations.find(
    ({ element, keyframes }) => element === shown && keyframes[0]?.clipPath,
  );
  assert.equal(opening?.options.composite, 'add');

  const closingStart = animations.length;
  engine.applySnapshot(snapshot(collapsed, 'close'));
  assert.equal(liveToken(), null);
  assert.equal(shown.isConnected, true);
  assert.equal(shown.hasAttribute('inert'), true);
  const closing = animations
    .slice(closingStart)
    .find(
      ({ element, keyframes }) => element === shown && keyframes[0]?.clipPath,
    );
  assert.equal(closing?.options.fill, 'forwards');
  closing.animation.onfinish();
  assert.equal(shown.isConnected, false);
});

test('a disabled Swap button emits its hover reason and suppresses its action', (t) => {
  const actions = [];
  const { window, host } = mountList(
    t,
    snapshot([identityRow('token', { trailing: [disabledSwap] })]),
    { onRowAction: ({ actionKey }) => actions.push(actionKey) },
  );
  const button = host.querySelector('button[aria-label="Swap"]');
  assert.ok(button?.disabled);
  button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(actions, []);
  button.dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true }));
  assert.deepEqual(actions, ['swap-disabled-reason']);
});

test('shows both token letters in an activity row after a broken image', (t) => {
  const row = {
    type: 'activity',
    key: 'swap',
    title: 'Swap',
    height: 68,
    leading: {
      kind: 'token',
      image: {
        uri: '/missing.png',
        width: 24,
        height: 24,
        loadingStrategy: 'static',
      },
      fallbackText: 'S',
      fallbackTextSize: 13,
      fallbackTextColor: '#FFFFFF',
      fallbackTextBackgroundColor: '#222222',
    },
    secondaryLeading: {
      kind: 'token',
      fallbackText: 'W',
      fallbackTextSize: 13,
      fallbackTextColor: '#FFFFFF',
      fallbackTextBackgroundColor: '#222222',
    },
  };
  const { window, host } = mountList(t, snapshot([row]));
  const letters = () => [
    ...host.querySelectorAll('.ok-native-list-visual-fallback'),
  ];
  assert.deepEqual(
    letters().map((letter) => letter.textContent),
    ['W'],
  );
  const image = host.querySelector('.ok-native-list-visual-main');
  assert.ok(image);
  image.dispatchEvent(new window.Event('error'));
  assert.equal(image.isConnected, false);
  assert.deepEqual(
    letters().map((letter) => letter.textContent),
    ['S', 'W'],
  );
  assert.deepEqual(
    letters().map((letter) => letter.style.fontSize),
    ['13px', '13px'],
  );
  assert.deepEqual(
    letters().map((letter) => letter.style.backgroundColor),
    ['rgb(34, 34, 34)', 'rgb(34, 34, 34)'],
  );
});
