import { RouterScene } from './router';

// secp256k1 private key 1: public, and the shape of an Aptos address.
const HEX = '0'.repeat(63).concat('1');

it.each([
  [`0x${HEX}`, false],
  [HEX, false],
  [`0X${HEX}`, false],
  ['0x2a5bd3b8e5f2c4f3c1d0d4e09a4b3a1f3e5c6d7e', true],
  [`0x${HEX}00`, true],
])('the router log line of %s holds the address: %s', (address, kept) => {
  const scene = new RouterScene();
  const emitLog = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
  scene.pushRoute({ action: 'replaceUrlAccountPage', address });
  const line = JSON.stringify(emitLog.mock.calls[0]);
  expect(line).toContain('replaceUrlAccountPage');
  expect(line.includes(address)).toBe(kept);
});
