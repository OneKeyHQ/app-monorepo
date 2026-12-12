/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { useOneKeyWatermarkImage } from './useOneKeyWatermarkImage';

// Images the hook created, decoded when the test calls their `onload`.
const mockImages: { onload: (() => void) | null; src: string }[] = [];

class MockImage {
  onload: (() => void) | null = null;

  src = '';

  constructor() {
    mockImages.push(this);
  }
}

// The decoded watermark lives at module scope, so this file holds one test
// that starts before any chart has decoded it.
it('decodes the watermark once and gives every later chart it on its first render', () => {
  jest
    .spyOn(globalThis, 'Image')
    .mockImplementation(() => new MockImage() as unknown as HTMLImageElement);

  const first = renderHook(() => useOneKeyWatermarkImage());
  expect(first.result.current).toBeNull();
  expect(mockImages).toHaveLength(1);
  // The chart goes before the image is decoded, e.g. on an interval change.
  first.unmount();
  act(() => mockImages[0].onload?.());

  // Web remounts the chart on every interval change.
  const remounted = renderHook(() => useOneKeyWatermarkImage());
  expect(remounted.result.current).toBe(mockImages[0]);
  const another = renderHook(() => useOneKeyWatermarkImage());
  expect(another.result.current).toBe(mockImages[0]);
  expect(mockImages).toHaveLength(1);
});
