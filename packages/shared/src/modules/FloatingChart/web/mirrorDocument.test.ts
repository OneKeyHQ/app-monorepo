/** @jest-environment jsdom */

import { mirrorDocument } from './mirrorDocument';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Another window of the page: a document and its frames. */
function createTargetWindow() {
  const targetDocument = document.implementation.createHTMLDocument('');
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  const targetWindow = {
    document: targetDocument,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      nextFrame += 1;
      frames.set(nextFrame, callback);
      return nextFrame;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  } as unknown as Window;
  return {
    targetWindow,
    targetDocument,
    frames,
    nextFrame: () => {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(0));
    },
  };
}

function addStyle(text: string, media = '') {
  const style = document.createElement('style');
  style.textContent = text;
  document.head.append(style);
  // A browser's sheet has its element's media; the test environment's has none.
  Object.defineProperty(style.sheet, 'media', { value: { mediaText: media } });
  return style;
}

const styleTexts = (target: Document) =>
  Array.from(target.head.querySelectorAll('style'), (style) =>
    (style.textContent ?? '').replace(/\s+/g, ' ').trim(),
  );

describe('mirroring the page into another of its windows', () => {
  // What the page's own window answers to each media query.
  let pageMedia: Record<string, boolean>;
  const originalMatchMedia = Object.getOwnPropertyDescriptor(
    globalThis,
    'matchMedia',
  );

  beforeEach(() => {
    pageMedia = {};
    Object.defineProperty(globalThis, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        get matches() {
          return pageMedia[query] ?? false;
        },
      }),
    });
  });

  afterEach(() => {
    if (originalMatchMedia) {
      Object.defineProperty(globalThis, 'matchMedia', originalMatchMedia);
    } else {
      Reflect.deleteProperty(globalThis, 'matchMedia');
    }
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    document.body.className = '';
    document.documentElement.removeAttribute('lang');
  });

  it('copies the style sheets in their order and the rules added later', () => {
    const first = addStyle('.first { color: red; }');
    const second = addStyle('.second { color: blue; }');
    // A browser lists the sheets in the order of their elements; the test
    // environment lists them as they were made.
    const sheets = [first.sheet, second.sheet];
    const source = {
      styleSheets: sheets,
      defaultView: globalThis,
      documentElement: document.documentElement,
      body: document.body,
    } as unknown as Document;
    const { targetWindow, targetDocument, nextFrame } = createTargetWindow();
    const stop = mirrorDocument(source, targetWindow);
    expect(styleTexts(targetDocument)).toEqual([
      '.first {color: red;}',
      '.second {color: blue;}',
    ]);

    // As the app does for a component it renders: in the sheet, not in the
    // document.
    second.sheet?.insertRule('.third { color: green; }', 1);
    const between = addStyle('.between { color: black; }');
    sheets.splice(1, 0, between.sheet);
    expect(styleTexts(targetDocument)).toHaveLength(2);
    nextFrame();
    expect(styleTexts(targetDocument)).toEqual([
      '.first {color: red;}',
      '.between {color: black;}',
      '.second {color: blue;} .third {color: green;}',
    ]);

    sheets.splice(1, 1);
    nextFrame();
    expect(styleTexts(targetDocument)).toEqual([
      '.first {color: red;}',
      '.second {color: blue;} .third {color: green;}',
    ]);

    stop();
    expect(styleTexts(targetDocument)).toEqual([]);
    second.sheet?.insertRule('.late { color: grey; }', 0);
    nextFrame();
    expect(styleTexts(targetDocument)).toEqual([]);
  });

  it('answers media queries as the page does, not as the smaller window would', () => {
    pageMedia['(min-width: 768px)'] = true;
    addStyle(
      '.row { display: flex; } @media (min-width: 768px) { .row { flex-direction: row; } } @media (max-width: 767px) { .row { flex-direction: column; } }',
    );
    addStyle('.print { display: none; }', 'print');
    const { targetWindow, targetDocument, nextFrame } = createTargetWindow();
    mirrorDocument(document, targetWindow);
    // Unconditional: the window's own width must not decide.
    expect(styleTexts(targetDocument)).toEqual([
      '.row {display: flex;} .row {flex-direction: row;}',
      '',
    ]);

    // The page gets narrow, and the app lays itself out anew, here too.
    pageMedia['(min-width: 768px)'] = false;
    pageMedia['(max-width: 767px)'] = true;
    nextFrame();
    expect(styleTexts(targetDocument)).toEqual([
      '.row {display: flex;} .row {flex-direction: column;}',
      '',
    ]);
  });

  it('lets the window load the sheets that come from files', () => {
    const sheet = {
      href: 'https://app.test/static/css/main.css',
      media: { mediaText: '' },
      get cssRules(): CSSRuleList {
        throw new DOMException('Not allowed', 'SecurityError');
      },
    };
    const source = {
      styleSheets: [sheet],
      defaultView: globalThis,
      documentElement: document.documentElement,
      body: document.body,
    } as unknown as Document;
    const { targetWindow, targetDocument, nextFrame } = createTargetWindow();
    mirrorDocument(source, targetWindow);
    nextFrame();
    const links = targetDocument.head.querySelectorAll('link');
    expect(links).toHaveLength(1);
    expect(links[0].rel).toBe('stylesheet');
    expect(links[0].href).toBe('https://app.test/static/css/main.css');
    expect(links[0].hasAttribute('integrity')).toBe(false);
    expect(links[0].hasAttribute('crossorigin')).toBe(false);
  });

  it('has the window check a sheet from a file as the page does', () => {
    const owner = document.createElement('link');
    owner.rel = 'stylesheet';
    owner.setAttribute('integrity', 'sha384-pageSheetHash');
    owner.setAttribute('crossorigin', 'anonymous');
    owner.setAttribute('referrerpolicy', 'no-referrer');
    const sheet = {
      href: 'https://static.test/css/main.css',
      media: { mediaText: '' },
      ownerNode: owner,
      get cssRules(): CSSRuleList {
        throw new DOMException('Not allowed', 'SecurityError');
      },
    };
    const source = {
      styleSheets: [sheet],
      defaultView: globalThis,
      documentElement: document.documentElement,
      body: document.body,
    } as unknown as Document;
    const { targetWindow, targetDocument } = createTargetWindow();
    mirrorDocument(source, targetWindow);
    const [link] = Array.from(targetDocument.head.querySelectorAll('link'));
    expect(link.href).toBe('https://static.test/css/main.css');
    // Without the hash the window would take whatever the file holds by then.
    expect(link.getAttribute('integrity')).toBe('sha384-pageSheetHash');
    expect(link.getAttribute('crossorigin')).toBe('anonymous');
    expect(link.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('follows the theme and language of the page', async () => {
    document.documentElement.lang = 'en';
    document.body.className = 'app t_light';
    const { targetWindow, targetDocument } = createTargetWindow();
    targetDocument.documentElement.style.height = '100%';
    const stop = mirrorDocument(document, targetWindow);
    expect(targetDocument.documentElement.lang).toBe('en');
    expect(targetDocument.body.className).toBe('app t_light');

    document.body.className = 'app t_dark';
    document.documentElement.lang = 'ja';
    await Promise.resolve();
    expect(targetDocument.body.className).toBe('app t_dark');
    expect(targetDocument.documentElement.lang).toBe('ja');
    // The window keeps the size of its own root.
    expect(targetDocument.documentElement.style.height).toBe('100%');

    stop();
    document.body.className = 'app t_light';
    await Promise.resolve();
    expect(targetDocument.body.className).toBe('app t_dark');
  });

  it('copies the icon symbols a use element cannot reach across documents', async () => {
    const addSymbol = (sprite: Element, id: string) => {
      const symbol = document.createElementNS(SVG_NAMESPACE, 'symbol');
      symbol.id = id;
      symbol.append(document.createElementNS(SVG_NAMESPACE, 'path'));
      sprite.append(symbol);
    };
    const sprite = document.createElementNS(SVG_NAMESPACE, 'svg');
    document.body.append(sprite);
    addSymbol(sprite, 'icon-a');

    const { targetWindow, targetDocument } = createTargetWindow();
    const stop = mirrorDocument(document, targetWindow);
    const symbolIds = () =>
      Array.from(targetDocument.querySelectorAll('symbol'), ({ id }) => id);
    expect(symbolIds()).toEqual(['icon-a']);
    expect(targetDocument.querySelector('symbol path')).not.toBeNull();

    // An icon the app draws in the window before its symbol has loaded.
    const use = targetDocument.createElementNS(SVG_NAMESPACE, 'use');
    use.setAttribute('href', '#icon-b');
    targetDocument.body.append(use);
    const setAttribute = jest.spyOn(use, 'setAttribute');
    addSymbol(sprite, 'icon-b');
    await Promise.resolve();
    expect(symbolIds()).toEqual(['icon-a', 'icon-b']);
    expect(setAttribute).toHaveBeenCalledWith('href', '#icon-b');

    // A sprite the page starts later.
    const laterSprite = document.createElementNS(SVG_NAMESPACE, 'svg');
    addSymbol(laterSprite, 'icon-c');
    document.body.append(laterSprite);
    await Promise.resolve();
    expect(symbolIds()).toEqual(['icon-a', 'icon-b', 'icon-c']);

    stop();
    expect(symbolIds()).toEqual([]);
  });
});
