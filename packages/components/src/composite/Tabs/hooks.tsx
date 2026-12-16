import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

import { useMedia } from '@onekeyhq/components/src/hooks/useStyle';
import {
  isDualScreenDevice,
  useDualScreenWidth,
} from '@onekeyhq/shared/src/modules/DualScreenInfo';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useTabSceneWindow } from '../../hooks/useTabSceneWindow';
import { useIsIpadModalPage } from '../../layouts/Page/hooks';
import { useIPadModalPageWidth } from '../../layouts/Page/iPadModalPageContext';
import {
  DESKTOP_MODE_UI_PAGE_BORDER_WIDTH,
  DESKTOP_MODE_UI_PAGE_MARGIN,
  MIN_SIDEBAR_WIDTH,
} from '../../utils/sidebar';

import { useTabNameContext as useNativeTabNameContext } from './TabNameContext';
import { useFocusedTab } from './useFocusedTab';

import type { useEventEmitter } from './useEventEmitter';

export const useTabNameContext = useNativeTabNameContext;

export const useIsFocusedTab = () => {
  const focusedTab = useFocusedTab();
  const tabName = useTabNameContext();
  return focusedTab === tabName;
};

type IRefreshingFocusedEventMapCore = {
  changeFocused: { data: boolean };
  changeIsRefreshing: { data: { isRefreshing: boolean; isHeader: boolean } };
};

const TabRefreshingFocusedContext = createContext<
  | (ReturnType<
      ReturnType<
        typeof useEventEmitter<IRefreshingFocusedEventMapCore>
      >['create']
    > & {
      initialFocused: boolean;
      setScrollHeaderIsRefreshing: (isRefreshing: boolean) => void;
    })
  | undefined
>(undefined);

export function useTabIsRefreshingFocused() {
  const tabRefreshingFocusedContext = useContext(TabRefreshingFocusedContext);
  // const [isFocused, setIsFocused] = useState(true);
  const [isHeaderRefreshing, setIsHeaderRefreshing] = useState(false);
  const [isFooterRefreshing, setIsFooterRefreshing] = useState(false);
  const overrideSetIsHeaderRefreshing = useCallback(
    (_isRefreshing: boolean) => {
      tabRefreshingFocusedContext?.setScrollHeaderIsRefreshing?.(_isRefreshing);
      setIsHeaderRefreshing(_isRefreshing);
    },
    [tabRefreshingFocusedContext],
  );

  const isFocused = useIsFocusedTab();

  return {
    isFocused,
    isHeaderRefreshing,
    isFooterRefreshing,
    setIsHeaderRefreshing: overrideSetIsHeaderRefreshing,
    setIsFooterRefreshing,
  };
}

export * from './useCurrentTabScrollY';
export * from './useTabsScrollToTop';

const useNativeTabContainerWidth = isDualScreenDevice()
  ? () => {
      const dualScreenWidth = useDualScreenWidth();
      return dualScreenWidth;
    }
  : () => {
      const { width } = useTabSceneWindow();
      const isIpadModalPage = useIsIpadModalPage();
      const ipadModalPageWidth = useIPadModalPageWidth();
      if (isIpadModalPage) {
        return ipadModalPageWidth || 640;
      }
      return width;
    };

export const useTabContainerWidth = platformEnv.isNative
  ? useNativeTabContainerWidth
  : () => {
      const { md } = useMedia();
      return useMemo(() => {
        // Small screen or WebDappMode: no sidebar, use full width
        if (platformEnv.isWebDappMode || md) {
          return `calc(100vw)`;
        }

        // Large screen: subtract sidebar width (always collapsed) and the
        // page's left border; its right border sits past the window's edge.
        return `calc(100vw - ${
          MIN_SIDEBAR_WIDTH +
          DESKTOP_MODE_UI_PAGE_MARGIN +
          DESKTOP_MODE_UI_PAGE_BORDER_WIDTH
        }px)`;
      }, [md]);
    };
