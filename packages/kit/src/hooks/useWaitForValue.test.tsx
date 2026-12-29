/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useWaitForValue } from './useWaitForValue';

type IValues = Record<string, string>;

describe('useWaitForValue', () => {
  it('settles with the value once it is defined', async () => {
    const { result, rerender } = renderHook(
      ({ value }: { value?: IValues }) => useWaitForValue(value),
      { initialProps: {} },
    );
    const request = result.current();
    const values = { 'evm--1': '2.21' };

    rerender({ value: values });

    await expect(request).resolves.toBe(values);
  });

  it('gives a value that is already defined at once', async () => {
    const values = { 'evm--1': '2.21' };
    const { result } = renderHook(() => useWaitForValue(values));

    await expect(result.current()).resolves.toBe(values);
  });

  it('settles with undefined when the caller unmounts first', async () => {
    const { result, unmount } = renderHook(() =>
      useWaitForValue<IValues>(undefined),
    );
    const request = result.current();

    unmount();

    await expect(request).resolves.toBeUndefined();
  });
});
