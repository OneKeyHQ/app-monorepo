// PROTO(wide-sidebar) — all of the prototype's styles, in this order, as one sheet: for the app (index.tsx) and for the page
// of components on its own (sink/web).
import { CSS } from './css';
import { SEARCH_CSS } from './search/css';
import { TW } from './shadcn/tw';
import { SINK_CSS } from './sink/css';
import { heldStates } from './sink/held';
import { STAGE_CSS } from './stageCss';
import { STRIP_CSS } from './tabStripCss';

export function putStyles() {
  const style =
    document.getElementById('proto-ws-css') ??
    document.head.appendChild(
      Object.assign(document.createElement('style'), { id: 'proto-ws-css' }),
    );
  style.textContent = heldStates(
    [CSS, STAGE_CSS, SEARCH_CSS, TW, STRIP_CSS, SINK_CSS].join('\n'),
  );
}
