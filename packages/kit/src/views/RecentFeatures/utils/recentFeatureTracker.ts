import {
  type IRecentFeatureId,
  RECENT_FEATURE_IDS,
} from '@onekeyhq/shared/src/consts/recentFeatures';
import {
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

import { RECENT_FEATURE_ROUTES } from './recentFeatureRoutes';

import type { IRecentFeatureRoute } from './recentFeatureRoutes';

export type IRecentFeatureUse = {
  id: IRecentFeatureId;
  // The settings category this page was opened from, recorded just before.
  supersedes?: IRecentFeatureId;
};

type INavigationRouteLike = {
  key?: string;
  name: string;
  params?: unknown;
  state?: INavigationStateLike;
};

export type INavigationStateLike = {
  index?: number;
  routes: INavigationRouteLike[];
};

type INestedParams =
  | { screen?: string; params?: unknown; name?: string }
  | undefined;

function getRouteKey(route: IRecentFeatureRoute) {
  if ('tab' in route) return `tab:${route.tab}`;
  if ('homePage' in route) return `home:${route.homePage}`;
  if ('settingsTab' in route) return `settings:${route.settingsTab}`;
  const page = `${route.modal}:${route.screen}`;
  return 'params' in route ? `${page}:${route.params.name}` : page;
}

const FEATURE_BY_ROUTE = new Map<string, IRecentFeatureId>(
  RECENT_FEATURE_IDS.flatMap((id) =>
    RECENT_FEATURE_ROUTES[id].map((route) => [getRouteKey(route), id] as const),
  ),
);

// Settings categories, which lead to other features.
const CATEGORY_FEATURES = new Set(
  RECENT_FEATURE_IDS.filter((id) =>
    RECENT_FEATURE_ROUTES[id].some((route) => 'params' in route),
  ),
);

function getFocusedRoute(
  state: INavigationStateLike | undefined,
): INavigationRouteLike | undefined {
  return state?.routes[state.index ?? state.routes.length - 1];
}

/**
 * The focused route and those inside it, outermost first. Backup and import
 * pages carry the recovery phrase in their params: read only `screen` and the
 * settings category's `name`, and never log or pass on a route.
 */
function getFocusedPath(route: INavigationRouteLike): INavigationRouteLike[] {
  const path = [route];
  let current = route;
  for (;;) {
    let next = getFocusedRoute(current.state);
    if (!next && !current.state) {
      // Until a navigator mounts, its target is in the params only.
      const params = current.params as INestedParams;
      if (params?.screen) {
        next = { name: params.screen, params: params.params };
      }
    }
    if (!next) return path;
    path.push(next);
    current = next;
  }
}

function collectKeys(
  state: INavigationStateLike | undefined,
  keys = new Set<string>(),
) {
  state?.routes.forEach((route) => {
    if (route.key) keys.add(route.key);
    collectKeys(route.state, keys);
  });
  return keys;
}

type IOverlayPage = {
  rootKey?: string;
  // Tells one page from another; `leafKey` is missing until it mounts.
  names: string;
  leafKey?: string;
  feature?: IRecentFeatureId;
  // In a wide settings window: the selected category, and whether the entry
  // that opened settings asked for one.
  settingsTab?: string;
  isSettingsTabRequested?: boolean;
  isSettingsTabRoot?: boolean;
};

function readOverlayPage(root: INavigationRouteLike): IOverlayPage {
  const path = getFocusedPath(root);
  const leaf = path[path.length - 1];
  const modal = path[1]?.name;
  const page: IOverlayPage = {
    rootKey: root.key,
    names: path.map(({ name }) => name).join('/'),
    leafKey: leaf.key,
  };
  if (path.length < 3) return page;

  if (modal === EModalRoutes.SettingModal) {
    if (leaf.name === EModalSettingRoutes.SettingListSubModal) {
      const category = (leaf.params as INestedParams)?.name ?? '';
      page.names += `/${category}`;
      page.feature = FEATURE_BY_ROUTE.get(`${modal}:${leaf.name}:${category}`);
      return page;
    }
    const settingsTab = path[3]?.name;
    if (
      path[2].name === EModalSettingRoutes.SettingListModal &&
      settingsTab !== undefined
    ) {
      page.settingsTab = settingsTab;
      page.isSettingsTabRequested = !!(path[2].params as INestedParams)?.screen;
      // The first page of a category has the category's name.
      page.isSettingsTabRoot = leaf.name === settingsTab;
      if (page.isSettingsTabRoot) {
        page.feature = FEATURE_BY_ROUTE.get(`settings:${settingsTab}`);
        return page;
      }
    }
  }
  page.feature = FEATURE_BY_ROUTE.get(`${modal}:${leaf.name}`);
  return page;
}

/**
 * Turns navigation states into the features the user opened. The first state
 * is where the app started, and going back to a page is not opening it.
 */
export function createRecentFeatureTracker() {
  let isStarted = false;
  let previousKeys = new Set<string>();
  let previousOverlay: IOverlayPage | undefined;
  // The tab last seen without anything above it.
  let shownTab: string | undefined;

  const trackMain = (route: INavigationRouteLike): IRecentFeatureUse[] => {
    const [, tab, page] = getFocusedPath(route);
    if (!tab) return [];
    const previousTab = shownTab;
    shownTab = tab.name;
    if (previousTab === undefined) return [];
    if (tab.name === ETabRoutes.Home) {
      const id = page && FEATURE_BY_ROUTE.get(`home:${page.name}`);
      const isNew = !page?.key || !previousKeys.has(page.key);
      return id && isNew ? [{ id }] : [];
    }
    const id = FEATURE_BY_ROUTE.get(`tab:${tab.name}`);
    return id && previousTab !== tab.name ? [{ id }] : [];
  };

  const isOverlayOpened = (page: IOverlayPage) => {
    const isSameRoot =
      !!previousOverlay &&
      (previousOverlay.rootKey ?? page.rootKey) === page.rootKey;
    if (page.settingsTab !== undefined && page.isSettingsTabRoot) {
      if (!isSameRoot || previousOverlay?.settingsTab === undefined) {
        // A wide settings window selects a category by itself.
        return !!page.isSettingsTabRequested;
      }
      return previousOverlay.settingsTab !== page.settingsTab;
    }
    // The same page, now mounted.
    if (isSameRoot && previousOverlay?.names === page.names) return false;
    return !page.leafKey || !previousKeys.has(page.leafKey);
  };

  const trackOverlay = (page: IOverlayPage): IRecentFeatureUse[] => {
    const id = page.feature;
    if (!id || !isOverlayOpened(page)) return [];
    const from = previousOverlay?.feature;
    const isFromCategory =
      !!from &&
      from !== id &&
      previousOverlay?.rootKey === page.rootKey &&
      CATEGORY_FEATURES.has(from) &&
      !CATEGORY_FEATURES.has(id);
    return [isFromCategory ? { id, supersedes: from } : { id }];
  };

  return (state: INavigationStateLike | undefined): IRecentFeatureUse[] => {
    const root = getFocusedRoute(state);
    if (!state || !root) return [];
    const isMain = root.name === ERootRoutes.Main;
    const overlay = isMain ? undefined : readOverlayPage(root);

    let uses: IRecentFeatureUse[] = [];
    if (isMain) {
      uses = trackMain(root);
    } else if (overlay && isStarted) {
      uses = trackOverlay(overlay);
    }
    isStarted = true;
    previousKeys = collectKeys(state);
    previousOverlay = overlay;
    return uses;
  };
}
