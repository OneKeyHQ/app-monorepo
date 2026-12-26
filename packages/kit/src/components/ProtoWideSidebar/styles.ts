// PROTO(wide-sidebar) — all of the prototype's styles, in this order, as one sheet: for the app (index.tsx) and for the page
// of components on its own (sink/web).
import { BROWSER_CSS } from '@onekeyhq/components/src/desktop/browserCss';
import { FRAME_CSS } from '@onekeyhq/components/src/desktop/frameCss';
import { SEARCH_CSS } from '@onekeyhq/components/src/desktop/searchCss';
import { FOUNDATION_CSS } from '@onekeyhq/components/src/desktop/styles';

import { CSS } from './css';
import { SINK_CSS } from './sink/css';
import { heldStates } from './sink/held';
import { STAGE_CSS } from './stageCss';

export function putStyles() {
  const style =
    document.getElementById('proto-ws-css') ??
    document.head.appendChild(
      Object.assign(document.createElement('style'), { id: 'proto-ws-css' }),
    );
  style.textContent = heldStates(
    [
      FOUNDATION_CSS,
      FRAME_CSS,
      BROWSER_CSS,
      SEARCH_CSS,
      CSS,
      STAGE_CSS,
      SINK_CSS,
    ].join('\n'),
  );
}
