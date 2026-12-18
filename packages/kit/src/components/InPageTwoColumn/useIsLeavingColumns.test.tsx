/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { useIsLeavingColumns } from './useIsLeavingColumns';

type IProps = Parameters<typeof useIsLeavingColumns>[0];

let mockReportShown: (() => void) | undefined;
const navigation = {
  addListener: (_event: string, listener: () => void) => {
    mockReportShown = listener;
    return () => {
      mockReportShown = undefined;
    };
  },
} as unknown as IProps['navigation'];

const list: IProps = { hasDetail: false, isOnListPage: true, navigation };
const besideList: IProps = { ...list, hasDetail: true, isOnListPage: false };
const oneColumnDetail: IProps = { ...besideList, hasDetail: false };

const setup = (initialProps: IProps) =>
  renderHook(useIsLeavingColumns, { initialProps });

beforeEach(() => {
  jest.useFakeTimers();
  mockReportShown = undefined;
});
afterEach(() => jest.useRealTimers());

it('hides the closed detail until the list has taken its place', () => {
  const { result, rerender } = setup(besideList);
  expect(result.current).toBe(false);
  rerender(list);
  expect(result.current).toBe(true);
  act(() => mockReportShown?.());
  expect(result.current).toBe(false);
  expect(mockReportShown).toBeUndefined();
});

it('does not stay hidden when the stack never reports', () => {
  const { result, rerender } = setup(besideList);
  rerender(list);
  act(() => jest.runAllTimers());
  expect(result.current).toBe(false);
});

it('shows a detail that slides in beside the list', () => {
  const { result, rerender } = setup(list);
  rerender(besideList);
  expect(result.current).toBe(false);
});

it('keeps the slide of a one-column detail back to the list', () => {
  const { result, rerender } = setup(oneColumnDetail);
  rerender(list);
  expect(result.current).toBe(false);
});

it('keeps the slide of a detail that was turned to one column', () => {
  const { result, rerender } = setup(besideList);
  rerender(oneColumnDetail);
  rerender(list);
  expect(result.current).toBe(false);
});
