// What every story stands in: the app's theme and words, and the desktop's styles.
/* oxlint-disable import-js/order -- Tamagui's styles have to be there before any component is, and the app's before ours. */
import '../../.storybook/injectTamaguiCss';

import '@onekeyhq/components/src/hocs/Provider/web-fonts.css';
import '@onekeyhq/shared/src/web/index.css';

import { NavigationContainer } from '@react-navigation/native';

import { ConfigProvider } from '@onekeyhq/components/src/hocs/Provider';

import { Line } from '../stage/cell';
import { Notes } from '../stage/Notes';
import { putStyles } from '../stage/styles';

import type { Preview } from '@storybook/react-native-web-vite';

const Plain = () => null;

putStyles();

// As the app marks its page.
const wear = (theme: 'light' | 'dark') => {
  document.body.classList.toggle('t_dark', theme === 'dark');
  document.body.classList.toggle('t_light', theme === 'light');
  document.documentElement.style.colorScheme = theme;
};

const preview: Preview = {
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    options: {
      storySort: {
        order: [
          'Overview',
          'Values',
          'Controls',
          'Containers',
          'Window',
          'Browser',
          'Search',
          'Lock',
        ],
      },
    },
  },
  globalTypes: {
    theme: {
      description: 'Theme',
      toolbar: {
        icon: 'contrast',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, { globals, id, parameters, viewMode }) => {
      const theme = globals.theme === 'dark' ? 'dark' : 'light';
      wear(theme);
      const isAlone = viewMode === 'story';
      return (
        <ConfigProvider theme={theme} locale="en-US" HyperlinkText={Plain}>
          {/* The app's pictures of networks ask whether their page is on screen. */}
          <NavigationContainer documentTitle={{ enabled: false }}>
            <div className="sk-stage" data-alone={isAlone ? '' : undefined}>
              {parameters.bare ? (
                <Story />
              ) : (
                // Our own components do not want what shadcn's count on.
                <div
                  className="sk-story sk-in"
                  data-ws-reset={parameters.own ? undefined : ''}
                >
                  {parameters.line ? (
                    <Line>
                      <Story />
                    </Line>
                  ) : (
                    <Story />
                  )}
                </div>
              )}
            </div>
          </NavigationContainer>
          {isAlone ? <Notes key={id} story={id} /> : null}
        </ConfigProvider>
      );
    },
  ],
};

export default preview;
