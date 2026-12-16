import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { Keyboard, PixelRatio, View, useWindowDimensions } from 'react-native';
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { useScrollView, useTheme } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import type { HostInstance, LayoutChangeEvent, ViewStyle } from 'react-native';

// The sheet is as tall as its content up to 85 % of the screen; past that the content scrolls inside it. On a hardware
// wallet it stops at 81 %, so the device's prompt at the top never covers it (S6.4).
const MAX_SCREEN_SHARE = 0.85;
const HARDWARE_MAX_SCREEN_SHARE = 0.81;
// Before the page has measured itself, the sheet opens at about the height of the confirmation's skeleton on a phone
// (S1.1): its body, the sheet's header and the footer's button, without iOS's room under the button. The skeleton has no
// Show more line.
const OPENING_HEIGHT = 312;
// The sheet's first page is laid out once before iOS adds its header; its first view waits this long at most for the
// layout that follows. The header comes some 70 ms later, but a page that takes the sheet over while it is still rising
// (a site's request after the page it lands on) gets its header only once the sheet is up, about half a second later.
const FIRST_LAYOUT_HOLD_MS = 800;
// iOS 26 floats a sheet 8 pt in from the screen's edges by drawing it smaller: the page keeps the screen's width and is
// drawn at (width - 16) / width.
const FLOAT_INSET = 8;
// The footer's button stays out of the screen's bottom inset, clear of the home indicator. This is the least room under it
// where there is none: in a floating sheet as much as at its sides, in one attached to the screen's bottom a bit more.
const FLOAT_FOOTER_MIN_BOTTOM = 20;
const FOOTER_MIN_BOTTOM = 27;
// With the keyboard up, iOS docks the sheet on it, edge to edge, and lifts it at most to the status bar; under the page
// it keeps this strip above the keyboard.
const KEYBOARD_DOCK_BOTTOM = 14;
// Android draws the sheet itself, attached to the bottom and running under the navigation bar (A1.1): the drag handle's
// strip tops it, and the footer keeps its button this far above the bar.
export const ANDROID_SHEET_HANDLE_HEIGHT = 28;
const ANDROID_FOOTER_GAP = 16;

// Stable for the sheet's life, so the page and its footer never re-render as the height changes.
type IConfirmSheet = {
  heightRef: { current: number };
  // The height the page alone asks for: the sheet's, unless a fold has taken it lower ahead of the page.
  openHeightRef: { current: number };
  // The tallest the sheet gets on this screen; past it the page scrolls.
  maxHeightRef: { current: number };
  // The sheet's height less the page's scroll view: its header and footer, as the last page measured them.
  chromeRef: { current: number | undefined };
  // The room the page keeps at its end for the footer lying over it.
  footerRoomRef: { current: number };
  // What waits for the page's scroll view to stop scrolling (a fold that scrolled back first).
  scrollEndRef: { current: (() => void) | undefined };
  footerBottom: number;
  // How much a hairline stretches to stay one pixel thick once the sheet is drawn: the floating sheet is drawn smaller,
  // and a thinner line can fall between two pixel rows and not show at all. Layout rounds sizes to the pixel, so the
  // stretch is drawn, not laid out.
  hairlineScale: number;
  setContentHeight: (height: number) => void;
  // The height a fold takes the sheet down to while the page is still scrolling back to where it can fold.
  setFoldHeight: (height: number | undefined) => void;
  setIsHardware: (isHardware: boolean) => void;
};

// A fold has landed once the page asks for no more than the height it took, give or take its rounding.
const FOLD_HEIGHT_SLACK = 2;
// What sizes of the layout can be off by when they are added up.
const LAYOUT_NOISE = 0.01;

const ConfirmSheetContext = createContext<IConfirmSheet | undefined>(undefined);

// The confirm sheet's height, set by the page inside it. The sheet fits the page; iOS keeps the screen's bottom inset
// below it, and the page reaches down over that to the sheet's own edge, so a card in the footer can stand as close to it
// as to the sides. The footer keeps its button clear of the inset; nothing else inside keeps it.
export function ConfirmSheetHeightProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [contentHeight, setContentHeight] = useState<number>();
  const [foldHeight, setFoldHeight] = useState<number>();
  const [isHardware, setIsHardware] = useState(false);
  // While a field has the keyboard up, the sheet is as tall as the room above it at most, and the page scrolls inside
  // (T3.4).
  const [keyboardTop, setKeyboardTop] = useState<number>();
  useEffect(() => {
    // Android tells only once the keyboard is up or down.
    const showEvent = platformEnv.isNativeAndroid
      ? 'keyboardDidShow'
      : 'keyboardWillShow';
    const hideEvent = platformEnv.isNativeAndroid
      ? 'keyboardDidHide'
      : 'keyboardWillHide';
    const subscriptions = [
      Keyboard.addListener(showEvent, (event) =>
        setKeyboardTop(event.endCoordinates.screenY),
      ),
      Keyboard.addListener(hideEvent, () => setKeyboardTop(undefined)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  const drawnScale = platformEnv.isNativeIOS26Plus
    ? (windowWidth - FLOAT_INSET * 2) / windowWidth
    : 1;
  let maxHeight: number;
  if (platformEnv.isNativeAndroid) {
    // The whole sheet, its handle included, stops at 85 %; that already clears a hardware wallet's prompt (A1.3).
    maxHeight =
      Math.floor(windowHeight * MAX_SCREEN_SHARE) - ANDROID_SHEET_HANDLE_HEIGHT;
    if (keyboardTop !== undefined) {
      // The sheet rides on the keyboard with its strip under the navigation bar behind it.
      maxHeight = Math.min(
        maxHeight,
        Math.floor(
          keyboardTop -
            insets.top -
            KEYBOARD_DOCK_BOTTOM -
            ANDROID_SHEET_HANDLE_HEIGHT +
            insets.bottom,
        ),
      );
    }
  } else {
    maxHeight =
      Math.floor(
        (windowHeight *
          (isHardware ? HARDWARE_MAX_SCREEN_SHARE : MAX_SCREEN_SHARE)) /
          drawnScale,
      ) - insets.bottom;
    if (keyboardTop !== undefined) {
      maxHeight = Math.min(
        maxHeight,
        Math.floor(keyboardTop - insets.top - KEYBOARD_DOCK_BOTTOM),
      );
    }
  }
  let footerBottom: number;
  let openingHeight = OPENING_HEIGHT;
  // How far the page reaches down over the inset below it.
  let reach = 0;
  if (platformEnv.isNativeAndroid) {
    // The sheet reaches under the navigation bar, so the footer keeps its button above the bar itself.
    footerBottom = insets.bottom + ANDROID_FOOTER_GAP;
  } else {
    // The floating sheet's edge is above the screen's, and the sheet is drawn smaller: less of the inset is inside it.
    footerBottom = platformEnv.isNativeIOS26Plus
      ? Math.max(
          FLOAT_FOOTER_MIN_BOTTOM,
          Math.ceil((insets.bottom - FLOAT_INSET) / drawnScale),
        )
      : Math.max(FOOTER_MIN_BOTTOM, insets.bottom);
    openingHeight += footerBottom - insets.bottom;
    // Over a keyboard the button keeps only the strip iOS leaves there.
    reach =
      keyboardTop === undefined
        ? insets.bottom
        : Math.min(insets.bottom, footerBottom);
  }
  const openHeight = Math.min(contentHeight ?? openingHeight, maxHeight);
  const height = Math.min(openHeight, foldHeight ?? openHeight);
  useEffect(() => {
    if (
      foldHeight !== undefined &&
      openHeight <= foldHeight + FOLD_HEIGHT_SLACK
    ) {
      setFoldHeight(undefined);
    }
  }, [foldHeight, openHeight]);
  const hairlineScale = 1 / drawnScale;
  const heightRef = useRef(height);
  heightRef.current = height;
  const openHeightRef = useRef(openHeight);
  openHeightRef.current = openHeight;
  const maxHeightRef = useRef(maxHeight);
  maxHeightRef.current = maxHeight;
  const chromeRef = useRef<number | undefined>(undefined);
  const footerRoomRef = useRef(0);
  const scrollEndRef = useRef<(() => void) | undefined>(undefined);
  const value = useMemo(
    () => ({
      heightRef,
      openHeightRef,
      maxHeightRef,
      chromeRef,
      footerRoomRef,
      scrollEndRef,
      footerBottom,
      hairlineScale,
      setContentHeight,
      setFoldHeight,
      setIsHardware,
    }),
    [footerBottom, hairlineScale],
  );
  // Android's sheet never reaches the status bar either, so its header adds no room for it.
  const sheetInsets = useMemo(
    () =>
      platformEnv.isNativeAndroid
        ? { ...insets, top: 0, bottom: 0 }
        : { ...insets, bottom: 0 },
    [insets],
  );
  const theme = useTheme();
  const backgroundColor = theme.bgApp.val;
  // The sheet takes the height left by the margin.
  const style = useMemo<ViewStyle>(
    () => ({ height: height + reach, marginBottom: -reach, backgroundColor }),
    [backgroundColor, height, reach],
  );
  return (
    <ConfirmSheetContext.Provider value={value}>
      <SafeAreaInsetsContext.Provider value={sheetInsets}>
        <View style={style}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </ConfirmSheetContext.Provider>
  );
}

// A request a hardware wallet signs keeps the sheet at 81 % from the moment it opens, as the floating is set then (S6.4).
export function useConfirmSheetHardwareCap(accountId: string) {
  const setIsHardware = useContext(ConfirmSheetContext)?.setIsHardware;
  const isHardware = accountUtils.isHwAccount({ accountId });
  useEffect(() => {
    setIsHardware?.(isHardware);
  }, [isHardware, setIsHardware]);
}

// Whether the page is in the confirm sheet: iOS lifts the whole sheet above the keyboard there.
export function useIsInConfirmSheet() {
  return Boolean(useContext(ConfirmSheetContext));
}

export function useConfirmSheetFooterRoomRef() {
  return useContext(ConfirmSheetContext)?.footerRoomRef;
}

// The stretch that keeps a hairline showing wherever it falls in the confirm sheet; elsewhere, none.
export function useConfirmSheetHairlineScale() {
  return useContext(ConfirmSheetContext)?.hairlineScale ?? 1;
}

// Room kept above a revealed block's top (Show more's line) when the page scrolls it into view.
const REVEAL_TOP_MARGIN = 8;

// For a page in the sheet: shows a block of its body that has just opened (Show more and its rows). A sheet that grows to
// fit shows it anyway; one stopped at its tallest, with the block's end out of view below, scrolls it up with the
// system's own easing, never so far that the block's top leaves the view. Outside the sheet, nothing.
export function useConfirmSheetReveal() {
  const sheet = useContext(ConfirmSheetContext);
  const { scrollViewRef, pageOffsetRef } = useScrollView();
  return useCallback(
    (block: HostInstance | null) => {
      const scrollView = scrollViewRef.current;
      const content = scrollView?.getInnerViewRef?.();
      if (!sheet || !block || !scrollView || !content) {
        return;
      }
      block.measureLayout(content, (_x, top, _width, height) => {
        content.measure((_contentX, _contentY, _contentWidth, length) => {
          const chrome = sheet.chromeRef.current ?? 0;
          // The part in view once the sheet has taken the page's new height, above the footer lying over its foot.
          const viewport =
            Math.min(chrome + length, sheet.maxHeightRef.current) -
            chrome -
            sheet.footerRoomRef.current;
          const offset = pageOffsetRef.current.y;
          const bottom = top + height;
          if (bottom <= offset + viewport) {
            return;
          }
          const target = Math.min(top - REVEAL_TOP_MARGIN, bottom - viewport);
          if (target > offset) {
            scrollView.scrollTo({ y: target, animated: true });
          }
        });
      });
    },
    [pageOffsetRef, scrollViewRef, sheet],
  );
}

// The longest a fold waits for the page's scroll back to end before it folds anyway.
const FOLD_SCROLL_WAIT_MS = 600;

// For a page in the sheet: folds a block of its body away (Show more's rows). Scrolled past where the page can stay
// without the block, it first scrolls back that far with the system's own easing, so the block goes the way it came and
// nothing jumps as it leaves; otherwise, and outside the sheet, it folds at once. Where the sheet eases its own height
// (iOS), it goes down to the height it will have without the block as the page scrolls back, so the two read as one
// motion, the reverse of Show more's; the block then leaves already out of view. Cancelling keeps the block, and the
// sheet's height with it.
export function useConfirmSheetFold() {
  const sheet = useContext(ConfirmSheetContext);
  const { scrollViewRef, pageOffsetRef } = useScrollView();
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // A newer fold, or a cancel, makes the measurements of an older one stale.
  const turnRef = useRef(0);
  const reset = useCallback(() => {
    turnRef.current += 1;
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
    if (sheet) {
      sheet.scrollEndRef.current = undefined;
    }
  }, [sheet]);
  const cancel = useCallback(() => {
    reset();
    sheet?.setFoldHeight(undefined);
  }, [reset, sheet]);
  useEffect(() => cancel, [cancel]);
  const fold = useCallback(
    (
      block: HostInstance | null,
      onFold: () => void,
      // What the page is longer by at its end once the block is gone.
      endPadding = 0,
    ) => {
      cancel();
      const turn = turnRef.current;
      const scrollView = scrollViewRef.current;
      const content = scrollView?.getInnerViewRef?.();
      if (!sheet || !block || !scrollView || !content) {
        onFold();
        return;
      }
      block.measure((_x, _y, _width, blockHeight) => {
        content.measure((_contentX, _contentY, _contentWidth, length) => {
          if (turn !== turnRef.current) {
            return;
          }
          const chrome = sheet.chromeRef.current ?? 0;
          const rest = length - blockHeight + endPadding;
          // How far the page can still be scrolled once the block is gone and the sheet has taken its height.
          const viewport =
            Math.min(chrome + rest, sheet.maxHeightRef.current) - chrome;
          const target = Math.max(0, rest - viewport);
          if (pageOffsetRef.current.y <= target + 1) {
            onFold();
            return;
          }
          const done = () => {
            if (turn !== turnRef.current) {
              return;
            }
            // The sheet keeps the height it took until the page, without the block, asks for no more.
            reset();
            onFold();
          };
          sheet.scrollEndRef.current = done;
          timerRef.current = setTimeout(done, FOLD_SCROLL_WAIT_MS);
          const folded = Math.ceil(chrome + viewport);
          if (platformEnv.isNativeIOS && folded < sheet.heightRef.current) {
            sheet.setFoldHeight(folded);
          }
          scrollView.scrollTo({ y: target, animated: true });
        });
      });
    },
    [cancel, pageOffsetRef, reset, scrollViewRef, sheet],
  );
  return { fold, cancel };
}

// Whether the sheet eases to the page's new height itself (iOS), its footer kept on its bottom edge through one easing. A
// page in it lays a change of height out at once: a height eased in steps restarts the sheet's easing at each one, and the
// footer falls off the edge until the sheet catches up.
export function useIsConfirmSheetEasingHeight() {
  return Boolean(useContext(ConfirmSheetContext)) && platformEnv.isNativeIOS;
}

// The page lays a new height out at once while iOS eases the sheet to it, so the footer at its bottom would drop below
// the screen as the sheet grows, then rise with it. Our react-native-screens patch keeps a view with this nativeID on the
// sheet's bottom edge through that animation.
const SHEET_BOTTOM_PINNED_NATIVE_ID = 'rnscreens-sheet-bottom-pinned';
// The same for the page's scroll view as the sheet shrinks: it would cut its lower part off at the page's new bottom
// before the sheet moves (pushing in details shorter than the request). The patch lets it draw past that bottom until
// iOS has eased the sheet down.
const SHEET_CONTENT_NATIVE_ID = 'rnscreens-sheet-content';

// Kept on the sheet's bottom edge while the sheet grows, the footer stands above what the page has already laid out
// further down, in the sheet's bottom inset; this curtain under it keeps that out of view. Outside the sheet, nothing.
export function ConfirmSheetFooterCurtain() {
  const isInSheet = Boolean(useContext(ConfirmSheetContext));
  const { height } = useWindowDimensions();
  const theme = useTheme();
  const backgroundColor = theme.bgApp.val;
  const style = useMemo<ViewStyle>(
    () => ({
      position: 'absolute',
      // From the footer's bottom edge: a percentage from its top would leave its padding out.
      bottom: -height,
      left: 0,
      right: 0,
      height,
      backgroundColor,
      pointerEvents: 'none',
    }),
    [backgroundColor, height],
  );
  return isInSheet ? <View style={style} /> : null;
}

// A confirm page's footer in the sheet: its bottom padding, and the mark that keeps it on the sheet's bottom edge as the
// sheet's height changes; undefined outside the sheet.
export function useConfirmSheetFooterProps() {
  const footerBottom = useContext(ConfirmSheetContext)?.footerBottom;
  return useMemo(
    () =>
      footerBottom === undefined
        ? undefined
        : { pb: footerBottom, nativeID: SHEET_BOTTOM_PINNED_NATIVE_ID },
    [footerBottom],
  );
}

// For a page in the confirm sheet: the scroll props that tell the sheet how tall the page would be uncapped, which is the
// sheet's height less the part of the body in view, plus the body's whole content.
export function useConfirmSheetScrollProps({
  isHeaderLoading = false,
}: {
  // The header is the skeleton's. It changes as the content arrives, and iOS lays it out within the next two frames: a
  // sheet that starts easing to the content's height before that can jump there instead, and shows the title out of place
  // on the way. So the page tells that height two frames late.
  isHeaderLoading?: boolean;
} = {}) {
  const sheet = useContext(ConfirmSheetContext);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const viewportRef = useRef<number | undefined>(undefined);
  // The sheet's height the viewport was laid out in. The sheet takes a new height before its page lays out again; the
  // page's content changing in between would read the new height against the old viewport, ask for a wrong height and
  // set the sheet ringing. That layout reports instead.
  const viewportSheetHeightRef = useRef<number | undefined>(undefined);
  const contentRef = useRef<number | undefined>(undefined);
  // 'first': nothing reported yet; 'holding': the sheet's first page waits for the layout after its first one.
  const stageRef = useRef<'first' | 'holding' | 'settled'>('first');
  const heldViewportRef = useRef<number | undefined>(undefined);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const isHeaderComingRef = useRef(false);
  const headerFrameRef = useRef<number | undefined>(undefined);
  const wasHeaderLoadingRef = useRef(isHeaderLoading);
  useLayoutEffect(() => {
    if (wasHeaderLoadingRef.current && !isHeaderLoading) {
      isHeaderComingRef.current = platformEnv.isNativeIOS === true;
    }
    wasHeaderLoadingRef.current = isHeaderLoading;
  }, [isHeaderLoading]);
  useEffect(
    () => () => {
      clearTimeout(holdTimerRef.current);
      if (headerFrameRef.current !== undefined) {
        cancelAnimationFrame(headerFrameRef.current);
      }
    },
    [],
  );
  const hasSheet = Boolean(sheet);
  return useMemo(() => {
    if (!hasSheet) {
      return undefined;
    }
    const report = () => {
      const current = sheetRef.current;
      if (
        !current ||
        viewportRef.current === undefined ||
        contentRef.current === undefined
      ) {
        return;
      }
      if (isHeaderComingRef.current) {
        headerFrameRef.current ??= requestAnimationFrame(() => {
          headerFrameRef.current = requestAnimationFrame(() => {
            headerFrameRef.current = undefined;
            isHeaderComingRef.current = false;
            report();
          });
        });
        return;
      }
      const sheetHeight = current.heightRef.current;
      if (viewportSheetHeightRef.current !== sheetHeight) {
        return;
      }
      // A page is first laid out before iOS adds its header, so its first view is too tall by the header.
      let chrome = sheetHeight - viewportRef.current;
      if (stageRef.current === 'first') {
        // Android's header is the page's own, laid out with it, so there is nothing to wait for.
        if (
          current.chromeRef.current === undefined &&
          !platformEnv.isNativeAndroid
        ) {
          // The sheet's first page: wait for the layout with the header in place (or the hold to run out).
          stageRef.current = 'holding';
          heldViewportRef.current = viewportRef.current;
          holdTimerRef.current = setTimeout(() => {
            stageRef.current = 'settled';
            report();
          }, FIRST_LAYOUT_HOLD_MS);
          return;
        }
        // A page that takes over the sheet (the confirmation after the page that read the request) has the same
        // header and footer as the page before it, so its first report keeps theirs and the sheet holds still.
        if (current.chromeRef.current !== undefined) {
          chrome = Math.max(chrome, current.chromeRef.current);
        }
      } else if (stageRef.current === 'holding') {
        if (viewportRef.current === heldViewportRef.current) {
          return;
        }
        clearTimeout(holdTimerRef.current);
      }
      stageRef.current = 'settled';
      current.chromeRef.current = chrome;
      const needed = chrome + contentRef.current - LAYOUT_NOISE;
      const next = Math.ceil(needed);
      // A fold can hold the sheet below what the page asks for, so the ask is weighed against the page's own last one. A
      // page lays out up to a pixel taller or shorter depending on the sheet's height, so it can ask for the next height
      // up in one sheet and the next one down in the other: the sheet goes down only for more than that pixel.
      const openHeight = current.openHeightRef.current;
      if (next > openHeight || needed < openHeight - 1 - 1 / PixelRatio.get()) {
        current.setContentHeight(next);
      }
    };
    return {
      nativeID: SHEET_CONTENT_NATIVE_ID,
      onLayout: (event: LayoutChangeEvent) => {
        viewportRef.current = event.nativeEvent.layout.height;
        viewportSheetHeightRef.current = sheetRef.current?.heightRef.current;
        report();
      },
      onContentSizeChange: (_width: number, height: number) => {
        contentRef.current = height;
        report();
      },
      onMomentumScrollEnd: () => {
        const scrollEnd = sheetRef.current?.scrollEndRef;
        const waiting = scrollEnd?.current;
        if (scrollEnd) {
          scrollEnd.current = undefined;
        }
        waiting?.();
      },
    };
  }, [hasSheet]);
}
