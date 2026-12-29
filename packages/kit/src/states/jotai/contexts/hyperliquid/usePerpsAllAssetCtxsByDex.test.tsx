/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import type { IPerpsAssetCtx } from '@onekeyhq/shared/types/hyperliquid';

import {
  ProviderJotaiContextHyperliquid,
  perpsAllAssetCtxsAtom,
  usePerpsAllAssetCtxsByDex,
} from './atoms';

function createWrapper(store: ReturnType<typeof createStore>) {
  return function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextHyperliquid store={store}>
        {children}
      </ProviderJotaiContextHyperliquid>
    );
  };
}

function ctxs(markPx: string): IPerpsAssetCtx[][] {
  return [[{ markPx } as IPerpsAssetCtx]];
}

function renderGated(initialLive: boolean) {
  const store = createStore();
  let renders = 0;
  const hook = renderHook(
    ({ live }: { live: boolean }) => {
      renders += 1;
      return usePerpsAllAssetCtxsByDex(live);
    },
    { initialProps: { live: initialLive }, wrapper: createWrapper(store) },
  );
  const push = (markPx: string) =>
    act(() => {
      store.set(perpsAllAssetCtxsAtom(), { assetCtxsByDex: ctxs(markPx) });
    });
  return { hook, push, renders: () => renders };
}

describe('usePerpsAllAssetCtxsByDex', () => {
  it('re-renders on every push while live', () => {
    const { hook, push, renders } = renderGated(true);
    push('1');
    push('2');

    expect(renders()).toBe(3);
    expect(hook.result.current).toEqual(ctxs('2'));
  });

  it('renders the first data, then ignores pushes while not live', () => {
    const { hook, push, renders } = renderGated(false);
    push('1');
    const rendersAfterFirstData = renders();
    push('2');
    push('3');

    expect(rendersAfterFirstData).toBe(2);
    expect(renders()).toBe(2);
    expect(hook.result.current).toEqual(ctxs('1'));
  });

  it('returns the latest snapshot when something else re-renders it', () => {
    const { hook, push } = renderGated(false);
    push('1');
    push('2');

    hook.rerender({ live: false });

    expect(hook.result.current).toEqual(ctxs('2'));
  });
});
