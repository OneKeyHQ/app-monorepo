// Under the app's first screen lies the window itself: on a Mac with glass that shows through the sidebar, so the screen is
// clear and each page has its own color.
import { useMemo } from 'react';
import type { ComponentProps } from 'react';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { RootStackNavigator as SharedNavigator } from './RootStackNavigator.tsx';

import type { IRootStackNavigatorConfig } from './RootStackNavigator';
import type { IScreenOptionsInfo } from './types';
import type { ParamListBase } from '@react-navigation/routers';

export type { IRootStackNavigatorConfig } from './RootStackNavigator';

const CLEAR = { backgroundColor: 'transparent' };

export function RootStackNavigator<
  RouteName extends string,
  P extends ParamListBase,
>({ config, ...rest }: ComponentProps<typeof SharedNavigator<RouteName, P>>) {
  const clearFirst = useMemo(
    () =>
      config.map((route: IRootStackNavigatorConfig<RouteName, P>) =>
        route.initialRoute
          ? {
              ...route,
              options: (info: IScreenOptionsInfo<any>) => ({
                ...(typeof route.options === 'function'
                  ? route.options(info as never)
                  : route.options),
                cardStyle: CLEAR,
              }),
            }
          : route,
      ),
    [config],
  );
  return <SharedNavigator config={clearFirst} {...rest} />;
}
