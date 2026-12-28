// The app's own frame as the window's first one, before the app's code is there, where there is no passcode to ask for
// (components/src/desktop/startFrame.ts). Only where a start before left what it needs: a first start has the logo of the
// page's html. The app's sidebar takes it away as it comes up; if the app comes up without one, it goes by itself.
import { namesAsked } from '@onekeyhq/components/src/desktop/asked';
import { loadFrame } from '@onekeyhq/components/src/desktop/frameState';
import { GLYPHS } from '@onekeyhq/components/src/desktop/glyphs';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import {
  START_FRAME_CSS,
  START_FRAME_CSS_ID,
  START_FRAME_ID,
  START_FRAME_KEY,
  startFrameHtml,
} from '@onekeyhq/components/src/desktop/startFrame';
import type { IStartFrame } from '@onekeyhq/components/src/desktop/startFrame';
import { MS } from '@onekeyhq/components/src/desktop/tokens';

import {
  fontsOf,
  isRecord,
  isWords,
  onceThereIsABody,
  readColors,
  styleOf,
  themeNow,
} from './firstFrameTools';

const isGlyph = (value: unknown): value is IGlyph =>
  isWords(value) && Object.hasOwn(GLYPHS, value);

const readKept = (): IStartFrame | undefined => {
  try {
    const kept: unknown = JSON.parse(
      localStorage.getItem(START_FRAME_KEY) ?? 'null',
    );
    if (!isRecord(kept) || !Array.isArray(kept.pages)) return undefined;
    const colors = readColors(kept.colors);
    const pages = kept.pages.flatMap((page: unknown) =>
      isRecord(page) && isGlyph(page.glyph) && isWords(page.label)
        ? [
            {
              glyph: page.glyph,
              label: page.label,
              active: page.active === true,
            },
          ]
        : [],
    );
    if (!colors || !pages.length || pages.length < kept.pages.length)
      return undefined;
    const { corner, loadingLabel, letterSpacing, glass, fonts } = kept;
    return {
      pages,
      corner: Array.isArray(corner) ? corner.filter(isGlyph) : [],
      loadingLabel: isWords(loadingLabel) ? loadingLabel : '',
      letterSpacing: isWords(letterSpacing) ? letterSpacing : '',
      glass: glass === true,
      colors: colors as IStartFrame['colors'],
      fonts: isWords(fonts) ? fonts : '',
    };
  } catch {
    return undefined;
  }
};

// How often it looks whether the app is up without a sidebar, and how many times in a row that has to be so. After LAST
// whatever is under it is better seen, as the app may have failed.
const LOOK = 60;
const TIMES = 5;
const LAST = 15_000;

function paint(kept: IStartFrame) {
  const isMac = process.platform === 'darwin';
  const theme = themeNow();
  const { width, collapsed } = loadFrame();
  // The marks the app and the main process set later on; the styles go by them.
  const root = document.documentElement;
  root.style.setProperty('--ws-w', `${width}px`);
  root.toggleAttribute('data-ws-collapsed', collapsed);
  root.toggleAttribute('data-ws-menu', !isMac);
  root.toggleAttribute('data-ws-glass', isMac && kept.glass);

  const css = styleOf(START_FRAME_CSS, START_FRAME_CSS_ID);
  const box = document.createElement('div');
  box.id = START_FRAME_ID;
  box.className = `t_${theme}`;
  box.innerHTML = startFrameHtml(kept, !isMac);
  namesAsked(START_FRAME_CSS).forEach((name) => {
    const color = kept.colors[theme][name];
    if (isWords(color)) box.style.setProperty(name, color);
  });
  box.style.setProperty('--ws-start-tracking', kept.letterSpacing);
  document.head.append(css, fontsOf(kept.fonts));
  document.body.append(box);

  let up = 0;
  const began = Date.now();
  const timer = setInterval(() => {
    if (!box.isConnected) {
      clearInterval(timer);
      return;
    }
    const isUp = !document.querySelector('.onekey-index-html-preload-image');
    up = isUp ? up + 1 : 0;
    if (up < TIMES && Date.now() - began < LAST) return;
    clearInterval(timer);
    box.setAttribute('data-over', '');
    setTimeout(() => {
      box.remove();
      css.remove();
    }, MS.fade);
  }, LOOK);
}

export function paintStartFrame() {
  const kept = readKept();
  if (kept) onceThereIsABody(() => paint(kept));
}
