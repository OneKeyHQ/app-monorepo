import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { Keyboard, View, useWindowDimensions } from 'react-native';
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { useTheme } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import type { LayoutChangeEvent, ViewStyle } from 'react-native';

// The sheet is as tall as its content up to 85 % of the screen; past that the content scrolls inside it. On a hardware
// wallet it stops at 81 %, so the device's prompt at the top never covers it (S6.4).
const MAX_SCREEN_SHARE = 0.85;
const HARDWARE_MAX_SCREEN_SHARE = 0.81;
// Before the page has measured itself, the sheet opens at about the height of the confirmation's skeleton on a phone
// (S1.1): its body, the sheet's header and the footer's button. The skeleton has no Show more line (44 high).
const OPENING_HEIGHT = 296;
// The sheet's first page is laid out once before iOS adds its header; its first view waits this long at most for the
// layout that follows. The header comes some 70 ms later, but a page that takes the sheet over while it is still rising
// (a site's request after the page it lands on) gets its header only once the sheet is up, about half a second later.
const FIRST_LAYOUT_HOLD_MS = 800;
// iOS 26 floats a sheet 8 pt in from the screen's edges by drawing it smaller: the page keeps the screen's width and is
// drawn at (width - 16) / width.
const FLOAT_INSET = 8;
// The least room under the footer's button: iOS keeps the screen's bottom inset of the sheet below the page, and the
// footer adds what that leaves short.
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
  // The sheet's height less the page's scroll view: its header and footer, as the last page measured them.
  chromeRef: { current: number | undefined };
  footerBottom: number;
  setContentHeight: (height: number) => void;
  setIsHardware: (isHardware: boolean) => void;
};

const ConfirmSheetContext = createContext<IConfirmSheet | undefined>(undefined);

// The confirm sheet's height, set by the page inside it. The sheet fits the page; iOS keeps the screen's bottom inset
// below it, so nothing inside keeps that inset itself.
export function ConfirmSheetHeightProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [contentHeight, setContentHeight] = useState<number>();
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
  const height = Math.min(contentHeight ?? OPENING_HEIGHT, maxHeight);
  // On Android the sheet reaches under the navigation bar, so the footer keeps its button above the bar itself.
  const footerBottom = platformEnv.isNativeAndroid
    ? insets.bottom + ANDROID_FOOTER_GAP
    : Math.max(0, FOOTER_MIN_BOTTOM - insets.bottom);
  const heightRef = useRef(height);
  heightRef.current = height;
  const chromeRef = useRef<number | undefined>(undefined);
  const value = useMemo(
    () => ({
      heightRef,
      chromeRef,
      footerBottom,
      setContentHeight,
      setIsHardware,
    }),
    [footerBottom],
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
  const style = useMemo<ViewStyle>(
    () => ({ height, backgroundColor }),
    [backgroundColor, height],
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
      top: '100%',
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
export function useConfirmSheetScrollProps() {
  const sheet = useContext(ConfirmSheetContext);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const viewportRef = useRef<number | undefined>(undefined);
  const contentRef = useRef<number | undefined>(undefined);
  // 'first': nothing reported yet; 'holding': the sheet's first page waits for the layout after its first one.
  const stageRef = useRef<'first' | 'holding' | 'settled'>('first');
  const heldViewportRef = useRef<number | undefined>(undefined);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(holdTimerRef.current), []);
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
      const sheetHeight = current.heightRef.current;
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
      const next = Math.ceil(chrome + contentRef.current);
      // A fraction of a point either way is the layout settling, not the content.
      if (Math.abs(next - sheetHeight) >= 1) {
        current.setContentHeight(next);
      }
    };
    return {
      onLayout: (event: LayoutChangeEvent) => {
        viewportRef.current = event.nativeEvent.layout.height;
        report();
      },
      onContentSizeChange: (_width: number, height: number) => {
        contentRef.current = height;
        report();
      },
    };
  }, [hasSheet]);
}
