import type { ReactElement } from 'react';
import { startTransition, useEffect, useMemo, useState } from 'react';

import { useIsFocused } from '@react-navigation/core';
import { View } from 'react-native';

import { useTheme } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

const PORTFOLIO_BATCH_SIZE = 8;

// The native pager can move its header without updating measureInWindow.
// Yield between batches without relying on the parent scroll offset.
export function BatchedPerpRows({
  children,
  placeholderHeight = 72,
}: {
  children: ReactElement[];
  placeholderHeight?: number;
}) {
  const focused = useIsFocused();
  const [limit, setLimit] = useState(PORTFOLIO_BATCH_SIZE);
  const remaining = platformEnv.isNative ? children.length - limit : 0;
  useEffect(() => {
    if (!focused || remaining <= 0) return;
    const frame = requestAnimationFrame(() => {
      startTransition(() => setLimit((count) => count + PORTFOLIO_BATCH_SIZE));
    });
    return () => cancelAnimationFrame(frame);
  }, [focused, limit, remaining]);
  // Keep the same fragment nesting on the final batch. Non-interactive
  // placeholders give a fast fling a visible target without mounting cards.
  const placeholderColor = useTheme().neutral3.val;
  const loading = remaining > 0;
  const placeholders = useMemo(() => {
    if (!loading) return null;
    const style = {
      height: placeholderHeight,
      borderRadius: 24,
      backgroundColor: placeholderColor,
    };
    return children.map((child) => (
      <View key={child.key} pointerEvents="none" style={style} />
    ));
  }, [children, loading, placeholderColor, placeholderHeight]);
  return (
    <>
      {loading ? children.slice(0, limit) : children}
      {placeholders?.slice(limit)}
    </>
  );
}
