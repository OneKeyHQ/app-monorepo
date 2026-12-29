/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { useNotificationDappNavigation } from './NotificationDappNavigation.web-only';

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

it('only acknowledges a web DApp notification after an allowed open', () => {
  const navigation = {} as Parameters<typeof useNotificationDappNavigation>[0];
  const { result } = renderHook(() =>
    useNotificationDappNavigation(navigation),
  );
  const url = 'https://onekey.so';
  const presentation = {
    canPresent: jest.fn(() => false),
    onPresented: jest.fn(),
  };

  expect(result.current(url, false, presentation)).toBe(false);
  expect(openUrlExternal).not.toHaveBeenCalled();
  expect(presentation.onPresented).not.toHaveBeenCalled();

  presentation.canPresent.mockReturnValue(true);
  result.current(url, false, presentation);
  expect(openUrlExternal).toHaveBeenCalledWith(url);
  expect(presentation.onPresented).toHaveBeenCalledTimes(1);
  expect(jest.mocked(openUrlExternal).mock.invocationCallOrder[0]).toBeLessThan(
    presentation.onPresented.mock.invocationCallOrder[0],
  );
});
