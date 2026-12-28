// The app's half of the window's first frame (components/src/desktop/startFrame.ts): the sidebar takes it away, and leaves
// what the next start needs for it.
import { useEffect, useLayoutEffect } from 'react';

import { namesAsked } from '@onekeyhq/components/src/desktop/asked';
import {
  START_FRAME_CSS,
  START_FRAME_CSS_ID,
  START_FRAME_ID,
  START_FRAME_KEY,
} from '@onekeyhq/components/src/desktop/startFrame';
import type { IStartFrame } from '@onekeyhq/components/src/desktop/startFrame';

import { lookNow } from './lookNow';

// Once the start itself is out of the way.
const LEAVE_AFTER = 1500;

export function useStartFrame({
  pages,
  corner,
  loadingLabel,
}: Pick<IStartFrame, 'pages' | 'corner' | 'loadingLabel'>) {
  // In the same frame the sidebar is there, the first one goes, and the logo it kept out of sight with it.
  useLayoutEffect(() => {
    const first = document.getElementById(START_FRAME_ID);
    if (!first) return;
    document.querySelector('.onekey-index-html-preload-image')?.remove();
    first.remove();
    document.getElementById(START_FRAME_CSS_ID)?.remove();
  }, []);

  // As text, so that it is only left again when something in it is another.
  const parts = JSON.stringify({ pages, corner, loadingLabel });
  useEffect(() => {
    const timer = setTimeout(() => {
      const label = document.querySelector('.ws-list > .ws-row .ws-label');
      const next: IStartFrame = {
        ...(JSON.parse(parts) as Pick<
          IStartFrame,
          'pages' | 'corner' | 'loadingLabel'
        >),
        letterSpacing: label ? getComputedStyle(label).letterSpacing : 'normal',
        glass: document.documentElement.hasAttribute('data-ws-glass'),
        ...lookNow(namesAsked(START_FRAME_CSS)),
      };
      localStorage.setItem(START_FRAME_KEY, JSON.stringify(next));
    }, LEAVE_AFTER);
    return () => clearTimeout(timer);
  }, [parts]);
}
