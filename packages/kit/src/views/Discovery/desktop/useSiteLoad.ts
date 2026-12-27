// How far a site has loaded, for the light along the bottom of its address (SiteLight.tsx). It moves only when the site
// does: asked for, answered, readable, done; in between it waits where it is. It listens to the site's view itself: the
// app's own loading flag stays off through a reload and turns on for moves inside a page, which load nothing. Refresh
// turning into Stop goes by this too.
import { useEffect, useRef, useState } from 'react';

import { isLoadingPage, whenView } from './siteView';

import type { ILoad } from './SiteLight';
import type { INavigation, IView } from './siteView';
import type { IWebTab } from '../types';

const ASKED = 0.1;
const ANSWERED = 0.45;
const READABLE = 0.8;

export function useSiteLoad(tab: IWebTab) {
  const { id, url } = tab;
  const [load, setLoad] = useState<ILoad>();
  const known = useRef<IView>(undefined);
  useEffect(() => {
    const start = () =>
      setLoad((last) => ({ run: (last?.run ?? 0) + 1, at: ASKED }));
    const reach = (at: number) =>
      setLoad((last) =>
        last && !last.done ? { ...last, at: Math.max(last.at, at) } : last,
      );
    const onStart = (event: Event) => {
      const { isMainFrame, isInPlace } = event as INavigation;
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
    return whenView(id, (view) => {
      view.addEventListener('did-start-navigation', onStart);
      view.addEventListener('did-navigate', onAnswer);
      view.addEventListener('dom-ready', onReadable);
      view.addEventListener('did-stop-loading', onStop);
      // Already on its way when this found it.
      if (known.current !== view) {
        known.current = view;
        if (isLoadingPage(view)) start();
      }
      return () => {
        view.removeEventListener('did-start-navigation', onStart);
        view.removeEventListener('did-navigate', onAnswer);
        view.removeEventListener('dom-ready', onReadable);
        view.removeEventListener('did-stop-loading', onStop);
      };
    });
  }, [id, url]);
  return load;
}
