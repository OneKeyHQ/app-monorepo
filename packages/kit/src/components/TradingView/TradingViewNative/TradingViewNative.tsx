import { Suspense, lazy } from 'react';

import { loadTradingViewNativeContainer } from './loadTradingViewNativeContainer';

import type { ITradingViewNativeProps } from './types';

const LazyTradingViewNativeContainer = lazy(async () => {
  const { TradingViewNativeContainer } = await loadTradingViewNativeContainer();
  return { default: TradingViewNativeContainer };
});

export function TradingViewNative(props: ITradingViewNativeProps) {
  return (
    <Suspense fallback={null}>
      <LazyTradingViewNativeContainer {...props} />
    </Suspense>
  );
}
