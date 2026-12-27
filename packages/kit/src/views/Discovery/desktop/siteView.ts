// The view a site is drawn in, for what listens to it (useSiteLoad.ts, useRealAddress.ts).
import { webviewRefs } from '../utils/explorerUtils';

import type { IElectronWebView } from '../../../components/WebView/types';

// Electron has it; the app's type for the view doesn't list it.
export type IView = IElectronWebView & { isLoadingMainFrame: () => boolean };

// What its did-start-navigation carries.
export type INavigation = Event & {
  isMainFrame?: boolean;
  isInPlace?: boolean;
};

export const isLoadingPage = (view: IView) => {
  try {
    return view.isLoadingMainFrame();
  } catch {
    // The view can't be asked before its first page is readable, so it is loading that one.
    return true;
  }
};

// A site just opened gets its view a moment later and nothing here is told, so this looks for it. A blocked site never
// gets one: the looking ends. What it returns undoes it, and what was done with the view.
export function whenView(id: string, attend: (view: IView) => () => void) {
  let timer: ReturnType<typeof setTimeout>;
  let undo: (() => void) | undefined;
  const look = (tries: number) => {
    const view = webviewRefs[id]?.innerRef as IView | undefined;
    if (view) undo = attend(view);
    else if (tries > 0) timer = setTimeout(() => look(tries - 1), 50);
  };
  look(100);
  return () => {
    clearTimeout(timer);
    undo?.();
  };
}
