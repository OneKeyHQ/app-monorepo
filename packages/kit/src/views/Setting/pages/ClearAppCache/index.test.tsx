/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import ClearAppCache from '.';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { Dialog, Image, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isWeb: true,
  isNative: false,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSetting: { clearCacheOnApp: jest.fn() },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/borrowImagePrewarm',
  () => ({
    invalidateBorrowImagePrewarmCache: jest.fn(),
    waitForBorrowImagePrewarmIdle: jest.fn(),
  }),
);
jest.mock('@onekeyhq/components', () => ({
  useForm: ({ defaultValues }: { defaultValues: object }) => ({
    watch: () => defaultValues,
  }),
  Page: Object.assign(({ children }: { children: ReactNode }) => children, {
    Header: () => null,
    Body: () => null,
    Footer: ({
      onConfirm,
    }: {
      onConfirm: (close: () => void) => Promise<void>;
    }) => (
      <button type="button" onClick={() => void onConfirm(jest.fn())}>
        Confirm
      </button>
    ),
  }),
  Form: Object.assign(() => null, { Field: () => null }),
  Checkbox: () => null,
  Stack: () => null,
  YStack: () => null,
  Dialog: { show: jest.fn() },
  Image: { clearMemoryCache: jest.fn(), clearDiskCache: jest.fn() },
  Toast: { error: jest.fn(), message: jest.fn(), success: jest.fn() },
  useClipboard: () => ({ copyText: jest.fn() }),
}));

describe('ClearAppCache feedback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(platformEnv, { isNative: false, isWeb: true });
  });

  it.each([true, false])(
    'preserves installer skip and success feedback (skipped=%s)',
    async (skipped) => {
      jest
        .mocked(backgroundApiProxy.serviceSetting, { shallow: true })
        .clearCacheOnApp.mockResolvedValueOnce({
          appUpdateCacheFailed: false,
          appUpdateCacheSkipped: skipped,
        });
      render(<ClearAppCache />);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      await waitFor(() => expect(Dialog.show).toHaveBeenCalledTimes(1));
      expect(Toast.error).not.toHaveBeenCalled();
      if (skipped) {
        expect(Toast.message).toHaveBeenCalledWith({
          title: ETranslations.app_update_finish_first__msg,
        });
        expect(Toast.success).not.toHaveBeenCalled();
      } else {
        expect(Toast.success).toHaveBeenCalledWith({
          title: ETranslations.global_success,
        });
        expect(Toast.message).not.toHaveBeenCalled();
      }
    },
  );

  it.each([true, false])(
    'keeps independent cleanup after an update failure (native=%s)',
    async (isNative) => {
      Object.assign(platformEnv, { isNative, isWeb: !isNative });
      jest
        .mocked(backgroundApiProxy.serviceSetting, { shallow: true })
        .clearCacheOnApp.mockResolvedValueOnce({
          appUpdateCacheFailed: true,
          appUpdateCacheSkipped: false,
        });
      render(<ClearAppCache />);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      await waitFor(() =>
        expect(Toast.error).toHaveBeenCalledWith({
          title: ETranslations.settings_app_update_cache,
          message: ETranslations.global_failed,
        }),
      );
      expect(Toast.success).not.toHaveBeenCalled();
      expect(Toast.message).not.toHaveBeenCalled();
      if (isNative) {
        expect(Image.clearDiskCache).toHaveBeenCalledTimes(1);
        expect(Image.clearMemoryCache).toHaveBeenCalledTimes(1);
      } else {
        expect(Dialog.show).toHaveBeenCalledWith(
          expect.objectContaining({
            title: ETranslations.settings_clear_browser_cache,
          }),
        );
      }
    },
  );
});
