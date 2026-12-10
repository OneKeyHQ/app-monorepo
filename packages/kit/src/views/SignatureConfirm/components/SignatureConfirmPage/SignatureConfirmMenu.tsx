import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  ROW_FOCUS_RING,
  SignatureConfirmLabelColumn,
  getSignGuardKeyProps,
} from './SignatureConfirmRow';

// In the desktop modal, the network fee's choices and an approval's amount open in a panel anchored under them rather
// than in place of the request. These are its parts: the menu of choices, Custom's page it goes forward to, and Save.

// A menu opened by a mouse button going down on its row: let go over an item once the pointer has moved more than 10 px
// from where it went down, it picks that item (press, drag, release); let go where it went down, it picks nothing.
const MENU_DRAG_PICK_DISTANCE = 10;
export const signatureConfirmMenuPress: {
  current: { x: number; y: number } | undefined;
} = { current: undefined };

// The panel's edge: one device pixel, crisp, and a shadow that only falls below it. In the dark, the edge alone.
const MENU_WIDTH = 380;
function getMenuPanelShadow(isDark: boolean) {
  const edge = (globalThis.devicePixelRatio ?? 1) >= 2 ? 0.5 : 1;
  return isDark
    ? `0 0 0 ${edge}px rgba(255, 255, 255, 0.14)`
    : `0 0 0 ${edge}px rgba(0, 0, 0, 0.12), 0 1px 2px -1px rgba(0, 0, 0, 0.06), 0 8px 16px -8px rgba(0, 0, 0, 0.14)`;
}

export function useSignatureConfirmMenuPanelProps() {
  const themeVariant = useThemeVariant();
  return useMemo(
    () => ({
      width: MENU_WIDTH,
      outlineWidth: 0,
      style: { boxShadow: getMenuPanelShadow(themeVariant === 'dark') },
    }),
    [themeVariant],
  );
}

// Going forward to Custom's page and back: the view leaving fades 16 px the way it goes, the one coming in fades in from
// 16 px the other side, and the panel's height follows on the same curve, its edge by the trigger staying put. From the
// keyboard it changes at once; with reduced motion it only fades.
const MENU_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const MENU_ENTER_MS = 220;
const MENU_EXIT_MS = 150;
const MENU_SHIFT = 16;

export type ISignatureConfirmMenuItem = {
  key: string;
  label: string;
  isSelected: boolean;
  // Goes forward to Custom's page rather than picking.
  isCustom?: boolean;
  value?: ReactNode;
  onPick: () => void;
};

export type ISignatureConfirmMenuPage = {
  title: string;
  content: ReactNode;
  onBack: () => void;
};

// The view on its way out lies over the one coming in, out of its way.
const LEAVING_VIEW = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  pointerEvents: 'none',
} as const;

type IMenuView = 'list' | 'page';
type IMenuInput = 'keyboard' | 'pointer';

// The choices as a desktop menu: the picked one checked ahead of its name, what each costs at the right, Custom set
// apart below a line and ending in ›. An item lights up under the pointer or the arrow keys at once; Tab stops on one
// item; the arrows, Home and End move between them; Enter or Space picks. Custom's page takes the items' place, its
// way back at the top.
export function SignatureConfirmMenu({
  label,
  items,
  page,
}: {
  label: string;
  items: ISignatureConfirmMenuItem[];
  page?: ISignatureConfirmMenuPage;
}) {
  const intl = useIntl();
  const selectedKey = items.find((item) => item.isSelected)?.key;
  // Lit only while the pointer or the keyboard is on an item: typing in Custom's fields lights none.
  const [activeKey, setActiveKey] = useState<string>();
  const tabStopKey = activeKey ?? selectedKey ?? items[0]?.key;
  const itemElements = useRef(new Map<string, HTMLElement>());
  const listRef = useRef<TamaguiElement | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const focusItem = useCallback((key: string | undefined) => {
    if (!key) {
      return;
    }
    setActiveKey(key);
    itemElements.current.get(key)?.focus({ preventScroll: true });
  }, []);

  // The page as last shown, kept while it leaves.
  const view: IMenuView = page ? 'page' : 'list';
  const [shownPage, setShownPage] = useState(page);
  if (page && page !== shownPage) {
    setShownPage(page);
  }
  const [navInput, setNavInput] = useState<IMenuInput>('pointer');
  const [shownView, setShownView] = useState<IMenuView>(view);
  const [leavingView, setLeavingView] = useState<IMenuView>();
  if (shownView !== view) {
    setShownView(view);
    setLeavingView(navInput === 'keyboard' ? undefined : shownView);
  }
  const listViewRef = useRef<TamaguiElement | null>(null);
  const pageViewRef = useRef<TamaguiElement | null>(null);
  const stackRef = useRef<TamaguiElement | null>(null);
  useLayoutEffect(() => {
    if (platformEnv.isNative || !leavingView) {
      return;
    }
    const stack = stackRef.current as HTMLElement | null;
    const viewElement = (key: IMenuView) =>
      (key === 'page' ? pageViewRef : listViewRef)
        .current as HTMLElement | null;
    const entering = viewElement(shownView);
    const leaving = viewElement(leavingView);
    if (!stack || !entering || !leaving) {
      setLeavingView(undefined);
      return;
    }
    const isReduced = Boolean(
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    );
    const shift = isReduced ? 0 : MENU_SHIFT;
    const isForward = shownView === 'page';
    // Clipped only while they pass: at rest, Save sticks to the panel's foot, which a clipping box would stop.
    stack.style.overflow = 'clip';
    const animations = [
      entering.animate(
        [
          {
            opacity: 0,
            transform: `translateX(${isForward ? shift : -shift}px)`,
          },
          { opacity: 1, transform: 'translateX(0)' },
        ],
        { duration: MENU_ENTER_MS, easing: MENU_EASE, fill: 'backwards' },
      ),
      leaving.animate(
        [
          { opacity: 1, transform: 'translateX(0)' },
          {
            opacity: 0,
            transform: `translateX(${isForward ? -shift : shift}px)`,
          },
        ],
        { duration: MENU_EXIT_MS, easing: MENU_EASE, fill: 'forwards' },
      ),
    ];
    if (!isReduced) {
      animations.push(
        stack.animate(
          [
            { height: `${leaving.offsetHeight}px` },
            { height: `${entering.offsetHeight}px` },
          ],
          { duration: MENU_ENTER_MS, easing: MENU_EASE },
        ),
      );
    }
    let isCurrent = true;
    void Promise.all(animations.map((animation) => animation.finished))
      .then(() => {
        if (isCurrent) {
          setLeavingView(undefined);
        }
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
      animations.forEach((animation) => animation.cancel());
      stack.style.overflow = '';
    };
  }, [leavingView, shownView]);
  // Back on the items, the keyboard is where it left them: on Custom.
  const customKey = items.find((item) => item.isCustom)?.key;
  const previousShownViewRef = useRef(shownView);
  useLayoutEffect(() => {
    const previous = previousShownViewRef.current;
    previousShownViewRef.current = shownView;
    if (previous === 'page' && shownView === 'list') {
      focusItem(customKey);
    }
  }, [customKey, focusItem, shownView]);
  const pick = useCallback(
    (item: ISignatureConfirmMenuItem, input: IMenuInput) => {
      if (item.isCustom) {
        setNavInput(input);
      }
      item.onPick();
    },
    [],
  );
  const goBack = useCallback(
    (input: IMenuInput) => {
      setNavInput(input);
      shownPage?.onBack();
    },
    [shownPage],
  );

  useEffect(() => {
    const list = listRef.current as HTMLElement | null;
    if (platformEnv.isNative || !list) {
      return;
    }
    const keyOf = (target: EventTarget | null) => {
      for (const [key, element] of itemElements.current) {
        if (element.contains(target as Node)) {
          return key;
        }
      }
      return undefined;
    };
    const focusedKey = () => keyOf(globalThis.document?.activeElement ?? null);
    const onPointerUp = (event: PointerEvent) => {
      const press = signatureConfirmMenuPress.current;
      const key = keyOf(event.target);
      if (
        !press ||
        !key ||
        Math.hypot(event.clientX - press.x, event.clientY - press.y) <=
          MENU_DRAG_PICK_DISTANCE
      ) {
        return;
      }
      const item = itemsRef.current.find((each) => each.key === key);
      if (item) {
        pick(item, 'pointer');
      }
    };
    // On a move, not an enter: an item that only comes under a still pointer (the list opening under it) doesn't take
    // the light from the arrow keys. While the keyboard is on the items, it follows the light, so Enter picks what is
    // lit.
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') {
        return;
      }
      const key = keyOf(event.target);
      if (!key) {
        return;
      }
      setActiveKey(key);
      if (focusedKey() !== undefined) {
        itemElements.current.get(key)?.focus({ preventScroll: true });
      }
    };
    const onPointerLeave = () => setActiveKey(focusedKey());
    // A press that starts in the menu is a click of its own.
    const onPointerDown = () => {
      signatureConfirmMenuPress.current = undefined;
    };
    list.addEventListener('pointerup', onPointerUp);
    list.addEventListener('pointermove', onPointerMove);
    list.addEventListener('pointerleave', onPointerLeave);
    list.addEventListener('pointerdown', onPointerDown);
    return () => {
      list.removeEventListener('pointerup', onPointerUp);
      list.removeEventListener('pointermove', onPointerMove);
      list.removeEventListener('pointerleave', onPointerLeave);
      list.removeEventListener('pointerdown', onPointerDown);
    };
  }, [pick]);
  const onKeyDownAt =
    (index: number, item: ISignatureConfirmMenuItem) =>
    (event: KeyboardEvent<HTMLElement>) => {
      const keys = itemsRef.current.map((each) => each.key);
      let next: number | undefined;
      if (event.key === 'ArrowDown') {
        next = Math.min(keys.length - 1, index + 1);
      } else if (event.key === 'ArrowUp') {
        next = Math.max(0, index - 1);
      } else if (event.key === 'Home') {
        next = 0;
      } else if (event.key === 'End') {
        next = keys.length - 1;
      }
      if (next !== undefined) {
        event.preventDefault();
        focusItem(keys[next]);
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (event.key === 'Enter' && !event.repeat) {
          pick(item, 'keyboard');
        }
      }
    };
  const separator = (
    <YStack
      aria-hidden
      mx="$-1"
      my="$1"
      borderTopWidth={0.5}
      borderTopColor="$borderSubdued"
    />
  );
  const listView = (
    <YStack ref={listRef} role="radiogroup" aria-label={label}>
      {items.map((item, index) => {
        const isFirstCustom =
          item.isCustom && index > 0 && !items[index - 1]?.isCustom;
        return (
          <YStack key={item.key}>
            {isFirstCustom ? separator : null}
            <XStack
              ref={(element: TamaguiElement | null) => {
                if (element) {
                  itemElements.current.set(
                    item.key,
                    element as unknown as HTMLElement,
                  );
                } else {
                  itemElements.current.delete(item.key);
                }
              }}
              role="radio"
              aria-checked={item.isSelected}
              tabIndex={item.key === tabStopKey ? 0 : -1}
              onKeyDown={onKeyDownAt(index, item)}
              onKeyUp={(event: KeyboardEvent<HTMLElement>) => {
                if (event.key === ' ') {
                  event.preventDefault();
                  pick(item, 'keyboard');
                }
              }}
              onFocus={() => setActiveKey(item.key)}
              onBlur={() =>
                setActiveKey((key) => (key === item.key ? undefined : key))
              }
              onPress={() => pick(item, 'pointer')}
              cursor="default"
              userSelect="none"
              alignItems="center"
              gap="$2"
              minHeight={32}
              px="$2"
              py="$1.5"
              borderRadius="$2"
              borderCurve="continuous"
              bg={item.key === activeKey ? '$bgHover' : undefined}
              pressStyle={{ bg: '$bgActive' }}
              // The light is what says where the keyboard is.
              focusVisibleStyle={{ outlineStyle: 'none' }}
            >
              <Icon
                name="CheckLargeOutline"
                size="$4"
                color="$iconActive"
                opacity={item.isSelected ? 1 : 0}
              />
              <SizableText
                flex={1}
                minWidth={0}
                numberOfLines={1}
                size="$bodyMd"
              >
                {item.label}
              </SizableText>
              {item.value ? (
                <XStack flexShrink={0} ml="$2">
                  {item.value}
                </XStack>
              ) : null}
              {item.isCustom ? (
                <Icon
                  name="ChevronRightSmallOutline"
                  size="$5"
                  color="$iconSubdued"
                  mr="$-1"
                />
              ) : null}
            </XStack>
          </YStack>
        );
      })}
    </YStack>
  );
  const pageView = shownPage ? (
    <YStack>
      {/* Its way back: the arrow in the checks' column, the page's name after it; the whole line goes back. */}
      <XStack
        role="button"
        aria-label={intl.formatMessage({ id: ETranslations.global_back })}
        {...(platformEnv.isNative
          ? undefined
          : getSignGuardKeyProps(() => goBack('keyboard')))}
        onPress={() => goBack('pointer')}
        cursor="default"
        userSelect="none"
        alignItems="center"
        gap="$2"
        minHeight={32}
        px="$2"
        py="$1.5"
        borderRadius="$2"
        borderCurve="continuous"
        hoverStyle={{ bg: '$bgHover' }}
        pressStyle={{ bg: '$bgActive' }}
        focusVisibleStyle={ROW_FOCUS_RING}
      >
        <Icon
          name="ChevronLeftSmallOutline"
          size="$5"
          color="$iconSubdued"
          mx="$-0.5"
        />
        <SizableText size="$bodyMdMedium">{shownPage.title}</SizableText>
      </XStack>
      {separator}
      <YStack px="$2">{shownPage.content}</YStack>
    </YStack>
  ) : null;
  const isListLeaving = shownView === 'page' && leavingView === 'list';
  const isPageLeaving = shownView === 'list' && leavingView === 'page';
  return (
    <SignatureConfirmLabelColumn isEnabled={false}>
      <YStack p="$1">
        <YStack ref={stackRef} position="relative">
          {/* Kept while Custom's page shows, so the items come back as they were. */}
          <YStack
            ref={listViewRef}
            collapsable={platformEnv.isNativeAndroid ? false : undefined}
            aria-hidden={shownView !== 'list'}
            {...(isListLeaving ? LEAVING_VIEW : null)}
            {...(shownView === 'page' && !isListLeaving
              ? { display: 'none' as const }
              : null)}
          >
            {listView}
          </YStack>
          {shownView === 'page' || isPageLeaving ? (
            <YStack
              ref={pageViewRef}
              collapsable={platformEnv.isNativeAndroid ? false : undefined}
              aria-hidden={shownView !== 'page'}
              {...(isPageLeaving ? LEAVING_VIEW : null)}
            >
              {pageView}
            </YStack>
          ) : null}
        </YStack>
      </YStack>
    </SignatureConfirmLabelColumn>
  );
}

// Custom's Save, at the panel's foot: when its fields run past the window, they scroll under it and it stays in view.
// A speed-up's fee set by hand has Reset before it, as the page's footer does (D5).
export function SignatureConfirmMenuSave({
  isDisabled,
  onSave,
  testID,
  reset,
}: {
  isDisabled: boolean;
  onSave: () => void;
  testID: string;
  reset?: { onReset: () => void; testID: string };
}) {
  const intl = useIntl();
  const save = (
    <Button
      testID={testID}
      variant="primary"
      size="medium"
      flex={reset ? 1 : undefined}
      disabled={isDisabled}
      onPress={onSave}
    >
      {intl.formatMessage({ id: ETranslations.action_save })}
    </Button>
  );
  return (
    <YStack
      position="sticky"
      bottom={0}
      zIndex={1}
      bg="$bg"
      mx="$-3"
      px="$3"
      pt="$3"
      pb="$3"
      mb="$-1"
    >
      {reset ? (
        <XStack gap="$2.5">
          <Button
            testID={reset.testID}
            variant="secondary"
            size="medium"
            flex={1}
            onPress={reset.onReset}
          >
            {intl.formatMessage({ id: ETranslations.global_reset })}
          </Button>
          {save}
        </XStack>
      ) : (
        save
      )}
    </YStack>
  );
}
