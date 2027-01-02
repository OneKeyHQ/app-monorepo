import {
  type IRecentFeatureId,
  RECENT_FEATURE_IDS,
} from '@onekeyhq/shared/src/consts/recentFeatures';
import {
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
  ESettingsTabNames,
} from '@onekeyhq/shared/src/routes';

import {
  RECENT_FEATURE_ROUTES,
  isCategoryFeature,
} from './recentFeatureRoutes';

import type { IRecentFeatureRoute } from './recentFeatureRoutes';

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
  | {
      screen?: string;
      params?: unknown;
      state?: INavigationStateLike;
      name?: string;
    }
  | undefined;

function getRouteKey(route: IRecentFeatureRoute) {
  if ('tab' in route) return `tab:${route.tab}:${route.tabPage}`;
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

const FEATURE_BY_TAB = new Map<string, IRecentFeatureId>(
  RECENT_FEATURE_IDS.flatMap((id) =>
    RECENT_FEATURE_ROUTES[id].flatMap((route) =>
      'tab' in route ? [[route.tab, id] as const] : [],
    ),
  ),
);

function getFocusedRoute(
  state: INavigationStateLike | undefined,
): INavigationRouteLike | undefined {
  return state?.routes[state.index ?? state.routes.length - 1];
}

/**
 * The focused route and those inside it, outermost first. Backup and import
 * pages carry the recovery phrase in their params: read only the target page
 * and the settings category's `name`, and never log or pass on a route.
 */
function getFocusedPath(route: INavigationRouteLike): INavigationRouteLike[] {
  const path = [route];
  let current = route;
  for (;;) {
    let next = getFocusedRoute(current.state);
    if (!next && !current.state) {
      // Until a navigator mounts, its target is in the params only.
      const params = current.params as INestedParams;
      next = params?.screen
        ? { name: params.screen, params: params.params }
        : // A page may have a param of its own called `state`.
          getFocusedRoute(
            Array.isArray(params?.state?.routes) ? params.state : undefined,
          );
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

type IMainPage = { tab: string; name?: string; key?: string };

type IOverlayPage = {
  rootKey?: string;
  // Tells one page from another; `leafKey` is missing until it mounts.
  names: string;
  leafKey?: string;
  feature?: IRecentFeatureId;
  // The settings category the page is, or is inside of.
  category?: IRecentFeatureId;
  // The selected category in a wide settings window.
  settingsTab?: string;
  isSettingsTabRoot?: boolean;
  isFirstSettingsTab?: boolean;
};

function toCategory(id: IRecentFeatureId | undefined) {
  return id && isCategoryFeature(id) ? id : undefined;
}

function getCategoryPageFeature(route: INavigationRouteLike) {
  const { SettingModal } = EModalRoutes;
  const { SettingListSubModal } = EModalSettingRoutes;
  return route.name === SettingListSubModal
    ? FEATURE_BY_ROUTE.get(
        `${SettingModal}:${SettingListSubModal}:${
          (route.params as INestedParams)?.name ?? ''
        }`,
      )
    : undefined;
}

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
    page.category = toCategory(
      (path[1].state?.routes ?? [path[2]])
        .map(getCategoryPageFeature)
        .findLast(Boolean),
    );
    if (leaf.name === EModalSettingRoutes.SettingListSubModal) {
      page.names += `/${(leaf.params as INestedParams)?.name ?? ''}`;
      page.feature = getCategoryPageFeature(leaf);
      return page;
    }
    const settingsTab = path[3]?.name;
    if (
      path[2].name === EModalSettingRoutes.SettingListModal &&
      settingsTab !== undefined
    ) {
      const tabFeature = FEATURE_BY_ROUTE.get(`settings:${settingsTab}`);
      page.settingsTab = settingsTab;
      page.category = toCategory(tabFeature);
      page.isFirstSettingsTab = path[2].state?.routes[0]?.name === settingsTab;
      // The first page of a category has the category's name.
      page.isSettingsTabRoot = leaf.name === settingsTab;
      if (page.isSettingsTabRoot) {
        page.feature = tabFeature;
        return page;
      }
    }
  }
  page.feature = FEATURE_BY_ROUTE.get(`${modal}:${leaf.name}`);
  return page;
}

/**
 * Turns navigation states into the features the user opened, oldest first. The
 * first state is where the app started, and going back to a page is not
 * opening it.
 *
 * A settings category is held back until the user leaves it, and dropped when
 * they go on to a feature inside it: that feature is what they came for.
 */
export function createRecentFeatureTracker() {
  let isStarted = false;
  let previousKeys = new Set<string>();
  let previousOverlay: IOverlayPage | undefined;
  // The page last seen on the tabs without anything above them.
  let shownPage: IMainPage | undefined;
  let heldCategory: IRecentFeatureId | undefined;
  // The category last selected in each open settings window, by root key. It
  // is still selected when a modal above the window, like the global search,
  // closes. Its route key cannot tell: unselected ones are mounted too.
  const selectedTabs = new Map<string, string>();

  const trackMain = (
    route: INavigationRouteLike,
  ): IRecentFeatureId | undefined => {
    const [, tab, page] = getFocusedPath(route);
    if (!tab) return undefined;
    const previous = shownPage;
    shownPage = { tab: tab.name, name: page?.name, key: page?.key };
    if (!previous) return undefined;
    const isSameTab = previous.tab === tab.name;

    const homeFeature = page && FEATURE_BY_ROUTE.get(`home:${page.name}`);
    if (homeFeature) {
      // The same page, now mounted.
      if (isSameTab && previous.name === page.name && !previous.key) {
        return undefined;
      }
      return page.key && previousKeys.has(page.key) ? undefined : homeFeature;
    }
    if (isSameTab) return undefined;
    // A tab that has not mounted and was given no page opens at its first one.
    return page
      ? FEATURE_BY_ROUTE.get(`tab:${tab.name}:${page.name}`)
      : FEATURE_BY_TAB.get(tab.name);
  };

  const isOverlayOpened = (page: IOverlayPage) => {
    const isSameRoot =
      !!previousOverlay &&
      (previousOverlay.rootKey ?? page.rootKey) === page.rootKey;
    if (page.isSettingsTabRoot) {
      // A wide settings window selects its first category by itself, when it
      // opens and when the user goes back.
      return (
        !page.isFirstSettingsTab &&
        selectedTabs.get(page.rootKey ?? '') !== page.settingsTab
      );
    }
    // The same page, now mounted.
    if (isSameRoot && previousOverlay?.names === page.names) return false;
    return !page.leafKey || !previousKeys.has(page.leafKey);
  };

  return (state: INavigationStateLike | undefined): IRecentFeatureId[] => {
    const root = getFocusedRoute(state);
    if (!state || !root) return [];
    const isMain = root.name === ERootRoutes.Main;
    const overlay = isMain ? undefined : readOverlayPage(root);
    const selectedTab = selectedTabs.get(overlay?.rootKey ?? '');
    if (overlay?.settingsTab === ESettingsTabNames.Search && selectedTab) {
      // Clearing the search returns to the category by itself, so the search
      // does not count as leaving it.
      overlay.settingsTab = selectedTab;
      overlay.category = toCategory(
        FEATURE_BY_ROUTE.get(`settings:${selectedTab}`),
      );
    }

    let opened: IRecentFeatureId | undefined;
    if (isMain) {
      opened = trackMain(root);
    } else if (overlay && isStarted && isOverlayOpened(overlay)) {
      opened = overlay.feature;
    }

    const ids: IRecentFeatureId[] = [];
    if (
      heldCategory &&
      (overlay?.category !== heldCategory ||
        overlay.rootKey !== previousOverlay?.rootKey)
    ) {
      ids.push(heldCategory);
      heldCategory = undefined;
    }
    if (opened && isCategoryFeature(opened)) {
      heldCategory = opened;
    } else if (opened) {
      heldCategory = undefined;
      ids.push(opened);
    }

    isStarted = true;
    previousKeys = collectKeys(state);
    previousOverlay = overlay;
    if (overlay?.rootKey && overlay.settingsTab) {
      selectedTabs.set(overlay.rootKey, overlay.settingsTab);
    }
    selectedTabs.forEach((_tab, rootKey) => {
      if (!previousKeys.has(rootKey)) selectedTabs.delete(rootKey);
    });
    return ids;
  };
}
