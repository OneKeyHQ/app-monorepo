/** @jest-environment jsdom */

import { createContext } from 'react';
import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { atom, getDefaultStore } from 'jotai';

import { CtxPriceDisplay, FavoriteTokenItem } from './FavoriteTokenItem';

const mockQuoteRender = jest.fn();
type ITestActiveCtx =
  | { coin: string; ctx: { markPrice: string; change24hPercent: number } }
  | undefined;
const mockPerpActiveCtxAtom = atom<ITestActiveCtx>(undefined);
const mockSpotActiveCtxAtom = atom<ITestActiveCtx>(undefined);
// Every spot pair's quote, replaced as a whole with each update.
const mockSpotCtxsMapAtom = atom<
  Record<string, { markPx: string; prevDayPx: string }>
>({});

const mockQuoteContext = createContext({
  selected: false,
  coin: '',
  marketPrice: '',
});

jest.mock('@onekeyhq/components', () => ({
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SizableText: ({ children }: { children?: ReactNode }) => {
    mockQuoteRender();
    return <span>{children}</span>;
  },
  NumberSizeableText: ({
    children,
    color,
  }: {
    children?: ReactNode;
    color?: string;
  }) => (
    <span data-testid="change" data-color={color}>
      {children}
    </span>
  ),
  Skeleton: () => null,
}));

jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => {
    const { useContext } = jest.requireActual<typeof import('react')>('react');
    const { selected, coin } = useContext(mockQuoteContext);
    return [{ mode: 'spot', coin: selected ? coin : 'OTHER' }];
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsCtxByCoin: () => {
    const { useContext } = jest.requireActual<typeof import('react')>('react');
    return {
      markPx: useContext(mockQuoteContext).marketPrice,
      prevDayPx: '3000',
    };
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsActiveAssetCtxAtom: { atom: () => mockPerpActiveCtxAtom },
  spotActiveAssetCtxAtom: { atom: () => mockSpotActiveCtxAtom },
  usePerpsActiveAssetAtom: () => {
    const { useContext } = jest.requireActual<typeof import('react')>('react');
    const { selected, coin } = useContext(mockQuoteContext);
    return [{ coin: selected ? coin : 'OTHER' }];
  },
  spotAssetCtxsMapAtom: { atom: () => mockSpotCtxsMapAtom },
}));

type IQuoteState = {
  selected: boolean;
  marketPrice: string;
  activePrice?: string;
  wrongCoin?: boolean;
  change?: number;
};

function renderFavorite(mode: 'perp' | 'spot', initial: IQuoteState) {
  let coin = mode === 'perp' ? 'kBONK' : '@2';
  const view = (state: IQuoteState & { coin: string }, percent = false) => {
    const activeCtx = state.activePrice
      ? {
          coin: state.wrongCoin ? 'OTHER' : coin,
          ctx: {
            markPrice: state.activePrice,
            change24hPercent: state.change ?? -8,
          },
        }
      : undefined;
    getDefaultStore().set(mockPerpActiveCtxAtom, activeCtx);
    getDefaultStore().set(mockSpotActiveCtxAtom, activeCtx);
    getDefaultStore().set(mockSpotCtxsMapAtom, {
      [state.coin]: { markPx: state.marketPrice, prevDayPx: '100' },
    });
    return (
      <mockQuoteContext.Provider value={state}>
        <FavoriteTokenItem
          displayName={coin}
          coinName={coin}
          imageTokenName={coin}
          assetId={1}
          dexIndex={0}
          mode={mode}
          displayMode={percent ? 'percent' : 'price'}
          onPress={jest.fn()}
        />
      </mockQuoteContext.Provider>
    );
  };
  const result = render(view({ ...initial, coin }));
  return {
    ...result,
    update: (state: IQuoteState, percent = false) =>
      act(() => result.rerender(view({ ...state, coin }, percent))),
    replaceCoin: (state: IQuoteState) => {
      coin = mode === 'perp' ? 'ETH' : '@1';
      act(() => result.rerender(view({ ...state, coin })));
    },
  };
}

function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

const marketState: IQuoteState = {
  selected: false,
  marketPrice: '0.00346',
  activePrice: '0.003459',
};
const selectedState = { ...marketState, selected: true };

describe.each(['perp', 'spot'] as const)(
  '%s favorite source transitions',
  (mode) => {
    it('holds the quote during rapid switches, then follows active ticks without ongoing delay', () => {
      const { getByText, update } = renderFavorite(mode, marketState);
      for (const selected of [true, false, true, false, true]) {
        update({ ...marketState, selected });
        advance(40);
        expect(getByText('0.00346')).toBeTruthy();
      }
      advance(250);
      expect(getByText('0.003459')).toBeTruthy();
      update({ ...selectedState, activePrice: '0.003458' });
      expect(getByText('0.003458')).toBeTruthy();
    });

    it('uses the latest pending quote without restarting the window on each tick', () => {
      const { getByText, update } = renderFavorite(mode, marketState);
      update(selectedState);
      for (const activePrice of [
        '0.003457',
        '0.003458',
        '0.003459',
        '0.003461',
      ]) {
        advance(50);
        update({ ...selectedState, activePrice });
        expect(getByText('0.00346')).toBeTruthy();
      }
      advance(50);
      expect(getByText('0.003461')).toBeTruthy();
    });

    it('keeps the last active quote while leaving, then resumes market ticks', () => {
      const { getByText, update } = renderFavorite(mode, selectedState);
      expect(getByText('0.003459')).toBeTruthy();
      update(marketState);
      expect(getByText('0.003459')).toBeTruthy();
      update({ ...marketState, marketPrice: '0.003461' });
      advance(250);
      expect(getByText('0.003461')).toBeTruthy();
      update({ ...marketState, marketPrice: '0.003462' });
      expect(getByText('0.003462')).toBeTruthy();
    });

    it('rejects a wrong coin and transitions when matching active data eventually arrives', () => {
      const { getByText, update } = renderFavorite(mode, {
        ...selectedState,
        wrongCoin: true,
      });
      advance(1000);
      expect(getByText('0.00346')).toBeTruthy();
      update({ ...selectedState, activePrice: undefined });
      expect(getByText('0.00346')).toBeTruthy();
      update(selectedState);
      expect(getByText('0.00346')).toBeTruthy();
      advance(250);
      expect(getByText('0.003459')).toBeTruthy();
    });

    it('cancels an obsolete handoff when switching back before it completes', () => {
      const { getByText, update } = renderFavorite(mode, selectedState);
      update(marketState);
      advance(100);
      update({ ...selectedState, activePrice: '0.003461' });
      expect(getByText('0.003461')).toBeTruthy();
      expect(jest.getTimerCount()).toBe(0);
      // Cross the obsolete timer's deadline, then deliver another live tick.
      advance(150);
      update({ ...selectedState, activePrice: '0.003462' });
      expect(getByText('0.003462')).toBeTruthy();
    });

    it('holds price and percentage together and uses the latest percentage at handoff', () => {
      const { getByTestId, update } = renderFavorite(mode, marketState);
      update({ ...selectedState, change: -8 }, true);
      expect(Number(getByTestId('change').textContent)).not.toBe(-8);
      advance(150);
      update({ ...selectedState, change: 12 }, true);
      advance(100);
      expect(Number(getByTestId('change').textContent)).toBe(12);
      expect(getByTestId('change').getAttribute('data-color')).toBe(
        '$textSuccess',
      );
      update({ ...selectedState, change: -3 }, true);
      expect(Number(getByTestId('change').textContent)).toBe(-3);
      expect(getByTestId('change').getAttribute('data-color')).toBe(
        '$textCritical',
      );
    });

    it('does not retain the old coin snapshot if the item identity changes', () => {
      const { getByText, update, replaceCoin } = renderFavorite(
        mode,
        marketState,
      );
      update(selectedState);
      advance(100);
      replaceCoin({ ...selectedState, activePrice: '3150' });
      expect(getByText('3150')).toBeTruthy();
      advance(500);
      expect(getByText('3150')).toBeTruthy();
    });

    it('does not rerender an inactive favorite on either active quote stream', () => {
      const { getByText } = renderFavorite(mode, marketState);
      mockQuoteRender.mockClear();
      for (const activeAtom of [mockPerpActiveCtxAtom, mockSpotActiveCtxAtom]) {
        act(() =>
          getDefaultStore().set(activeAtom, {
            coin: 'OTHER',
            ctx: { markPrice: '65000', change24hPercent: 3 },
          }),
        );
      }
      expect(getByText('0.00346')).toBeTruthy();
      expect(mockQuoteRender).not.toHaveBeenCalled();
    });

    it("does not rerender on another spot pair's quote", () => {
      const { getByText } = renderFavorite(mode, marketState);
      mockQuoteRender.mockClear();
      act(() =>
        getDefaultStore().set(mockSpotCtxsMapAtom, (current) => ({
          ...current,
          '@9': { markPx: '65000', prevDayPx: '64000' },
        })),
      );
      expect(getByText('0.00346')).toBeTruthy();
      expect(mockQuoteRender).not.toHaveBeenCalled();
    });

    // A split chart panel prices its token by the latest trade and takes
    // only the 24h change from the quote.
    it('shows only the 24h change in percent mode', () => {
      const renderQuote = (state: {
        selected: boolean;
        coin: string;
        marketPrice: string;
      }) => {
        getDefaultStore().set(mockSpotCtxsMapAtom, {
          [state.coin]: { markPx: state.marketPrice, prevDayPx: '100' },
        });
        return render(
          <mockQuoteContext.Provider value={state}>
            <CtxPriceDisplay
              coinName={state.coin}
              assetId={1}
              dexIndex={0}
              mode={mode}
              displayMode="percent"
            />
          </mockQuoteContext.Provider>,
        );
      };
      const { getByTestId, queryByText } = renderQuote({
        selected: false,
        coin: mode === 'perp' ? 'kBONK' : '@2',
        marketPrice: '0.00346',
      });
      expect(Number(getByTestId('change').textContent)).toBeLessThan(0);
      expect(queryByText('0.00346')).toBeNull();
    });

    it('cleans up a pending handoff on unmount', () => {
      const { update, unmount } = renderFavorite(mode, marketState);
      const timersBefore = jest.getTimerCount();
      update(selectedState);
      expect(jest.getTimerCount()).toBeGreaterThan(timersBefore);
      unmount();
      expect(jest.getTimerCount()).toBe(timersBefore);
    });
  },
);
