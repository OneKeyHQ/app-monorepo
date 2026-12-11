import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SIGN_GUARD_GROW } from '../SignatureConfirmPage/signGuardCard';

import {
  useConfirmSheetFooterRoomRef,
  useConfirmSheetReveal,
  useIsInConfirmSheet,
} from './ConfirmSheetHeight';
import { keepRowInSight } from './keepRowInSight';

import type { HostInstance } from 'react-native';

// The confirmation's footer lies over the page's foot, so a card growing in it never moves the page: the page keeps the
// footer's height free at its end instead, in the frame the footer changes in. The footer is drawn outside the page's own
// tree, so the two meet here.

type IFooterRoom = {
  // The request, or the page pushed over it, whose footer this is.
  page: string;
  // The room kept at the page's end.
  room: number;
  // While a card is about one of the page's rows: how far up from the page's bottom its top edge is.
  cardTop: number | undefined;
  // What the room was when the card in the footer started growing, while it does.
  growFrom: number | undefined;
};

type IConfirmFooter = {
  // The room each page's footer took when it was last in front.
  rooms: Map<string, number>;
  get: () => IFooterRoom;
  set: (next: IFooterRoom) => void;
  subscribe: (listener: () => void) => () => void;
  flaggedRowRef: { current: TamaguiElement | null };
};

const NO_ROOM: IFooterRoom = {
  page: '',
  room: 0,
  cardTop: undefined,
  growFrom: undefined,
};

function createConfirmFooter(): IConfirmFooter {
  let current = NO_ROOM;
  const listeners = new Set<() => void>();
  const rooms = new Map<string, number>();
  return {
    rooms,
    get: () => current,
    set: (next) => {
      rooms.set(next.page, next.room);
      if (
        next.page !== current.page ||
        next.room !== current.room ||
        next.cardTop !== current.cardTop
      ) {
        current = next;
        listeners.forEach((listener) => listener());
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    flaggedRowRef: { current: null },
  };
}

const ConfirmFooterContext = createContext<IConfirmFooter | undefined>(
  undefined,
);

// Outside the confirm sheet, a native page keeps its footer in the flow, over the screen's bottom inset.
export function ConfirmFooterProvider({
  isEnabled,
  children,
}: {
  isEnabled: boolean;
  children: ReactNode;
}) {
  const isInSheet = useIsInConfirmSheet();
  const [footer] = useState(createConfirmFooter);
  const isOver = isEnabled && (!platformEnv.isNative || isInSheet);
  return (
    <ConfirmFooterContext.Provider value={isOver ? footer : undefined}>
      {children}
    </ConfirmFooterContext.Provider>
  );
}

const OVER_PROPS = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 2,
} as const;

// On a page without a button, only the room under the button is left of the footer: the page scrolls on under it, to the
// bottom edge, and ends where its button would.
const OVER_NO_BUTTON_PROPS = {
  ...OVER_PROPS,
  pt: 0,
  bg: '$transparent',
  pointerEvents: 'none',
} as const;

// What lays the footer over the page's foot.
export function useConfirmFooterOverProps({
  hasButton = true,
}: { hasButton?: boolean } = {}) {
  const isOver = Boolean(useContext(ConfirmFooterContext));
  if (!isOver) {
    return undefined;
  }
  return hasButton ? OVER_PROPS : OVER_NO_BUTTON_PROPS;
}

// For the row a red card is about, which the card never lands on.
export function useConfirmFlaggedRowRef() {
  return useContext(ConfirmFooterContext)?.flaggedRowRef;
}

// Under a card the page ends this far clear of the footer; under the plain footer, at its edge.
const CARD_CLEARANCE = 20;

function readHeight(
  node: HostInstance | null,
  onHeight: (height: number) => void,
) {
  if (!node) {
    return;
  }
  if (platformEnv.isNative) {
    // The new architecture's measure answers at once.
    node.measure((_x, _y, _width, height) => onHeight(height));
    return;
  }
  onHeight((node as unknown as HTMLElement).offsetHeight);
}

// Inside the footer, as large as it is: measures it for the page.
export function ConfirmFooterBox({
  page,
  isCard,
  isGrowing,
  cardTop,
  isAboutRow,
}: {
  page: string;
  isCard: boolean;
  isGrowing: boolean;
  // From the footer's top edge to its card's.
  cardTop: number;
  isAboutRow: boolean;
}) {
  const footer = useContext(ConfirmFooterContext);
  const sheetRoomRef = useConfirmSheetFooterRoomRef();
  const ref = useRef<HostInstance>(null);
  const report = (height: number) => {
    if (!footer || !height) {
      return;
    }
    const room = isCard ? height + CARD_CLEARANCE : height;
    if (sheetRoomRef) {
      sheetRoomRef.current = room;
    }
    const { room: lastRoom, growFrom = lastRoom } = footer.get();
    footer.set({
      page,
      room,
      cardTop: isCard && isAboutRow ? height - cardTop : undefined,
      growFrom: isGrowing ? growFrom : undefined,
    });
  };
  useLayoutEffect(() => readHeight(ref.current, report));
  useEffect(
    () => () => {
      footer?.set(NO_ROOM);
      if (sheetRoomRef) {
        sheetRoomRef.current = 0;
      }
    },
    [footer, sheetRoomRef],
  );
  return footer ? (
    <View
      ref={ref}
      pointerEvents="none"
      aria-hidden
      style={StyleSheet.absoluteFill}
      // A later change (the font arriving, the window resized) comes as a layout.
      onLayout={(event) => report(event.nativeEvent.layout.height)}
    />
  ) : null;
}

// Android's sheet takes the page's height at once, so there the room grows with a card that does; iOS eases the sheet
// itself, and elsewhere the page only scrolls further.
function GrowingRoom({ from, to }: { from: number; to: number }) {
  const value = useSharedValue(from);
  useEffect(() => {
    value.value = withTiming(to, {
      duration: SIGN_GUARD_GROW.ms,
      easing: SIGN_GUARD_GROW.easing,
    });
  }, [to, value]);
  const style = useAnimatedStyle(() => ({ height: value.value }));
  return <Animated.View style={style} />;
}

const noSubscription = () => () => {};
const getNoRoom = () => NO_ROOM;

// The room the page keeps at its end, inside its scroll view. A card about one of the page's rows brings that row clear
// of itself; otherwise the page never scrolls on its own.
export function ConfirmFooterRoom({ page }: { page: string }) {
  const footer = useContext(ConfirmFooterContext);
  const current = useSyncExternalStore(
    footer?.subscribe ?? noSubscription,
    footer?.get ?? getNoRoom,
  );
  const { cardTop } = current;
  const isCurrent = current.page === page;
  // A page is drawn a step ahead of its footer. Going back to one, it has its own room from the start: with another's,
  // Android's sheet would take that height first, and scroll the page only as far as it goes.
  const room =
    (isCurrent ? undefined : footer?.rooms.get(page)) ?? current.room;
  const growFrom = isCurrent ? current.growFrom : undefined;
  const reveal = useConfirmSheetReveal();
  const isAboutRow = cardTop !== undefined;
  const cardTopRef = useRef(cardTop);
  cardTopRef.current = cardTop;
  useEffect(() => {
    if (!isAboutRow) {
      return undefined;
    }
    let stop: (() => void) | undefined;
    // A frame later, the page has its room to scroll into.
    const frame = requestAnimationFrame(() => {
      const row = footer?.flaggedRowRef.current;
      if (!row || cardTopRef.current === undefined) {
        return;
      }
      if (platformEnv.isNative) {
        reveal(row as unknown as HostInstance);
      } else {
        stop = keepRowInSight(
          row as unknown as HTMLElement,
          cardTopRef.current,
        );
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [footer, isAboutRow, reveal]);
  if (!room) {
    return null;
  }
  return platformEnv.isNativeAndroid && growFrom !== undefined ? (
    <GrowingRoom from={growFrom} to={room} />
  ) : (
    <View style={{ height: room }} />
  );
}
