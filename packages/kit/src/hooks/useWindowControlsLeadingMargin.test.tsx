/** @jest-environment jsdom */

import { act, render, screen } from '@testing-library/react';

import { useWindowControlsLeadingMargin } from './useWindowControlsLeadingMargin';

let mockWindowX = 0;
let mockWindowLeft = 100;
let mockDimensions = { width: 800, height: 1100 };
let mockMeasureCount = 0;

jest.mock('@onekeyhq/components', () => ({
  useTabSceneWindow: () => mockDimensions,
}));
jest.mock('@onekeyhq/shared/src/modules/WindowControlsInsets', () => ({
  useWindowControlsLeadingOffset: (padding: number) =>
    Math.max(0, mockWindowLeft - padding),
}));

function Row({ enabled }: { enabled?: boolean }) {
  const { ref, onLayout, margin } = useWindowControlsLeadingMargin({
    contentPadding: 20,
    enabled,
  });
  ref.current = {
    measureInWindow: (callback: (x: number) => void) => {
      mockMeasureCount += 1;
      callback(mockWindowX);
    },
  } as unknown as typeof ref.current;
  return (
    <button type="button" data-testid="row" onClick={onLayout}>
      {margin}
    </button>
  );
}

function renderedMargin() {
  return Number(screen.getByTestId('row').textContent);
}

describe('useWindowControlsLeadingMargin', () => {
  beforeEach(() => {
    mockWindowX = 0;
    mockWindowLeft = 100;
    mockDimensions = { width: 800, height: 1100 };
    mockMeasureCount = 0;
  });

  it('clears the controls at the window edge', () => {
    render(<Row />);
    expect(renderedMargin()).toBe(80);
  });

  it('only offsets the part still overlapping the controls', () => {
    mockWindowX = 50;
    render(<Row />);
    act(() => screen.getByTestId('row').click());
    expect(renderedMargin()).toBe(30);
  });

  it('follows the host when the window is resized', () => {
    const { rerender } = render(<Row />);
    act(() => screen.getByTestId('row').click());
    expect(renderedMargin()).toBe(80);

    mockWindowX = 300;
    mockDimensions = { width: 1100, height: 800 };
    rerender(<Row />);
    expect(renderedMargin()).toBe(0);
  });

  it.each([0, 9])('adds nothing in full screen with a %spt inset', (inset) => {
    mockWindowLeft = inset;
    render(<Row />);
    expect(renderedMargin()).toBe(0);
    expect(mockMeasureCount).toBe(0);
  });

  it('adds nothing and skips measuring when disabled', () => {
    render(<Row enabled={false} />);
    act(() => screen.getByTestId('row').click());
    expect(renderedMargin()).toBe(0);
    expect(mockMeasureCount).toBe(0);
  });
});
