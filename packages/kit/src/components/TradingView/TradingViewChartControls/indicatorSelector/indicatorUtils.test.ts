// cspell:ignore MACD
import {
  canToggleTradingViewNativeIndicatorOn,
  commitNativeIndicatorSelection,
  getIndicatorSections,
  getNativeIndicatorSelectionUpdates,
  getTradingViewNativeSubIndicatorCount,
  getTradingViewNativeSubIndicatorPaneCounts,
} from './indicatorUtils';

import type { ITradingViewIndicatorOption } from '../types';

describe('native indicator selector utilities', () => {
  it('groups canonical ids and ignores unknown options', () => {
    const main = { label: 'MA', value: 'bridge-main' };
    const sub = { label: 'MACD bridge label', value: 'MACD' };
    const unknown = { label: 'Unknown', value: 'UNKNOWN' };

    expect(getIndicatorSections([main, sub, unknown])).toEqual({
      mainIndicators: [main],
      subIndicators: [sub],
    });
  });

  it('does not count or cap unknown ids as sub-indicators', () => {
    const activeIndicatorValues = new Set(['VOL', 'UNKNOWN']);

    expect(getTradingViewNativeSubIndicatorCount(activeIndicatorValues)).toBe(
      1,
    );
    expect(
      canToggleTradingViewNativeIndicatorOn({
        activeIndicatorValues,
        indicatorValue: 'UNKNOWN',
        maxSelectableSubIndicatorCount: 1,
      }),
    ).toBe(true);
    expect(
      canToggleTradingViewNativeIndicatorOn({
        activeIndicatorValues,
        indicatorValue: 'MACD',
        maxSelectableSubIndicatorCount: 1,
      }),
    ).toBe(false);
  });

  it('counts every pane of an indicator shown more than once against the limit', () => {
    // VOL and three MACD panes: two indicators, four panes.
    const activeIndicatorValues = new Set(['VOL', 'MACD']);
    const subIndicatorPaneCounts = getTradingViewNativeSubIndicatorPaneCounts([
      { label: 'VOL', value: 'VOL', active: true },
      { label: 'MACD', value: 'MACD', active: true, paneCount: 3 },
      { label: 'RSI', value: 'RSI', active: false },
    ]);

    expect(subIndicatorPaneCounts).toEqual({ MACD: 3 });
    expect(
      getTradingViewNativeSubIndicatorCount(
        activeIndicatorValues,
        subIndicatorPaneCounts,
      ),
    ).toBe(4);
    const canToggleOn = (
      indicatorValue: string,
      maxSelectableSubIndicatorCount: number,
    ) =>
      canToggleTradingViewNativeIndicatorOn({
        activeIndicatorValues,
        indicatorValue,
        maxSelectableSubIndicatorCount,
        subIndicatorPaneCounts,
      });
    expect(canToggleOn('RSI', 4)).toBe(false);
    expect(canToggleOn('RSI', 5)).toBe(true);
    // Turning the shown ones off, or a main indicator on, is never limited.
    expect(canToggleOn('MACD', 4)).toBe(true);
    expect(canToggleOn('MA', 4)).toBe(true);
    // Without MACD its panes are free again.
    expect(
      canToggleTradingViewNativeIndicatorOn({
        activeIndicatorValues: new Set(['VOL']),
        indicatorValue: 'RSI',
        maxSelectableSubIndicatorCount: 4,
        subIndicatorPaneCounts,
      }),
    ).toBe(true);
  });

  it('counts every pane an indicator brings back when it is turned on again', () => {
    // MACD had three panes when the options were built. A selection dialog
    // that deselects it and selects it again gets all three back.
    const canToggleOn = (activeValues: string[], indicatorValue: string) =>
      canToggleTradingViewNativeIndicatorOn({
        activeIndicatorValues: new Set(activeValues),
        indicatorValue,
        maxSelectableSubIndicatorCount: 4,
        subIndicatorPaneCounts: { MACD: 3 },
      });

    expect(canToggleOn(['VOL'], 'MACD')).toBe(true);
    expect(canToggleOn(['VOL', 'RSI'], 'MACD')).toBe(false);
    expect(canToggleOn(['VOL', 'RSI', 'KDJ'], 'MACD')).toBe(false);
    // One with a single pane still fits next to them.
    expect(canToggleOn(['VOL', 'RSI'], 'KDJ')).toBe(true);
  });

  it('has no pane counts while every indicator has one pane', () => {
    expect(
      getTradingViewNativeSubIndicatorPaneCounts([
        { label: 'VOL', value: 'VOL', active: true },
        { label: 'MACD', value: 'MACD', active: true, paneCount: 1 },
      ]),
    ).toBeUndefined();
  });

  it('uses canonical values instead of display labels in updates', () => {
    const indicators: ITradingViewIndicatorOption[] = [
      { label: 'RSI', value: 'bridge-rsi' },
      { label: 'MACD bridge label', value: 'MACD' },
    ];

    expect(
      getNativeIndicatorSelectionUpdates({
        indicators,
        nextActiveIndicatorValues: new Set(['MACD']),
        originalActiveIndicatorValues: new Set(['bridge-rsi']),
      }),
    ).toEqual([
      ['RSI', false],
      ['MACD', true],
    ]);
  });

  it('commits the full selection atomically when supported', async () => {
    const indicators: ITradingViewIndicatorOption[] = [
      { label: 'VOL', value: 'VOL' },
      { label: 'MACD', value: 'MACD' },
      { label: 'RSI', value: 'RSI' },
    ];
    const onSelect = jest.fn();
    const onSelectionConfirm = jest.fn();

    await commitNativeIndicatorSelection({
      indicators,
      nextActiveIndicatorValues: new Set(['VOL', 'RSI']),
      onSelect,
      onSelectionConfirm,
      originalActiveIndicatorValues: new Set(['VOL', 'MACD']),
    });

    expect(onSelectionConfirm).toHaveBeenCalledWith({
      activeIndicatorValues: new Set(['VOL', 'RSI']),
      replaceMainIndicators: false,
      replaceSubIndicators: true,
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keeps sub-indicators out of a main-only selection replacement', async () => {
    const indicators: ITradingViewIndicatorOption[] = [
      { label: 'MA', value: 'MA' },
      { label: 'VOL', value: 'VOL' },
    ];
    const onSelectionConfirm = jest.fn();

    await commitNativeIndicatorSelection({
      indicators,
      nextActiveIndicatorValues: new Set(['MA', 'VOL']),
      onSelect: jest.fn(),
      onSelectionConfirm,
      originalActiveIndicatorValues: new Set(['VOL']),
    });

    expect(onSelectionConfirm).toHaveBeenCalledWith({
      activeIndicatorValues: new Set(['MA', 'VOL']),
      replaceMainIndicators: true,
      replaceSubIndicators: false,
    });
  });

  it('keeps per-indicator updates for legacy callers', async () => {
    const indicators: ITradingViewIndicatorOption[] = [
      { label: 'VOL', value: 'VOL' },
      { label: 'MACD', value: 'MACD' },
      { label: 'RSI', value: 'RSI' },
    ];
    const onSelect = jest.fn();

    await commitNativeIndicatorSelection({
      indicators,
      nextActiveIndicatorValues: new Set(['VOL', 'RSI']),
      onSelect,
      originalActiveIndicatorValues: new Set(['VOL', 'MACD']),
    });

    expect(onSelect.mock.calls).toEqual([
      ['MACD', false],
      ['RSI', true],
    ]);
  });
});
