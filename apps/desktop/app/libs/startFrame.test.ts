/** @jest-environment jsdom */
import { paintStartFrame } from './startFrame';

// jest maps every `@onekeyhq/components/...` onto one shared mock: here it is the real ones.
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/asked',
  ),
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/frameState',
  ),
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/glyphs',
  ),
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/startFrame',
  ),
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/tokens',
  ),
}));

const KEY = 'ONEKEY_START_FRAME';
const kept = {
  pages: [
    { glyph: 'wallet', label: 'Wallet', active: true },
    { glyph: 'market', label: '<b>Market</b>', active: false },
  ],
  corner: ['gift', 'device'],
  loadingLabel: 'Loading',
  letterSpacing: '0.1px',
  glass: true,
  colors: { light: { '--text': 'black' }, dark: { '--text': 'white' } },
  fonts: '',
};
const keep = (patch: object = {}) =>
  localStorage.setItem(KEY, JSON.stringify({ ...kept, ...patch }));
const frame = () => document.getElementById('ws-start');
const root = document.documentElement;
const platform = Object.getOwnPropertyDescriptor(process, 'platform');
const runOn = (value: string) =>
  Object.defineProperty(process, 'platform', { ...platform, value });

beforeEach(() => {
  jest.useFakeTimers();
  // jsdom can't read all of the styles, and says so.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  localStorage.clear();
  document.head.innerHTML = '';
  document.body.innerHTML = '<img class="onekey-index-html-preload-image">';
  [...root.attributes].forEach(({ name }) => root.removeAttribute(name));
  globalThis.matchMedia = jest
    .fn()
    .mockReturnValue({ matches: false }) as unknown as typeof matchMedia;
  runOn('darwin');
});
afterEach(() => {
  if (platform) Object.defineProperty(process, 'platform', platform);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it.each([
  ['nothing', null],
  ['no JSON', '<b>'],
  ['nothing in it', 'null'],
  ['no pages', JSON.stringify({ ...kept, pages: [] })],
  ['no colors', JSON.stringify({ ...kept, colors: undefined })],
  [
    'an icon this window does not know',
    JSON.stringify({ ...kept, pages: [{ glyph: 'toString', label: 'New' }] }),
  ],
])('leaves the logo when the last start left %s', (_name, value) => {
  if (value !== null) localStorage.setItem(KEY, value);
  paintStartFrame();
  expect(frame()).toBeNull();
  expect(document.head.childElementCount).toBe(0);
  expect(root.attributes).toHaveLength(0);
});

it('paints the pages by their names, as text, and nothing to press', () => {
  keep();
  paintStartFrame();
  const rows = [...(frame()?.querySelectorAll('.ws-list .ws-row') ?? [])];
  expect(rows.map((row) => row.textContent)).toEqual([
    'Wallet',
    '<b>Market</b>',
  ]);
  expect(rows.map((row) => row.hasAttribute('data-active'))).toEqual([
    true,
    false,
  ]);
  expect(frame()?.querySelectorAll('.ws-foot .ws-row')).toHaveLength(2);
  expect(
    [...(frame()?.querySelectorAll('button') ?? [])].every((button) =>
      button.closest('[inert]'),
    ),
  ).toBe(true);
});

it('is as wide as the sidebar was left, and hidden if that was', () => {
  localStorage.setItem(
    '$onekey_desktop_frame',
    JSON.stringify({ width: 260, collapsed: true }),
  );
  // An older app may have kept the width it had then.
  keep({ colors: { light: { '--ws-w': '200px' }, dark: {} } });
  paintStartFrame();
  expect(root.style.getPropertyValue('--ws-w')).toBe('260px');
  expect(frame()?.style.getPropertyValue('--ws-w')).toBe('');
  expect(root.hasAttribute('data-ws-collapsed')).toBe(true);
});

it.each([
  ['darwin', true, false],
  ['win32', false, true],
  ['linux', false, true],
])('has glass or the menu as the window on %s does', (name, glass, menu) => {
  runOn(name);
  keep();
  paintStartFrame();
  expect(root.hasAttribute('data-ws-glass')).toBe(glass);
  expect(root.hasAttribute('data-ws-menu')).toBe(menu);
  expect(Boolean(frame()?.querySelector('.ws-window-menu'))).toBe(menu);
});

it('follows the app’s theme, not the system’s', () => {
  localStorage.setItem('ONEKEY_THEME_PRELOAD', 'dark');
  keep();
  paintStartFrame();
  expect(frame()?.className).toBe('t_dark');
  expect(frame()?.style.getPropertyValue('--text')).toBe('white');
});

it('waits for the app, and goes by itself when that comes without a sidebar', () => {
  keep();
  paintStartFrame();
  jest.advanceTimersByTime(3000);
  expect(frame()).not.toBeNull();
  document.querySelector('.onekey-index-html-preload-image')?.remove();
  jest.advanceTimersByTime(600);
  expect(frame()).toBeNull();
  expect(document.getElementById('ws-start-css')).toBeNull();
});

it('does not cover an app that never comes up', () => {
  keep();
  paintStartFrame();
  jest.advanceTimersByTime(16_000);
  expect(frame()).toBeNull();
});
