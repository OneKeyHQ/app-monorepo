interface IMirroredSheet {
  element: HTMLStyleElement | HTMLLinkElement;
  /**
   * Of a sheet whose rules are copied; LOADED_FROM_FILE for one the window
   * loads itself, and STALE to copy the rules again.
   */
  ruleCount: number;
}

const LOADED_FROM_FILE = -1;
const STALE = -2;

function readRules(sheet: CSSStyleSheet): CSSRuleList | undefined {
  try {
    return sheet.cssRules;
  } catch {
    // Another origin's sheet keeps its rules to itself.
    return undefined;
  }
}

/**
 * Media queries as the page's own window answers them. The app lays itself
 * out by that window, in its code as in its styles, and so does the part of
 * it in another, smaller window: a rule for narrow screens must not apply
 * there while the app's code goes by the wide page.
 */
function createPageMedia(pageWindow: Window) {
  const queries = new Map<string, { list: MediaQueryList; matches: boolean }>();
  return {
    matches(query: string) {
      let entry = queries.get(query);
      if (!entry) {
        const list = pageWindow.matchMedia(query);
        entry = { list, matches: list.matches };
        queries.set(query, entry);
      }
      return entry.matches;
    },
    /** Whether an answer given earlier no longer holds. */
    takeChanges() {
      let hasChanges = false;
      for (const entry of queries.values()) {
        if (entry.list.matches !== entry.matches) {
          entry.matches = entry.list.matches;
          hasChanges = true;
        }
      }
      return hasChanges;
    },
  };
}

type IPageMedia = ReturnType<typeof createPageMedia>;

// How the page asks for a sheet's file and checks what it gets: a build's
// sheets carry the hash their content must have.
const SHEET_LOAD_ATTRIBUTES = ['integrity', 'crossorigin', 'referrerpolicy'];

/** The window's copy of a file is asked for and checked as the page's is. */
function copySheetLoadAttributes(
  owner: CSSStyleSheet['ownerNode'],
  link: HTMLLinkElement,
) {
  if (!owner || !('getAttribute' in owner)) return;
  for (const name of SHEET_LOAD_ATTRIBUTES) {
    const value = owner.getAttribute(name);
    if (value !== null) link.setAttribute(name, value);
  }
}

function serializeRules(rules: CSSRuleList, pageMedia: IPageMedia): string {
  let text = '';
  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules[index];
    const { media, cssRules } = rule as Partial<CSSMediaRule>;
    if (media && cssRules) {
      if (pageMedia.matches(media.mediaText)) {
        text += serializeRules(cssRules, pageMedia);
      }
    } else {
      text += `${rule.cssText}\n`;
    }
  }
  return text;
}

/**
 * Gives a window of the page the page's styles and keeps them current. The
 * app adds rules to its sheets as components render, which shows in the
 * sheets only, not in the document, so the window looks for new rules before
 * each of its own frames: what the app renders into it is never drawn
 * unstyled, also while the page itself is in the background.
 */
function mirrorStyleSheets(source: Document, targetWindow: Window) {
  const target = targetWindow.document;
  const mirrors = new Map<CSSStyleSheet, IMirroredSheet>();
  const pageMedia = source.defaultView
    ? createPageMedia(source.defaultView)
    : undefined;
  let frame: number | undefined;
  let isStopped = false;

  const mirrorSheet = (sheet: CSSStyleSheet): IMirroredSheet | undefined => {
    const existing = mirrors.get(sheet);
    const media = sheet.media.mediaText;
    const rules = sheet.href || !pageMedia ? undefined : readRules(sheet);
    if (!rules || !pageMedia) {
      // A sheet from a file finds its fonts and images from where it is.
      if (existing || !sheet.href) return existing;
      const link = target.createElement('link');
      link.rel = 'stylesheet';
      copySheetLoadAttributes(sheet.ownerNode, link);
      link.href = sheet.href;
      if (media) link.media = media;
      const mirrored = { element: link, ruleCount: LOADED_FROM_FILE };
      mirrors.set(sheet, mirrored);
      return mirrored;
    }
    if (existing?.ruleCount === rules.length) return existing;
    const style = existing?.element ?? target.createElement('style');
    style.textContent =
      !media || pageMedia.matches(media)
        ? serializeRules(rules, pageMedia)
        : '';
    const mirrored = { element: style, ruleCount: rules.length };
    mirrors.set(sheet, mirrored);
    return mirrored;
  };

  const sync = () => {
    if (pageMedia?.takeChanges()) {
      for (const mirrored of mirrors.values()) {
        if (mirrored.ruleCount !== LOADED_FROM_FILE) mirrored.ruleCount = STALE;
      }
    }
    const live = new Set<CSSStyleSheet>();
    // In the page's order, which decides between rules of equal weight.
    let previous: Element | undefined;
    for (const sheet of Array.from(source.styleSheets)) {
      const mirrored = mirrorSheet(sheet);
      if (mirrored) {
        live.add(sheet);
        const { element } = mirrored;
        const expected: Element | null = previous
          ? previous.nextElementSibling
          : target.head.firstElementChild;
        if (element !== expected) target.head.insertBefore(element, expected);
        previous = element;
      }
    }
    for (const [sheet, { element }] of mirrors) {
      if (!live.has(sheet)) {
        element.remove();
        mirrors.delete(sheet);
      }
    }
  };

  const tick = () => {
    frame = undefined;
    if (isStopped) return;
    sync();
    frame = targetWindow.requestAnimationFrame(tick);
  };

  sync();
  frame = targetWindow.requestAnimationFrame(tick);

  return () => {
    isStopped = true;
    if (frame !== undefined) targetWindow.cancelAnimationFrame(frame);
    for (const { element } of mirrors.values()) element.remove();
    mirrors.clear();
  };
}

/** What the page's styles key on: its theme, language and direction. */
function mirrorRootAttributes(source: Document, target: Document) {
  const sync = () => {
    for (const { name, value } of Array.from(
      source.documentElement.attributes,
    )) {
      // The window sizes and paints its own root.
      if (name !== 'style') target.documentElement.setAttribute(name, value);
    }
    target.body.className = source.body.className;
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(source.documentElement, { attributes: true });
  observer.observe(source.body, {
    attributes: true,
    attributeFilter: ['class'],
  });
  return () => observer.disconnect();
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/**
 * The app draws an icon as a `<use>` of a symbol, and keeps the symbols it
 * cannot reference from their files in the page's document, which a `<use>`
 * in another document does not reach. The window gets a copy of each, and of
 * those the page takes in later.
 */
function mirrorSvgSymbols(source: Document, target: Document) {
  const sprite = target.createElementNS(SVG_NAMESPACE, 'svg');
  sprite.setAttribute('aria-hidden', 'true');
  sprite.setAttribute('width', '0');
  sprite.setAttribute('height', '0');
  sprite.setAttribute(
    'style',
    'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none',
  );
  target.body.append(sprite);
  const copiedIds = new Set<string>();
  const observedSprites = new Set<Element>();
  let sync = () => {};
  const observer = new MutationObserver(() => sync());
  sync = () => {
    const addedIds = new Set<string>();
    for (const sourceSprite of Array.from(source.body.children)) {
      if (sourceSprite.localName === 'svg') {
        if (!observedSprites.has(sourceSprite)) {
          observedSprites.add(sourceSprite);
          observer.observe(sourceSprite, { childList: true });
        }
        for (const symbol of Array.from(sourceSprite.children)) {
          if (
            symbol.localName === 'symbol' &&
            symbol.id &&
            !copiedIds.has(symbol.id)
          ) {
            copiedIds.add(symbol.id);
            addedIds.add(symbol.id);
            sprite.append(target.importNode(symbol, true));
          }
        }
      }
    }
    if (addedIds.size === 0) return;
    // A reference made before its symbol arrived looks it up again.
    for (const use of Array.from(target.querySelectorAll('use'))) {
      const href = use.getAttribute('href');
      if (href?.startsWith('#') && addedIds.has(href.slice(1))) {
        use.setAttribute('href', href);
      }
    }
  };
  observer.observe(source.body, { childList: true });
  sync();
  return () => {
    observer.disconnect();
    sprite.remove();
  };
}

/**
 * Makes a window of the app's page look as the page does, for what the app
 * renders into it, until the returned function is called.
 */
export function mirrorDocument(
  source: Document,
  targetWindow: Window,
): () => void {
  const stops = [
    mirrorStyleSheets(source, targetWindow),
    mirrorRootAttributes(source, targetWindow.document),
    mirrorSvgSymbols(source, targetWindow.document),
  ];
  return () => stops.forEach((stop) => stop());
}
