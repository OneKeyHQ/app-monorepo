import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';

import { showEarnErrorToast } from './earnErrorToast';

const mockToastError = jest.fn<void, [{ title: string }]>();

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: (params: { title: string }) => mockToastError(params) },
}));

let showToastOfError: jest.SpyInstance;

beforeEach(() => {
  mockToastError.mockReset();
  showToastOfError = jest
    .spyOn(errorToastUtils, 'showToastOfError')
    .mockImplementation(() => undefined);
});

afterEach(() => {
  showToastOfError.mockRestore();
});

it('forces the global toast on for a server error the request layer kept quiet', () => {
  const error: IOneKeyError = Object.assign(new Error('Service unavailable'), {
    className: EOneKeyErrorClassNames.OneKeyServerApiError,
    autoToast: false,
    requestId: 'req-1',
  });
  showEarnErrorToast(error, 'Failed');
  expect(showToastOfError).toHaveBeenCalledWith(error);
  expect(error.autoToast).toBe(true);
  expect(mockToastError).not.toHaveBeenCalled();
});

it('shows a request error that crossed from the background with its message', () => {
  // The background bridge keeps the fields, not the class
  const error: IOneKeyError = Object.assign(new Error('Bad gateway'), {
    requestId: 'req-2',
  });
  showEarnErrorToast(error, 'Failed');
  expect(showToastOfError).toHaveBeenCalledWith(error);
  expect(error.autoToast).toBe(true);
});

it.each([
  ['a string', 'boom'],
  ['nothing', undefined],
  [
    'a server error without a message',
    Object.assign(new Error(''), {
      className: EOneKeyErrorClassNames.OneKeyServerApiError,
    }),
  ],
  ['a plain error', new Error('boom')],
  ['a bug', new TypeError("Cannot read properties of undefined (reading 'x')")],
])('falls back to a plain toast for %s', (_, error) => {
  showEarnErrorToast(error, 'Failed');
  expect(mockToastError).toHaveBeenCalledWith({ title: 'Failed' });
  expect(showToastOfError).not.toHaveBeenCalled();
});

it('stays silent for a cancellation and for an error already shown', () => {
  showEarnErrorToast(
    Object.assign(new Error('Cancelled'), {
      className: EOneKeyErrorClassNames.PasswordPromptDialogCancel,
    }),
    'Failed',
  );
  showEarnErrorToast(
    Object.assign(new Error('Shown'), { $$autoToastErrorTriggered: true }),
    'Failed',
  );
  expect(showToastOfError).not.toHaveBeenCalled();
  expect(mockToastError).not.toHaveBeenCalled();
});
