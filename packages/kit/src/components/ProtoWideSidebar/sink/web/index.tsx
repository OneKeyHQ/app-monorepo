// PROTO(wide-sidebar) — the page of components on its own, in a browser (12-25): no wallet and no Electron behind it,
// so any element can be pointed at. Started by desktop-70/tools/components-page.sh. The glass of the sidebar and the window
// only show in the app.
// The app's own start comes first, before any of its code, and its styles before ours.
/* eslint-disable import-js/order */
import '@onekeyhq/shared/src/polyfills';
import '@onekeyhq/components/src/hocs/Provider/web-fonts.css';
import '@onekeyhq/shared/src/web/index.css';

import { useState } from 'react';

import { NavigationContainer } from '@react-navigation/native';
import { Agentation } from 'agentation';
import { createRoot } from 'react-dom/client';

import { ConfigProvider } from '@onekeyhq/components';

import { applyCssVars } from '../../store';
import { putStyles } from '../../styles';
import { SinkPage } from '../Page';

import type { ITheme } from '../Page';

const KEY = '$$components_page_theme';
const Plain = () => null;

putStyles();
applyCssVars();
// The page as wide as the window: there is no sidebar beside it.
document.documentElement.toggleAttribute('data-ws', true);
document.documentElement.toggleAttribute('data-ws-collapsed', true);
document.documentElement.style.setProperty('--ws-left-text-hidden', '16px');
document.title = 'Components';

const stored = (): ITheme =>
  localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
const wear = (theme: ITheme) => {
  document.body.classList.toggle('t_dark', theme === 'dark');
  document.body.classList.toggle('t_light', theme === 'light');
  document.documentElement.style.colorScheme = theme;
};
wear(stored());

function Web() {
  const [theme, setTheme] = useState(stored);
  return (
    <ConfigProvider theme={theme} locale="en-US" HyperlinkText={Plain}>
      {/* The app's pictures of networks ask whether their page is on screen. */}
      <NavigationContainer documentTitle={{ enabled: false }}>
        <SinkPage
          theme={theme}
          onTheme={(next) => {
            localStorage.setItem(KEY, next);
            wear(next);
            setTheme(next);
          }}
        />
      </NavigationContainer>
      <Agentation />
    </ConfigProvider>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Web />);
