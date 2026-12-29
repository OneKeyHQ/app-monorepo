/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

// jest.mock calls below are hoisted above this import by babel-jest.
import InpageProviderWebView from './InpageProviderWebView.desktop';

let mockFrameProps: Record<string, unknown> | undefined;

jest.mock('@onekeyfe/onekey-cross-webview', () => ({
  useWebViewBridge: () => ({
    webviewRef: { current: null },
    setWebViewRef: () => undefined,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Progress: () => null,
  Spinner: () => null,
}));
jest.mock('./DesktopWebView', () => ({
  DesktopWebView: ({ src }: { src: string }) => (
    <div data-testid="electron-webview">{src}</div>
  ),
}));
jest.mock('./InpageProviderIframe', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    mockFrameProps = props;
    return <div data-testid="web-frame">{String(props.src)}</div>;
  },
}));

describe('a page in the desktop app', () => {
  beforeEach(() => {
    mockFrameProps = undefined;
  });

  it('shows in a <webview>', () => {
    const { getByTestId, queryByTestId } = render(
      <InpageProviderWebView src="https://example.com/" allowpopups={false} />,
    );
    expect(getByTestId('electron-webview').textContent).toBe(
      'https://example.com/',
    );
    expect(queryByTestId('web-frame')).toBeNull();
  });

  it('shows in a plain frame in a window that takes no <webview>', () => {
    const receiveHandler = jest.fn();
    const { getByTestId, queryByTestId } = render(
      <InpageProviderWebView
        src="https://example.com/"
        receiveHandler={receiveHandler}
        webFrame
      />,
    );
    expect(getByTestId('web-frame').textContent).toBe('https://example.com/');
    expect(mockFrameProps).toMatchObject({ receiveHandler });
    expect(mockFrameProps).not.toHaveProperty('webFrame');
    expect(queryByTestId('electron-webview')).toBeNull();
  });
});
