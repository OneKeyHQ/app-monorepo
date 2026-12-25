/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useStockShareTitleSize } from './useStockShareTitleSize';

import type { LayoutChangeEvent } from 'react-native';

const layout = (width: number) =>
  ({ nativeEvent: { layout: { width } } }) as LayoutChangeEvent;

function setup() {
  const view = renderHook(
    ({ textKey }) =>
      useStockShareTitleSize({
        textKey,
        columnGaps: { full: 36, compact: 20 },
      }),
    { initialProps: { textKey: 'a' } },
  );
  const send = (part: 'container' | 'main' | 'latest', width: number) =>
    act(() => view.result.current.handleLayout(part, layout(width)));
  return { ...view, send };
}

describe('useStockShareTitleSize', () => {
  it('steps down with the room and back up again', () => {
    const { result, send } = setup();
    send('container', 700);
    send('main', 260);
    send('latest', 260);
    expect(result.current.size).toBe('full');

    send('container', 579);
    expect(result.current.size).toBe('compact');
    // One column alone must not be paired with the other's full-size width.
    send('main', 200);
    expect(result.current.size).toBe('compact');
    send('latest', 200);
    expect(result.current.size).toBe('compact');

    send('container', 443);
    expect(result.current.size).toBe('inline');
    send('container', 444);
    expect(result.current.size).toBe('compact');
    send('container', 580);
    expect(result.current.size).toBe('full');
  });

  it('measures the full size again when the figures change length', () => {
    const { result, send, rerender } = setup();
    send('container', 500);
    send('main', 260);
    send('latest', 260);
    expect(result.current.size).toBe('compact');
    rerender({ textKey: 'b' });
    expect(result.current.size).toBe('full');
    send('main', 220);
    send('latest', 220);
    expect(result.current.size).toBe('full');
  });
});
