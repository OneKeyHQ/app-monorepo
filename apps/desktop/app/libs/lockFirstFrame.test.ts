/** @jest-environment jsdom */
import { paintLockFirstFrame } from './lockFirstFrame';

// jest maps every `@onekeyhq/components/...` onto one shared mock: here it is the real ones.
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/asked',
  ),
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/lock/firstFrame',
  ),
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/lock/hours',
  ),
  ...jest.requireActual<object>(
    '../../../../packages/components/src/desktop/tokens',
  ),
}));

const KEY = 'ONEKEY_LOCK_FIRST_FRAME';
const kept = {
  label: 'Enter your passcode',
  loadingLabel: 'Loading',
  colors: { light: { '--text': 'black' }, dark: { '--text': 'white' } },
  fonts: '',
};
const door = () => document.getElementById('unl-boot');
const field = () => door()?.querySelector('input');
const press = (key: string) =>
  field()?.dispatchEvent(new KeyboardEvent('keydown', { key }));

beforeEach(() => {
  jest.useFakeTimers();
  // jsdom can't read all of the styles, and says so.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  localStorage.clear();
  sessionStorage.clear();
  document.head.innerHTML = '';
  document.body.innerHTML = '<img class="onekey-index-html-preload-image">';
  globalThis.matchMedia = jest
    .fn()
    .mockReturnValue({ matches: false }) as unknown as typeof matchMedia;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it.each([
  ['nothing', null],
  ['no JSON', '<b>'],
  ['nothing in it', 'null'],
  ['no colors', JSON.stringify({ ...kept, colors: undefined })],
  ['one theme', JSON.stringify({ ...kept, colors: { light: {} } })],
])('paints nothing when the last start left %s', (_name, value) => {
  if (value !== null) localStorage.setItem(KEY, value);
  paintLockFirstFrame();
  expect(door()).toBeNull();
  expect(document.head.childElementCount).toBe(0);
});

it('paints nothing when the page loads again and the app comes back open', () => {
  localStorage.setItem(KEY, JSON.stringify(kept));
  sessionStorage.setItem('ONEKEY_LOCK_FIRST_FRAME_SKIP', '1');
  paintLockFirstFrame();
  expect(door()).toBeNull();
  // The next start of the app is locked again.
  expect(localStorage.getItem(KEY)).not.toBeNull();
});

it('paints the door and can be typed into at once', () => {
  localStorage.setItem(KEY, JSON.stringify(kept));
  paintLockFirstFrame();
  expect(document.activeElement).toBe(field());
  expect(field()?.placeholder).toBe(kept.label);
  expect(field()?.type).toBe('password');
  press('a');
  expect(field()?.dataset.sent).toBeUndefined();
  press('Enter');
  expect(field()?.dataset.sent).toBe('');
});

it.each([
  ['dark', false, 'dark'],
  ['light', true, 'light'],
  ['system', true, 'dark'],
  ['system', false, 'light'],
])('with the theme %s and the system dark %s it is %s', (theme, dark, is) => {
  localStorage.setItem(KEY, JSON.stringify(kept));
  localStorage.setItem('ONEKEY_THEME_PRELOAD', theme);
  jest
    .mocked(globalThis.matchMedia)
    .mockReturnValue({ matches: dark } as MediaQueryList);
  paintLockFirstFrame();
  expect(door()?.className).toBe(`t_${is}`);
  expect(door()?.style.getPropertyValue('--text')).toBe(
    is === 'dark' ? 'white' : 'black',
  );
});

it('puts what was left in as words, never as markup', () => {
  const label = '"><img src=x onerror=alert(1)>';
  localStorage.setItem(KEY, JSON.stringify({ ...kept, label }));
  paintLockFirstFrame();
  expect(field()?.placeholder).toBe(label);
  expect(door()?.querySelector('img')).toBeNull();
});

it('stays while the app is on its way, however long', () => {
  localStorage.setItem(KEY, JSON.stringify(kept));
  paintLockFirstFrame();
  jest.advanceTimersByTime(60_000);
  expect(door()).not.toBeNull();
});

it('stays for the lock to take away', () => {
  localStorage.setItem(KEY, JSON.stringify(kept));
  paintLockFirstFrame();
  document.querySelector('.onekey-index-html-preload-image')?.remove();
  document.body.insertAdjacentHTML('beforeend', '<div class="unl"></div>');
  jest.advanceTimersByTime(5000);
  expect(door()).not.toBeNull();
  expect(localStorage.getItem(KEY)).not.toBeNull();
});

it('goes by itself, and for good, when the app comes up without a lock', () => {
  localStorage.setItem(KEY, JSON.stringify(kept));
  paintLockFirstFrame();
  document.querySelector('.onekey-index-html-preload-image')?.remove();
  jest.advanceTimersByTime(240);
  expect(door()?.hasAttribute('data-over')).toBe(false);
  jest.advanceTimersByTime(60);
  expect(door()?.hasAttribute('data-over')).toBe(true);
  jest.advanceTimersByTime(1000);
  expect(door()).toBeNull();
  expect(localStorage.getItem(KEY)).toBeNull();
});
