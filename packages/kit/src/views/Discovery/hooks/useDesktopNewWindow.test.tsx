/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { EDesktopIpcChannel } from '@onekeyhq/shared/src/consts/desktopIpcChannels';
import { EValidateUrlEnum } from '@onekeyhq/shared/types/dappConnection';

import { useDesktopNewWindow } from './useDesktopNewWindow';

/*
yarn jest packages/kit/src/views/Discovery/hooks/useDesktopNewWindow.test.tsx
*/

// The public test vector of private key 1, here in the shape of a
// transaction hash.
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

const mockHandleOpenWebSite = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  useMedia: () => ({ gtMd: true }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({
    current: {
      handleOpenWebSite: (params: unknown) => {
        mockHandleOpenWebSite(params);
      },
      validateWebviewSrc: () => EValidateUrlEnum.Valid,
    },
  }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  handleOneKeyStoreLink: jest.fn(),
}));
jest.mock('../../../hooks/useAppNavigation', () => () => ({}));
jest.mock('../../../routes/config/deeplink', () => ({
  handleDeepLinkUrl: jest.fn(),
}));
jest.mock('../../WebView/utils/overlayContentsRegistry', () => ({
  isOverlayWebContentsId: () => false,
}));

describe('useDesktopNewWindow', () => {
  let onNewWindow: ((data: { url: string }) => void) | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    onNewWindow = undefined;
    Object.defineProperty(globalThis, 'desktopApi', {
      configurable: true,
      value: {
        addIpcEventListener: (
          channel: string,
          listener: (data: { url: string }) => void,
        ) => {
          if (channel === EDesktopIpcChannel.WEBVIEW_NEW_WINDOW) {
            onNewWindow = listener;
          }
          return () => {};
        },
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'desktopApi');
  });

  it('opens a new window a page asks for as a link, not as typed text', () => {
    renderHook(() => useDesktopNewWindow());
    const url = `http://localhost:3000/tx/${TEST_HEX_KEY}`;

    onNewWindow?.({ url });

    expect(mockHandleOpenWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        useCurrentWindow: false,
        webSite: expect.objectContaining({ url }),
        isLinkOpen: true,
      }),
    );
  });
});
