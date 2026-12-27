// Keeps the address on the page the site is really on. The app follows a site by its events and passes over one that comes
// within half a second of the last, such as Back pressed on arriving or a site that sends you on twice; the address then
// stayed on the page you had left. Once the site has got somewhere, this asks its view and tells the app the way it is told
// otherwise, so a site that may not be opened is still turned away.
import { useEffect, useRef } from 'react';

import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

import {
  lastNavigationFlags,
  useBrowserAction,
} from '../../../states/jotai/contexts/discovery';

import { isLoadingPage, whenView } from './siteView';

import type { INavigation, IView } from './siteView';
import type { IWebTab } from '../types';

// How long the app takes no other address (onNavigation).
const DEAF_MS = 500;

export function useRealAddress({ id, url }: IWebTab) {
  const { onNavigation } = useBrowserAction().current;
  // On its way elsewhere the view is not asked, but when it gets there, however much is still to load.
  const going = useRef<{ view: IView; isLeaving: boolean }>(undefined);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const undo = whenView(id, (view) => {
      if (going.current?.view !== view) {
        going.current = { view, isLeaving: isLoadingPage(view) };
      }
      const state = going.current;
      const compare = () => {
        if (state.isLeaving) return;
        const real = view.getURL();
        if (
          !/^https?:/i.test(real) ||
          real === url ||
          uriUtils.validateUrl(real) === url
        ) {
          return;
        }
        onNavigation({
          id,
          url: real,
          title: view.getTitle(),
          canGoBack: view.canGoBack(),
          canGoForward: view.canGoForward(),
          // Without it the app does not take the address; the page is there already, so nothing is loaded again.
          loading: true,
          isInPlace: true,
        });
        onNavigation({ id, loading: isLoadingPage(view) });
      };
      const onStart = (event: Event) => {
        const { isMainFrame, isInPlace } = event as INavigation;
        if (isMainFrame && !isInPlace) state.isLeaving = true;
      };
      const later = () => {
        clearTimeout(timer);
        const since = Date.now() - (lastNavigationFlags[id] ?? 0);
        timer = setTimeout(compare, Math.max(0, DEAF_MS - since) + 20);
      };
      const onArrive = () => {
        state.isLeaving = false;
        later();
      };
      later();
      view.addEventListener('did-start-navigation', onStart);
      view.addEventListener('did-navigate', onArrive);
      view.addEventListener('did-navigate-in-page', later);
      view.addEventListener('did-stop-loading', onArrive);
      return () => {
        view.removeEventListener('did-start-navigation', onStart);
        view.removeEventListener('did-navigate', onArrive);
        view.removeEventListener('did-navigate-in-page', later);
        view.removeEventListener('did-stop-loading', onArrive);
      };
    });
    return () => {
      clearTimeout(timer);
      undo();
    };
  }, [id, onNavigation, url]);
}
