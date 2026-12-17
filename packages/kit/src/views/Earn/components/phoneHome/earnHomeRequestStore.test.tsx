/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  answerEarnHomeRequest,
  clearEarnHomeCategoryRequest,
  clearEarnHomeLoansTabRequest,
  isEarnHomeRequestAnswered,
  requestEarnHomeCategory,
  requestEarnHomeLoansTab,
  useEarnHomeCategoryRequestStore,
  useEarnHomeLoansTabRequest,
} from './earnHomeRequestStore';

afterEach(() => {
  jest.useRealTimers();
});

it("keeps Compare all's kind until the home answers it", () => {
  const { result } = renderHook(() => useEarnHomeCategoryRequestStore());
  expect(result.current).toBeUndefined();
  act(() => requestEarnHomeCategory('eth'));
  const request = result.current;
  expect(request?.category).toBe('eth');
  // A home mounting later still finds it
  const later = renderHook(() => useEarnHomeCategoryRequestStore());
  expect(later.result.current).toBe(request);
  act(() => {
    if (request) clearEarnHomeCategoryRequest(request);
  });
  expect(result.current).toBeUndefined();
  expect(later.result.current).toBeUndefined();
});

it('never lets an answered request clear a newer one', () => {
  jest.useFakeTimers();
  jest.setSystemTime(1000);
  const { result } = renderHook(() => useEarnHomeCategoryRequestStore());
  act(() => requestEarnHomeCategory('eth'));
  const first = result.current;
  jest.setSystemTime(2000);
  act(() => requestEarnHomeCategory('stable'));
  act(() => {
    if (first) clearEarnHomeCategoryRequest(first);
  });
  expect(result.current).toEqual({ category: 'stable', at: 2000 });
  act(() => {
    if (result.current) clearEarnHomeCategoryRequest(result.current);
  });
});

it('answers a request once, for every home that mounts after it', () => {
  expect(isEarnHomeRequestAnswered('open', 5000)).toBe(false);
  answerEarnHomeRequest('open', 5000);
  expect(isEarnHomeRequestAnswered('open', 5000)).toBe(true);
  // Another kind, or a newer press, is a request of its own
  expect(isEarnHomeRequestAnswered('category', 5000)).toBe(false);
  expect(isEarnHomeRequestAnswered('open', 6000)).toBe(false);
});

it('keeps a request for the Loans tab until the home answers it', () => {
  jest.useFakeTimers();
  jest.setSystemTime(3000);
  const { result } = renderHook(() => useEarnHomeLoansTabRequest());
  expect(result.current).toBeUndefined();
  act(() => requestEarnHomeLoansTab());
  expect(result.current).toBe(3000);
  // A home mounting later still finds it
  const later = renderHook(() => useEarnHomeLoansTabRequest());
  expect(later.result.current).toBe(3000);
  // An answered request never clears a newer one
  jest.setSystemTime(4000);
  act(() => requestEarnHomeLoansTab());
  act(() => clearEarnHomeLoansTabRequest(3000));
  expect(result.current).toBe(4000);
  act(() => clearEarnHomeLoansTabRequest(4000));
  expect(result.current).toBeUndefined();
  expect(later.result.current).toBeUndefined();
});
