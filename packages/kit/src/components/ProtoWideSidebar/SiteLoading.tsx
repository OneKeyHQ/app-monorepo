// PROTO(wide-sidebar) — a site loading (12-23): a light along the bottom of the address field, brightest at its
// head (css.ts). It moves only when the site does: asked for, answered, readable, done; in between
// it waits where it is. It listens to the site's view itself: the app's own loading flag stays off through a reload and
// turns on for moves inside a page, which load nothing. Refresh turning into Stop goes by this too.
import { useEffect, useRef, useState } from 'react';

import { webviewRefs } from '../../views/Discovery/utils/explorerUtils';

import type { ILoad } from './SiteLight';
import type { IWebTab } from '../../views/Discovery/types';
import type { IElectronWebView } from '../WebView/types';

const ASKED = 0.1;
const ANSWERED = 0.45;
const READABLE = 0.8;

// Electron has it; the app's type for the view doesn't list it.
type IView = IElectronWebView & { isLoadingMainFrame: () => boolean };

const isLoadingPage = (view: IView) => {
  try {
    return view.isLoadingMainFrame();
  } catch {
    // The view can't be asked before its first page is readable, so it is loading that one.
    return true;
  }
};

export function useSiteLoad(tab: IWebTab) {
  const { id, url } = tab;
  const [load, setLoad] = useState<ILoad>();
  const known = useRef<IView>(undefined);
  useEffect(() => {
    let view: IView | undefined;
    const start = () =>
      setLoad((last) => ({ run: (last?.run ?? 0) + 1, at: ASKED }));
    const reach = (at: number) =>
      setLoad((last) =>
        last && !last.done ? { ...last, at: Math.max(last.at, at) } : last,
      );
    const onStart = (event: Event) => {
      const { isMainFrame, isInPlace } = event as Event & {
        isMainFrame?: boolean;
        isInPlace?: boolean;
      };
      if (isMainFrame && !isInPlace) start();
    };
    const onAnswer = () => reach(ANSWERED);
    const onReadable = () => reach(READABLE);
    // Stopped or failed before there was anything to read, it goes out where it is: a full light would say it loaded.
    const onStop = () =>
      setLoad((last) =>
        last && !last.done
          ? { ...last, at: last.at < READABLE ? last.at : 1, done: true }
          : last,
      );
    // A site just opened gets its view a moment later and nothing here is told, so this looks for it. A blocked site
    // never gets one: the looking ends, and starts again with the next address.
    let timer: ReturnType<typeof setTimeout>;
    const attach = (tries: number) => {
      view = webviewRefs[id]?.innerRef as IView | undefined;
      if (!view) {
        if (tries > 0) timer = setTimeout(() => attach(tries - 1), 50);
        return;
      }
      view.addEventListener('did-start-navigation', onStart);
      view.addEventListener('did-navigate', onAnswer);
      view.addEventListener('dom-ready', onReadable);
      view.addEventListener('did-stop-loading', onStop);
      // Already on its way when this found it.
      if (known.current !== view) {
        known.current = view;
        if (isLoadingPage(view)) start();
      }
    };
    attach(100);
    return () => {
      clearTimeout(timer);
      view?.removeEventListener('did-start-navigation', onStart);
      view?.removeEventListener('did-navigate', onAnswer);
      view?.removeEventListener('dom-ready', onReadable);
      view?.removeEventListener('did-stop-loading', onStop);
    };
  }, [id, url]);
  return load;
}
