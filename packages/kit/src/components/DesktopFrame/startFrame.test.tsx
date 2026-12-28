/** @jest-environment jsdom */
import { act, render, renderHook } from '@testing-library/react';

import { Row, Tool } from '@onekeyhq/components/src/desktop/parts';
import { startFrameHtml } from '@onekeyhq/components/src/desktop/startFrame';
import type { IStartFrame } from '@onekeyhq/components/src/desktop/startFrame';

import { useStartFrame } from './startFrame';

// jest maps every `@onekeyhq/components/...` onto one shared mock: here it is the real ones.
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<object>('../../../../components/src/desktop/asked'),
  ...jest.requireActual<object>('../../../../components/src/desktop/parts'),
  ...jest.requireActual<object>(
    '../../../../components/src/desktop/startFrame',
  ),
}));
jest.mock('../../../../components/src/desktop/tip', () => ({
  Tip: ({ children }: { children: unknown }) => children,
}));
jest.mock('../../../../components/src/primitives/SizeableText', () => ({
  SizableText: ({
    className,
    children,
  }: {
    className?: string;
    children?: string;
  }) => <span className={className}>{children}</span>,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));

const KEY = 'ONEKEY_START_FRAME';
const parts: Pick<IStartFrame, 'pages' | 'corner' | 'loadingLabel'> = {
  pages: [
    { glyph: 'wallet', label: 'Wallet', active: true },
    { glyph: 'market', label: 'Market', active: false },
  ],
  corner: ['device'],
  loadingLabel: 'Loading',
};

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});
afterEach(() => {
  jest.useRealTimers();
});

// What a screen reader or a hand would want of the real ones is not in the picture of them.
const shape = (element: Element | null) => {
  const copy = element?.cloneNode(true) as Element;
  [copy, ...copy.querySelectorAll('*')].forEach((one) =>
    ['aria-current', 'aria-label'].forEach((name) => one.removeAttribute(name)),
  );
  return copy.outerHTML;
};

it('is made of the same parts as the sidebar', () => {
  const first = document.createElement('div');
  first.innerHTML = startFrameHtml(parts, false);
  const { container } = render(
    <>
      <Row label="Wallet" glyph="wallet" active />
      <Row label="Market" glyph="market" />
      <Row label="Device" glyph="device" iconOnly />
      <Tool label="Hide sidebar" glyph="sidebar" className="ws-toggle" />
    </>,
  );
  const [wallet, market, device, toggle] = container.children;
  device.querySelector('.ws-label')?.remove();
  const rows = first.querySelectorAll('.ws-row');
  expect(shape(rows[0])).toBe(shape(wallet));
  expect(shape(rows[1])).toBe(shape(market));
  expect(shape(rows[2])).toBe(shape(device));
  expect(shape(first.querySelector('.ws-toggle'))).toBe(shape(toggle));
});

it('takes the first frame away as the sidebar comes, and the logo with it', () => {
  document.head.innerHTML = '<style id="ws-start-css"></style>';
  document.body.innerHTML =
    '<img class="onekey-index-html-preload-image"><div id="ws-start"></div>';
  renderHook(() => useStartFrame(parts));
  expect(document.body.childElementCount).toBe(1);
  expect(document.getElementById('ws-start')).toBeNull();
  expect(document.getElementById('ws-start-css')).toBeNull();
  expect(document.querySelector('.onekey-index-html-preload-image')).toBeNull();
});

it('leaves the logo to the app where there was no first frame', () => {
  document.body.innerHTML = '<img class="onekey-index-html-preload-image">';
  renderHook(() => useStartFrame(parts));
  expect(
    document.querySelector('.onekey-index-html-preload-image'),
  ).not.toBeNull();
});

it('leaves the parts that are always the same for the next start, once it has settled', () => {
  const { rerender } = renderHook((props) => useStartFrame(props), {
    initialProps: parts,
  });
  expect(localStorage.getItem(KEY)).toBeNull();
  act(() => {
    jest.advanceTimersByTime(1600);
  });
  const left = JSON.parse(localStorage.getItem(KEY) ?? '{}') as IStartFrame;
  expect(left).toMatchObject(parts);
  expect(Object.keys(left).toSorted()).toEqual([
    'colors',
    'corner',
    'fonts',
    'glass',
    'letterSpacing',
    'loadingLabel',
    'pages',
  ]);

  // In another language they are called something else.
  const pages = [{ ...parts.pages[0], label: '錢包' }];
  rerender({ ...parts, pages });
  act(() => {
    jest.advanceTimersByTime(1600);
  });
  expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toMatchObject({
    pages,
  });
});

it('leaves the app’s fonts, and not once more those it was left', () => {
  const face = (from: string) =>
    `@font-face { font-family: Brand; font-weight: 400; src: url("${from}"); }`;
  document.head.innerHTML = `<style>${face('app.ttf')}</style><style id="ws-first-fonts">${face('kept.ttf')}</style>`;
  document.documentElement.style.setProperty('--ws-font', 'Brand, sans-serif');
  // jsdom has the rule, not its name.
  Object.assign(globalThis, {
    CSSFontFaceRule: document.styleSheets[0].cssRules[0].constructor,
  });
  renderHook(() => useStartFrame(parts));
  jest.advanceTimersByTime(1600);
  const { fonts } = JSON.parse(
    localStorage.getItem(KEY) ?? '{}',
  ) as IStartFrame;
  expect(fonts).toContain('app.ttf');
  expect(fonts).not.toContain('kept.ttf');
});
