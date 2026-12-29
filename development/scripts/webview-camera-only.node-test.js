const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../../node_modules/react-native-webview');
const android = 'android/src/main/java/com/reactnativecommunity/webview';

// Exercise the actual document-start scripts from the patched native sources.
function readScript(file, name) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const start = source.indexOf(`${name} =`);
  assert.notEqual(start, -1, name);
  const end = source.indexOf('";', start);
  assert.ok(end > start);
  return source
    .slice(start, end + 1)
    .match(/"[^"]*"/gu)
    .map((s) => JSON.parse(s))
    .join('');
}

const script = readScript('apple/RNCWebViewImpl.m', 'cameraOnlyScript');

test('both WebViews install the same camera policy', () => {
  assert.equal(
    readScript(`${android}/RNCWebView.java`, 'CAMERA_ONLY_SCRIPT'),
    script,
  );
});

function createFrame() {
  const calls = [];
  class MediaDevices {
    async getUserMedia(constraints) {
      calls.push({ receiver: this, constraints });
      if (!constraints?.video) throw new TypeError('Missing video');
      return 'stream';
    }
  }
  const navigator = {
    webkitGetUserMedia(constraints, success) {
      calls.push({ receiver: this, constraints });
      success('stream');
    },
  };
  const window = {
    MediaDevices,
    Navigator: { prototype: navigator },
    DOMException,
  };
  vm.runInNewContext(script, { ...window, window });
  return { devices: new MediaDevices(), navigator, calls };
}

test('mixed requests retain camera constraints without touching the input or requesting audio', async () => {
  const { devices, calls } = createFrame();
  const video = Object.freeze({ facingMode: { ideal: 'user' } });
  for (const audio of [true, { echoCancellation: true }, false, undefined]) {
    const input = Object.freeze({ video, audio });
    assert.equal(await devices.getUserMedia(input), 'stream');
    const { constraints, receiver } = calls.at(-1);
    assert.equal(receiver, devices);
    assert.equal(constraints.video, video);
    assert.equal(constraints.audio, false);
  }
  assert.equal(calls.length, 4);
});

test('audio-only requests reject before capture and empty requests retain native errors', async () => {
  const { devices, calls } = createFrame();
  for (const audio of [true, {}]) {
    await assert.rejects(devices.getUserMedia({ video: false, audio }), {
      name: 'NotAllowedError',
    });
  }
  assert.equal(calls.length, 0);
  await assert.rejects(devices.getUserMedia({}), TypeError);
});

test('legacy callback API enforces the same policy', async () => {
  const { navigator, calls } = createFrame();
  const request = (constraints) =>
    new Promise((resolve, reject) => {
      navigator.webkitGetUserMedia(constraints, resolve, reject);
    });
  assert.equal(await request({ audio: true, video: true }), 'stream');
  await assert.rejects(request({ audio: true }), { name: 'NotAllowedError' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].receiver, navigator);
  assert.equal(calls[0].constraints.audio, false);
  assert.equal(calls[0].constraints.video, true);
});
