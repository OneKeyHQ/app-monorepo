import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { type ScrollViewInstance, useWindowDimensions } from 'react-native';

import {
  ScrollView,
  YStack,
  useDialogSheetLayout,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { TradingFormKeypad } from './TradingPanel/inputs/TradingFormKeypad';
import {
  TradingKeypadContext,
  createTradingKeypad,
} from './TradingPanel/inputs/tradingKeypad';

const PERP_DIALOG_TOP_SAFE_GAP = 16;
const FALLBACK_DIALOG_CHROME_HEIGHT = 176;

type IContentProps = {
  inPage?: boolean;
  // The form omits its inline button while the keypad hosts the same action.
  keypadAction?: ReactNode;
  children: ReactNode | ((actionPinned: boolean) => ReactNode);
};

function NativeDialogContent({
  children,
  inPage,
  keypadAction,
}: IContentProps) {
  const scroll = useRef<ScrollViewInstance>(null);
  const [keypad] = useState(() =>
    createTradingKeypad(scroll, {
      holdOnBlur: inPage && platformEnv.isNativeIOS,
    }),
  );
  const activeId = useSyncExternalStore(
    keypad.subscribe,
    keypad.getActiveId,
    keypad.getActiveId,
  );
  const actionPinned = Boolean(activeId && keypadAction && !inPage);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [chromeHeight, setChromeHeight] = useState<number>();
  const { bodyHeight, maxHeight: sheetMaxHeight } = useDialogSheetLayout();
  const { top, bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const availableHeight = height - top - bottom - PERP_DIALOG_TOP_SAFE_GAP;

  // The sheet and its content can report their new sizes on separate frames.
  // Keep the measured header/footer allowance stable while the keys are up.
  useLayoutEffect(() => {
    if (!activeId && contentHeight > 0 && bodyHeight >= contentHeight) {
      setChromeHeight(bodyHeight - contentHeight);
    }
  }, [activeId, bodyHeight, contentHeight]);

  useEffect(() => {
    if (activeId && viewportHeight) {
      keypad.revealInDialog(activeId, viewportHeight);
    }
  }, [activeId, keypad, viewportHeight]);

  return (
    <YStack
      flex={inPage ? 1 : undefined}
      onLayout={
        sheetMaxHeight === undefined || inPage
          ? undefined
          : (event) => setContentHeight(event.nativeEvent.layout.height)
      }
      maxHeight={
        inPage
          ? undefined
          : Math.max(
              0,
              Math.min(availableHeight, sheetMaxHeight ?? availableHeight) -
                (chromeHeight ?? FALLBACK_DIALOG_CHROME_HEIGHT),
            )
      }
    >
      <ScrollView
        ref={scroll}
        {...keypad.scrollProps}
        flexGrow={inPage ? 1 : 0}
        flexShrink={1}
        onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
        bounces={false}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TradingKeypadContext.Provider value={keypad}>
          <YStack
            collapsable={false}
            width="100%"
            px={inPage ? '$4' : undefined}
            pb={activeId || inPage ? 0 : '$5'}
          >
            {typeof children === 'function' ? children(actionPinned) : children}
          </YStack>
        </TradingKeypadContext.Provider>
      </ScrollView>
      <YStack flexShrink={0} mx={inPage ? 0 : '$-5'}>
        <TradingFormKeypad
          keypad={keypad}
          inline
          action={actionPinned ? keypadAction : undefined}
        />
      </YStack>
    </YStack>
  );
}

export function PerpKeyboardAwareDialogContent(props: IContentProps) {
  if (platformEnv.isNative) return <NativeDialogContent {...props} />;
  return typeof props.children === 'function'
    ? props.children(false)
    : props.children;
}
