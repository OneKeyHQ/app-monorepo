// The lock's door as the page's first frame: shut, with the field's own box in its place to be typed into, before the app's
// code is there. The window's preload paints it (apps/desktop/app/libs/lockFirstFrame.ts); the lock takes it away in the frame
// it is there itself (AppStateLockContainer/desktop/firstFrame.ts in kit). It is Door.tsx without what has to wait for the app,
// and firstFrame.test.tsx holds the two together. Strings only: it is in the preload.
import { HEAD } from '../head';
import { SHADOW_VARS } from '../shadows';
import { ROOT_VARS, fillVars } from '../tokens';

import { AIR, MARK_FACE, MARK_KEY, markLight } from './art';
import { LOCK_CSS } from './lockCss';

import type { IHour } from './hours';

export const FIRST_FRAME_ID = 'unl-boot';

// What the door can't know by itself, left in localStorage by the lock before: its words, the app's colors in both themes, as
// it may start in the other, and the app's font. Nothing of the wallet.
export const FIRST_FRAME_KEY = 'ONEKEY_LOCK_FIRST_FRAME';
export type IFirstFrame = {
  label: string;
  loadingLabel: string;
  colors: Record<'light' | 'dark', Record<string, string>>;
  fonts: string;
};

// In sessionStorage, so it lasts as long as the window: the page is only loading again and the app will come back open, which
// it does when it is never to lock by itself. A start of the app is always locked.
export const FIRST_FRAME_SKIP_KEY = 'ONEKEY_LOCK_FIRST_FRAME_SKIP';

const ON = `#${FIRST_FRAME_ID}`;
export const FIRST_FRAME_CSS = `
.onekey-index-html-preload-image { display: none; }
${ON} { ${ROOT_VARS} --ws-head: ${HEAD}px; --ws-font: OneKeySans, ui-sans-serif, system-ui, sans-serif; ${SHADOW_VARS} position: fixed; inset: 0; z-index: var(--ws-layer-first-frame); -webkit-app-region: drag; }
${ON}.t_light { ${fillVars('light')} }
${ON}.t_dark { ${fillVars('dark')} }
${ON}[data-over] { opacity: 0; pointer-events: none; transition: opacity var(--ws-ms-fade) ease-out; }
${LOCK_CSS}`;

// The app's own colors among the names the styles ask for.
export const colorsAsked = () => {
  const own = new Set(
    [...FIRST_FRAME_CSS.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name),
  );
  return [
    ...new Set(
      [...FIRST_FRAME_CSS.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name),
    ),
  ].filter((name) => !own.has(name));
};

export const firstFrameHtml = (hour: IHour) =>
  `<div class="unl" data-booting=""><div class="unl-leaf unl-upper"><div class="unl-pane" data-rest=""><div class="unl-air unl-at" data-hour="${hour}">${AIR}</div></div></div><div class="unl-leaf unl-lower"><i class="unl-ground unl-at" data-hour="${hour}"></i><span class="unl-seam"></span><span class="unl-mark" role="presentation"><i></i><svg viewBox="0 0 100 100" aria-hidden="true"><g>${MARK_FACE}</g><g class="unl-caught unl-at" data-hour="${hour}">${markLight(0)}</g><g>${MARK_KEY}</g></svg></span><div class="unl-asked"><div class="unl-waiting"><input type="password" autocomplete="current-password" spellcheck="false"><span role="progressbar"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg></span></div></div></div><div class="app-region-drag unl-top"></div></div>`;
