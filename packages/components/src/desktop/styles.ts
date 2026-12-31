// What everything in this folder needs on the page: its values as --ws-…, the icons, the components' own styles, and the
// window's frame.
import { ACCOUNT_CSS } from './accountCss';
import { BROWSER_CSS } from './browserCss';
import { DIALOG_CSS } from './dialogCss';
import { FRAME_CSS } from './frameCss';
import { HEAD } from './head';
import { LOCK_CSS } from './lock/lockCss';
import { PASSCODE_CSS } from './passcodeCss';
import { SEARCH_CSS } from './searchCss';
import { SHADOW_VARS } from './shadows';
import { MENU_VARS, ROOT_VARS, fillVars } from './tokens';
import { TW } from './tw';
import { UPDATE_CSS } from './updateCss';

export const FOUNDATION_CSS = `
:root { ${ROOT_VARS} --ws-font: OneKeySans, ui-sans-serif, system-ui, sans-serif; }
:root { --ws-head: ${HEAD}px; --ws-head-tool: calc((var(--ws-head) - 28px) / 2); }
html[data-ws-menu] { ${MENU_VARS} }
/* On the theme's own element, as the app's colors they are made of are. */
.t_light, .t_dark { ${SHADOW_VARS} }
.t_light { ${fillVars('light')} }
.t_dark { ${fillVars('dark')} }
.ws-glyph { display: block; flex-shrink: 0; width: var(--ws-icon); height: var(--ws-icon); }
/* A menu covers the title bar's drag area too, so a click there closes it. */
[data-base-ui-inert] { -webkit-app-region: no-drag; }
${TW}`;

const ID = 'onekey-desktop-look';

// Once for the window, before anything of the frame is drawn.
export function putStyles() {
  const style =
    document.getElementById(ID) ??
    document.head.appendChild(
      Object.assign(document.createElement('style'), { id: ID }),
    );
  style.textContent = [
    FOUNDATION_CSS,
    FRAME_CSS,
    BROWSER_CSS,
    SEARCH_CSS,
    ACCOUNT_CSS,
    PASSCODE_CSS,
    LOCK_CSS,
    DIALOG_CSS,
    UPDATE_CSS,
  ].join('\n');
}
