// The bar on top of a page in the window's frame. It is about the one page under it: which page this is, and what acts on
// all of it. Before anything goes in it, ask in this order; the first yes is where it goes:
//   1. The same on every page?                    The sidebar.
//   2. About one part of the page?                In the page, beside what it affects.
//   3. Changes or acts on the whole page?         Here, and not in the page as well.
//   4. None of these (promotions, explanations)?  Nowhere permanent.
// Left is where you are, only when nothing else says so: an opened page has back and its name; the pages in the sidebar
// have nothing, as the sidebar already marks them. Nothing to say leaves it empty.
// Windows opened over a page (modals, onboarding) keep the app's shared header.
import { memo, useCallback } from 'react';
import type { ReactNode } from 'react';

import { useMedia } from '@onekeyhq/components/src/hooks/useStyle';

import { BackTool } from '../../../desktop/parts';
import { WINDOW_BUTTONS } from '../../../desktop/windowButtons';
import { useIsDesktopModeUIInTabPages } from '../../../hooks';
import { SizableText } from '../../../primitives';
import { DesktopDragZoneBox } from '../../DesktopDragZoneBox';

import HeaderSearchBar from './HeaderSearchBar';
// @ts-ignore The explicit extension reaches the shared file instead of this one.
import SharedHeaderView from './HeaderView.tsx';

import type { IOnekeyStackHeaderProps } from './HeaderScreenOptions';
import type { IStackHeaderProps } from '../ScreenProps';

type IProps = IStackHeaderProps & IOnekeyStackHeaderProps;

// What a page gives its header may use hooks, so each has a component of its own to run in.
function Slot({ render }: { render: () => ReactNode }) {
  return render();
}

function PageBar({ back, options, navigation }: IProps) {
  const {
    title,
    headerLeft,
    headerRight,
    headerTitle,
    headerShown = true,
    headerShadowVisible,
    headerSearchBarOptions,
  } = options;
  const canGoBack = back !== undefined;
  const isOpened = (navigation.getState()?.index ?? 0) > 0;
  const goBack = useCallback(() => {
    if (canGoBack) {
      navigation.goBack();
    } else {
      navigation.getParent()?.goBack();
    }
  }, [canGoBack, navigation]);
  const left = useCallback(
    () => headerLeft?.({ canGoBack, onPress: goBack }) ?? null,
    [canGoBack, goBack, headerLeft],
  );
  const fill = useCallback(
    () =>
      typeof headerTitle === 'function'
        ? (headerTitle({ children: title ?? '' }) as ReactNode)
        : null,
    [headerTitle, title],
  );
  const right = useCallback(
    () =>
      (typeof headerRight === 'function'
        ? headerRight({ canGoBack })
        : headerRight) as ReactNode,
    [canGoBack, headerRight],
  );

  if (!headerShown) return null;
  const hasFill = typeof headerTitle === 'function';
  const name = typeof headerTitle === 'string' ? headerTitle : title;
  const backTool = isOpened ? <BackTool onClick={goBack} /> : null;
  const search = headerSearchBarOptions;
  return (
    <DesktopDragZoneBox>
      <header
        className="ws-bar ws-page-bar"
        data-fill={hasFill ? '' : undefined}
        data-line={headerShadowVisible ? '' : undefined}
        style={WINDOW_BUTTONS}
      >
        {headerLeft ? <Slot render={left} /> : backTool}
        {(isOpened || headerLeft) && name && !hasFill ? (
          <h1 className="ws-title">
            <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
              {name}
            </SizableText>
          </h1>
        ) : null}
        {hasFill ? (
          <div className="ws-bar-fill">
            <Slot render={fill} />
          </div>
        ) : (
          <span className="ws-page-gap" />
        )}
        {search ? (
          <div className="ws-bar-search app-region-no-drag">
            <HeaderSearchBar
              autoFocus={search.autoFocus}
              placeholder={search.placeholder}
              onChangeText={search.onChangeText}
              onSearchTextChange={search.onSearchTextChange}
              onBlur={search.onBlur}
              onFocus={search.onFocus}
              onSearchButtonPress={search.onSearchButtonPress}
              addOns={search.addOns}
              searchBarInputValue={search.searchBarInputValue}
            />
          </div>
        ) : null}
        {headerRight ? (
          <div className="ws-page-tools">
            <Slot render={right} />
          </div>
        ) : null}
      </header>
    </DesktopDragZoneBox>
  );
}

function HeaderView(props: IProps) {
  const { gtMd } = useMedia();
  const isTabPage = useIsDesktopModeUIInTabPages();
  const { isModelScreen, isOnboardingScreen, isWebViewScreen } = props;
  if (isWebViewScreen) {
    // Lies over the page beside the sidebar, so with the sidebar hidden it starts at the window's edge.
    return (
      <div className="ws-web-view-bar">
        <SharedHeaderView {...props} />
      </div>
    );
  }
  return gtMd && isTabPage && !isModelScreen && !isOnboardingScreen ? (
    <PageBar {...props} />
  ) : (
    <SharedHeaderView {...props} />
  );
}

export default memo(HeaderView);

export { NavBackButton, NavCloseButton } from './HeaderBackButton';
