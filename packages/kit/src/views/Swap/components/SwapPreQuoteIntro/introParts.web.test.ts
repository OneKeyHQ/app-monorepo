/** @jest-environment jsdom */

import { createElement } from 'react';
import type { HTMLAttributes } from 'react';

import { act, render, renderHook, screen } from '@testing-library/react';

import {
  FEATURE_LINGER_MS,
  FEATURE_SETTLE_MS,
  FeatureCells,
  useIntroRuns,
} from './introParts.web';
import { ENTER_PAUSE_MS } from './introStage.web';

// Whether the app is on its trade tab.
let mockTabListener: ((isFocus: boolean) => void) | undefined;

jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: (_tab: string, listener: (isFocus: boolean) => void) => {
    mockTabListener = listener;
  },
}));

// Plain elements with what a screen reader gets from the real ones.
jest.mock('@onekeyhq/components', () => {
  const element = ({
    role,
    children,
    'aria-labelledby': labelledBy,
    'aria-describedby': describedBy,
  }: HTMLAttributes<HTMLElement>) =>
    jest.requireActual<typeof import('react')>('react').createElement(
      'div',
      {
        role,
        'aria-labelledby': labelledBy,
        'aria-describedby': describedBy,
      },
      children,
    );
  return {
    Icon: () => null,
    SizableText: element,
    Stack: element,
    XStack: element,
    YStack: element,
  };
});

const renderRuns = (card: 'swap' | 'twap', playsFirst: boolean) =>
  renderHook(() => useIntroRuns(card, playsFirst));
type IRuns = ReturnType<typeof renderRuns>['result'];

const endRun = (result: IRuns) =>
  act(() => result.current.onRunEnd(result.current.replay));
const wait = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

describe('useIntroRuns', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockTabListener = undefined;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('plays the first time each card opens, and not when it opens again', () => {
    // Opened over a quote, or gone before its run began, it has not played yet.
    renderRuns('swap', false).unmount();
    const passing = renderRuns('swap', true);
    wait(ENTER_PAUSE_MS - 1);
    passing.unmount();
    // Loaded ahead of time, on another of the app's tabs.
    const ahead = renderRuns('swap', true);
    act(() => mockTabListener?.(false));
    wait(10 * ENTER_PAUSE_MS);
    ahead.unmount();

    const first = renderRuns('swap', true);
    expect(first.result.current.autoPlay).toBe(true);
    expect(first.result.current.playing).toBe(true);
    // Another tab inside the trade page, in the middle of the run.
    wait(ENTER_PAUSE_MS);
    first.unmount();
    const twap = renderRuns('twap', true);
    expect(twap.result.current.playing).toBe(true);
    twap.unmount();

    const again = renderRuns('swap', true);
    expect(again.result.current.autoPlay).toBe(false);
    expect(again.result.current.playing).toBe(false);
  });

  it('does not play by itself after the user has replayed it', () => {
    // Opened as an amount was cleared, so it has not played yet.
    const opened = renderRuns('twap', false);
    act(() => opened.result.current.playAgain());
    wait(0);
    opened.unmount();

    const again = renderRuns('twap', true);
    expect(again.result.current.playing).toBe(false);
  });

  it('rests after a run, however long the page is left alone', () => {
    const { result } = renderRuns('swap', false);

    act(() => result.current.playAgain());
    endRun(result);
    wait(10 * 60_000);
    expect(result.current.playing).toBe(false);
  });

  it('plays when the user comes back from another of the app tabs', () => {
    const { result } = renderRuns('swap', false);

    // A dialog opening and closing is a change of route on the same tab.
    act(() => mockTabListener?.(true));
    expect(result.current.playing).toBe(false);

    // The run waits at its start until they are back.
    act(() => mockTabListener?.(false));
    expect(result.current.replay).toBe(1);
    expect(result.current.held).toBe(true);
    act(() => mockTabListener?.(true));
    expect(result.current.held).toBe(false);
    expect(result.current.playing).toBe(true);
    expect(result.current.replay).toBe(1);
  });

  it('plays at once on replay', () => {
    const { result } = renderRuns('swap', false);

    act(() => result.current.playAgain());
    expect(result.current.playing).toBe(true);
    expect(result.current.entering).toBe(false);
    endRun(result);
    expect(result.current.playing).toBe(false);
  });

  it('starts with a pause as the user comes to the card', () => {
    const { result } = renderRuns('swap', false);
    expect(result.current.entering).toBe(true);

    act(() => result.current.playAgain());
    act(() => mockTabListener?.(false));
    act(() => mockTabListener?.(true));
    expect(result.current.entering).toBe(true);
  });

  it('starts a run over when the pointer leaves a feature that stopped it', () => {
    const { result } = renderRuns('swap', false);
    act(() => result.current.playAgain());

    act(() => result.current.setHoveredFeature(1));
    wait(FEATURE_SETTLE_MS);
    expect(result.current.settledFeature).toBe(1);
    expect(result.current.replay).toBe(1);

    act(() => result.current.setHoveredFeature(undefined));
    wait(FEATURE_LINGER_MS);
    expect(result.current.settledFeature).toBeUndefined();
    expect(result.current.replay).toBe(2);

    // After a run has ended, the demo goes back to its last moment instead.
    endRun(result);
    act(() => result.current.setHoveredFeature(1));
    wait(FEATURE_SETTLE_MS);
    act(() => result.current.setHoveredFeature(undefined));
    wait(FEATURE_LINGER_MS);
    expect(result.current.settledFeature).toBeUndefined();
    expect(result.current.replay).toBe(2);
  });

  it('stays with a feature for a while after the pointer has left', () => {
    const { result } = renderRuns('swap', false);
    act(() => result.current.setHoveredFeature(0));
    wait(FEATURE_SETTLE_MS);

    act(() => result.current.setHoveredFeature(undefined));
    wait(FEATURE_LINGER_MS - 1);
    expect(result.current.settledFeature).toBe(0);

    // Another feature takes over without that wait.
    act(() => result.current.setHoveredFeature(2));
    wait(FEATURE_SETTLE_MS);
    expect(result.current.settledFeature).toBe(2);
  });

  it('stays with the feature the keyboard is on as the pointer passes', () => {
    const { result } = renderRuns('swap', false);
    act(() => result.current.playAgain());
    act(() => result.current.setFocusedFeature(1));
    wait(FEATURE_SETTLE_MS);
    expect(result.current.settledFeature).toBe(1);

    act(() => result.current.setHoveredFeature(1));
    act(() => result.current.setHoveredFeature(undefined));
    wait(FEATURE_LINGER_MS);
    expect(result.current.settledFeature).toBe(1);
    expect(result.current.replay).toBe(1);

    // The pointer goes first on another feature, and then the keyboard's is back.
    act(() => result.current.setHoveredFeature(2));
    wait(FEATURE_SETTLE_MS);
    expect(result.current.settledFeature).toBe(2);
    act(() => result.current.setHoveredFeature(undefined));
    wait(FEATURE_LINGER_MS);
    expect(result.current.settledFeature).toBe(1);

    // The keyboard goes on while the pointer is still there.
    act(() => result.current.setHoveredFeature(1));
    act(() => result.current.setFocusedFeature(undefined));
    wait(FEATURE_LINGER_MS);
    expect(result.current.settledFeature).toBe(1);
    act(() => result.current.setHoveredFeature(undefined));
    wait(FEATURE_LINGER_MS);
    expect(result.current.settledFeature).toBeUndefined();
    expect(result.current.replay).toBe(2);
  });

  it('follows whichever of the pointer and the keyboard moved last', () => {
    const { result } = renderRuns('swap', false);
    act(() => result.current.setHoveredFeature(0));
    wait(FEATURE_SETTLE_MS);

    // The pointer rests there while the keyboard goes through the others.
    act(() => result.current.setFocusedFeature(1));
    wait(FEATURE_SETTLE_MS);
    expect(result.current.settledFeature).toBe(1);
    act(() => result.current.setFocusedFeature(undefined));
    act(() => result.current.setFocusedFeature(2));
    wait(FEATURE_SETTLE_MS);
    expect(result.current.settledFeature).toBe(2);

    // Out of the cells, it leaves the one the pointer is still on.
    act(() => result.current.setFocusedFeature(undefined));
    wait(FEATURE_SETTLE_MS);
    expect(result.current.settledFeature).toBe(0);
  });

  it('lets the feature go at once for a new run', () => {
    const { result } = renderRuns('swap', false);
    const pointAtFeatureAndLeave = () => {
      act(() => result.current.setHoveredFeature(1));
      wait(FEATURE_SETTLE_MS);
      act(() => result.current.setHoveredFeature(undefined));
    };

    pointAtFeatureAndLeave();
    act(() => result.current.playAgain());
    expect(result.current.settledFeature).toBeUndefined();
    wait(FEATURE_LINGER_MS);
    expect(result.current.replay).toBe(1);

    // The run for the user's return keeps its pause.
    pointAtFeatureAndLeave();
    act(() => mockTabListener?.(false));
    wait(FEATURE_LINGER_MS);
    expect(result.current.replay).toBe(2);
    expect(result.current.entering).toBe(true);
  });
});

describe('FeatureCells', () => {
  it('names each cell by its title and describes it by its sentence', () => {
    const cells = createElement(FeatureCells, {
      features: [
        { icon: 'HandCoinsSolid', title: 'Deep liquidity', desc: 'Many DEXs' },
        { icon: 'Shield2CheckSolid', title: 'MEV protection', desc: 'No bots' },
      ],
      activeFeature: 0,
      // Which of the two texts shows makes no difference.
      explainedFeature: 1,
      onHoverFeature: jest.fn(),
      onFocusFeature: jest.fn(),
    });
    // Both tabs can be in the page at once, each with cells of its own.
    render(createElement('div', null, cells, cells));

    for (const [name, description] of [
      ['Deep liquidity', 'Many DEXs'],
      ['MEV protection', 'No bots'],
    ]) {
      expect(screen.getAllByRole('group', { name, description })).toHaveLength(
        2,
      );
    }
    const ids = [...document.querySelectorAll('[id]')].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
