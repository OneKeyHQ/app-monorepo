// PROTO(wide-sidebar) — all of the prototype's styles, in this order, as one sheet.
import { BROWSER_CSS } from '@onekeyhq/components/src/desktop/browserCss';
import { FRAME_CSS } from '@onekeyhq/components/src/desktop/frameCss';
import { SEARCH_CSS } from '@onekeyhq/components/src/desktop/searchCss';
import { FOUNDATION_CSS } from '@onekeyhq/components/src/desktop/styles';

import { CSS } from './css';
import { STAGE_CSS } from './stageCss';

export function putStyles() {
  const style =
    document.getElementById('proto-ws-css') ??
    document.head.appendChild(
      Object.assign(document.createElement('style'), { id: 'proto-ws-css' }),
    );
  style.textContent = [
    FOUNDATION_CSS,
    FRAME_CSS,
    BROWSER_CSS,
    SEARCH_CSS,
    CSS,
    STAGE_CSS,
  ].join('\n');
}
