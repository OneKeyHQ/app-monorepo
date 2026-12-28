import type { ComponentType } from 'react';

import type { IStackNavigationOptions } from '@onekeyhq/components/src/layouts/Navigation';
import type { ITabSubNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';

import { BasicSubSettingsModalStack } from './basicSubSettingsModalStack';

/**
 * Every settings pane hosts the same sub stack: the pane's own screen plus
 * the shared settings modal routes. Built here so the platform-resolved modal
 * stack and its config cast live in exactly one place.
 */
export function buildSubSettingsPaneStack(
  name: string,
  component: ComponentType<any>,
  rootOptions?: IStackNavigationOptions,
): ITabSubNavigatorConfig<string, any>[] {
  return [
    rootOptions
      ? { name, component, options: rootOptions }
      : { name, component },
    ...(BasicSubSettingsModalStack as unknown as ITabSubNavigatorConfig<
      string,
      any
    >[]),
  ];
}

/**
 * Header of a link pane's first screen. A link pane shows a page built for the
 * settings modal stack, which lays its content out below an opaque header. As
 * the first screen of the pane's stack it would get the root tab's iOS 26
 * Liquid Glass header, which content runs under, so the page's first rows sat
 * behind the title. It gets the modal stack's opaque header instead, as the
 * pane's pushed screens already do. Earlier iOS root headers are opaque.
 */
export function resolveLinkPaneRootOptions({
  isNativeIOS26Plus,
  bgColor,
}: {
  isNativeIOS26Plus: boolean;
  bgColor: string;
}): IStackNavigationOptions | undefined {
  if (!isNativeIOS26Plus) {
    return undefined;
  }
  return {
    headerTransparent: false,
    headerStyle: { backgroundColor: bgColor },
    // As in the modal stack: no top scroll edge blur under an opaque header.
    scrollEdgeEffects: { top: 'hidden' },
  };
}
