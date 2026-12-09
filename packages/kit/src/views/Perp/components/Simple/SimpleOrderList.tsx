import { createContext, useMemo, useRef } from 'react';
import type { PropsWithChildren } from 'react';

import { Dimensions } from 'react-native';

import { YStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getCurrentVisibilityState } from '@onekeyhq/shared/src/utils/appVisibility';

import type { LayoutRectangle, ViewInstance } from 'react-native';

type IObserveOrder = (
  layout: LayoutRectangle,
  onVisible: () => void,
) => () => void;

export const NativeOrderVisibilityContext = createContext<
  IObserveOrder | undefined
>(undefined);

export function SimpleOrderList({ children }: PropsWithChildren) {
  const list = useRef<ViewInstance>(null);
  const observe = useMemo<IObserveOrder>(() => {
    const waiting = new Map<() => void, LayoutRectangle>();
    let timer: ReturnType<typeof setInterval> | undefined;
    let previousTop: number | undefined;
    let previousBottom: number | undefined;
    const measure = () => {
      if (!getCurrentVisibilityState()) return;
      list.current?.measureInWindow((x, y, width, height) => {
        if (!getCurrentVisibilityState()) return;
        const window = Dimensions.get('window');
        if (width <= 0 || x >= window.width || x + width <= 0) return;
        const top = Math.max(0, -y);
        const bottom = Math.min(height, window.height - y);
        // Rows report positions relative to this stack. A stationary viewport
        // needs one native measurement and no traversal of offscreen orders.
        if (top === previousTop && bottom === previousBottom) return;
        previousTop = top;
        previousBottom = bottom;
        if (bottom <= top) return;
        for (const [onVisible, row] of waiting) {
          if (row.height > 0 && row.y < bottom && row.y + row.height > top) {
            onVisible();
          }
        }
      });
    };
    return (layout, onVisible) => {
      waiting.set(onVisible, layout);
      previousTop = undefined;
      // The home pager moves its header natively without a JS scroll event.
      timer ??= setInterval(measure, 300);
      return () => {
        waiting.delete(onVisible);
        if (waiting.size === 0) {
          clearInterval(timer);
          timer = undefined;
        }
      };
    };
  }, []);
  return (
    <NativeOrderVisibilityContext.Provider
      value={platformEnv.isNative ? observe : undefined}
    >
      <YStack ref={list} collapsable={false} gap="$3">
        {children}
      </YStack>
    </NativeOrderVisibilityContext.Provider>
  );
}
