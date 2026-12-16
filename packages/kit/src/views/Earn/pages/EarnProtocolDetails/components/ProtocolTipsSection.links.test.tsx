/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enUS from '@onekeyhq/shared/src/locale/json/en_US.json';

import { ProtocolTipsSection } from './ProtocolTipsSection';

const mockParse = jest.fn().mockResolvedValue(undefined);
const messages: Record<string, string> = enUS;

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
    testID,
  }: {
    children?: React.ReactNode;
    onPress?: () => void;
    testID?: string;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  const Text = ({
    children,
    onPress,
    onKeyDown,
    role,
    tabIndex,
  }: {
    children?: React.ReactNode;
    onPress?: () => void;
    onKeyDown?: React.KeyboardEventHandler<HTMLButtonElement>;
    role?: string;
    tabIndex?: number;
  }) =>
    onPress ? (
      <button
        type="button"
        role={role}
        tabIndex={tabIndex}
        onClick={onPress}
        onKeyDown={onKeyDown}
      >
        {children}
      </button>
    ) : (
      <span>{children}</span>
    );
  return {
    Dialog: { show: jest.fn() },
    Divider: () => null,
    HeightTransition: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
    Icon: () => null,
    SizableText: Text,
    XStack: Box,
    YStack: Box,
    getFontSize: () => 14,
    useMedia: () => ({ md: false }),
    useDialogInstance: () => ({ close: jest.fn() }),
  };
});
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock('../../../components/desktopHome/useEarnDesktopSurfaces', () => ({}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isRuntimeBrowser: true },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
  openUrlInApp: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/ScanQrCode/hooks/useParseQRCodeLazy',
  () => ({
    __esModule: true,
    default: () => ({ parse: mockParse }),
  }),
);

it('opens a real EarnText URL through the existing parser when activated by keyboard', async () => {
  render(
    <IntlProvider locale="en" messages={messages}>
      <ProtocolTipsSection
        protocolTips={{
          tips: [
            {
              title: { text: 'Details' },
              description: {
                text: '<url>https://example.com<text>Read more</text></url>',
              },
            },
          ],
        }}
      />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('earn-protocol-tips-expand'));
  const link = screen.getByRole('link', { name: /Read more/ });
  expect(link.tabIndex).toBe(0);
  fireEvent.keyDown(link, { key: 'Enter' });
  await waitFor(() => expect(mockParse).toHaveBeenCalledTimes(1));
  expect(mockParse).toHaveBeenCalledWith(
    'https://example.com',
    expect.objectContaining({ autoExecuteParsedAction: true }),
  );
});
