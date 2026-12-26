// PROTO(wide-sidebar) — the page of components (Page.tsx) in the app: the same page as on its own (web/), here with the
// window and the glass.
import { useEffect } from 'react';

import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { store } from '../store';

import { SinkPage } from './Page';

import type { ITheme } from './Page';

const shownTheme = (): ITheme =>
  document.body.classList.contains('t_dark') ? 'dark' : 'light';

export function Sink() {
  const [{ theme }] = useSettingsPersistAtom();
  // Going to a page in the sidebar leaves this one, also to the page that lies under it.
  useEffect(() => {
    const leave = ({ target }: MouseEvent) => {
      if ((target as Element).closest?.('.ws-sidebar .ws-row')) {
        store.set({ sink: false });
      }
    };
    document.addEventListener('click', leave, true);
    return () => document.removeEventListener('click', leave, true);
  }, []);
  return (
    <SinkPage
      theme={theme === 'system' ? shownTheme() : theme}
      onTheme={(next) => backgroundApiProxy.serviceSetting.setTheme(next)}
    />
  );
}
