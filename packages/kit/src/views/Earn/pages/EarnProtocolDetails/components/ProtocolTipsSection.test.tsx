/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { ProtocolTipsSection } from './ProtocolTipsSection';

const mockDialogShow = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
    onKeyDown,
    role,
    tabIndex,
    testID,
    id,
    'aria-expanded': expanded,
    'aria-controls': controls,
  }: {
    children?: React.ReactNode;
    onPress?: () => void;
    onKeyDown?: React.KeyboardEventHandler;
    role?: string;
    tabIndex?: number;
    testID?: string;
    id?: string;
    'aria-expanded'?: boolean;
    'aria-controls'?: string;
  }) =>
    onPress || onKeyDown ? (
      <button
        type="button"
        data-testid={testID}
        id={id}
        role={role}
        tabIndex={tabIndex}
        aria-expanded={expanded}
        aria-controls={controls}
        onClick={onPress}
        onKeyDown={onKeyDown}
      >
        {children}
      </button>
    ) : (
      <div data-testid={testID} id={id} role={role}>
        {children}
      </div>
    );
  return {
    Dialog: {
      show: (...args: unknown[]) => {
        mockDialogShow(...args);
      },
    },
    Divider: () => null,
    Icon: () => null,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ md: false }),
    useDialogInstance: () => ({ close: jest.fn() }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock('../../../components/desktopHome/useEarnDesktopSurfaces', () => ({}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isRuntimeBrowser: true },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({
      text,
      numberOfLines,
    }: {
      text: { text: string };
      numberOfLines?: number;
    }) => (
      <div data-lines={numberOfLines}>
        {text.text === 'link text' ? (
          <a href="https://example.com">link text</a>
        ) : (
          text.text
        )}
      </div>
    ),
  }),
);

const tips: IStakeEarnDetail['protocolTips'] = {
  tips: [
    { title: { text: 'First' }, description: { text: 'First detail' } },
    {
      title: { text: 'Selected' },
      description: { text: 'link text' },
      showDefault: true,
    },
  ],
};

beforeEach(() => {
  platformEnv.isDesktop = true;
  mockDialogShow.mockClear();
});

it('expands and collapses the full desktop tips in place with a keyboard', () => {
  render(<ProtocolTipsSection filled protocolTips={tips} />);
  const toggle = screen.getByTestId('earn-protocol-tips-expand');
  const contentId = toggle.getAttribute('aria-controls');
  expect(contentId).toBeTruthy();
  const content = document.getElementById(contentId ?? '');
  expect(content?.textContent).toContain('Selected');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText('Selected')).toBeTruthy();
  expect(screen.queryByText('First')).toBeNull();
  expect(
    screen.getByText('link text').parentElement?.getAttribute('data-lines'),
  ).toBe('2');
  fireEvent.keyDown(toggle, { key: 'Enter' });
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(document.getElementById(contentId ?? '')).toBe(content);
  expect(screen.getByText('First detail')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'link text' })).toBeTruthy();
  expect(
    screen.getByText('link text').parentElement?.getAttribute('data-lines'),
  ).toBeNull();
  fireEvent.keyDown(toggle, { key: ' ' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById(contentId ?? '')).toBe(content);
  expect(screen.queryByText('First')).toBeNull();
  expect(mockDialogShow).not.toHaveBeenCalled();
});

it('allows a single truncated tip to be expanded', () => {
  render(
    <ProtocolTipsSection filled protocolTips={{ tips: [tips.tips[0]] }} />,
  );
  expect(screen.getByText('First detail').getAttribute('data-lines')).toBe('2');
  fireEvent.click(screen.getByTestId('earn-protocol-tips-expand'));
  expect(
    screen.getByText('First detail').getAttribute('data-lines'),
  ).toBeNull();
});

it('uses a separate content target for each desktop tips section', () => {
  render(
    <>
      <ProtocolTipsSection filled protocolTips={tips} />
      <ProtocolTipsSection filled protocolTips={tips} />
    </>,
  );
  const controls = screen
    .getAllByTestId('earn-protocol-tips-expand')
    .map((toggle) => toggle.getAttribute('aria-controls'));
  expect(controls[0]).toBeTruthy();
  expect(controls[1]).toBeTruthy();
  expect(controls[0]).not.toBe(controls[1]);
  controls.forEach((id) =>
    expect(document.getElementById(id ?? '')).toBeTruthy(),
  );
});

it('starts collapsed when the content changes and does not revive an old expansion', () => {
  const { rerender } = render(
    <ProtocolTipsSection filled protocolTips={tips} />,
  );
  fireEvent.click(screen.getByTestId('earn-protocol-tips-expand'));
  expect(
    screen
      .getByTestId('earn-protocol-tips-expand')
      .getAttribute('aria-expanded'),
  ).toBe('true');
  rerender(
    <ProtocolTipsSection filled protocolTips={{ tips: [tips.tips[0]] }} />,
  );
  expect(
    screen
      .getByTestId('earn-protocol-tips-expand')
      .getAttribute('aria-expanded'),
  ).toBe('false');
  rerender(<ProtocolTipsSection filled protocolTips={tips} />);
  expect(
    screen
      .getByTestId('earn-protocol-tips-expand')
      .getAttribute('aria-expanded'),
  ).toBe('false');
});

it('keeps the existing non-desktop dialog behavior', () => {
  platformEnv.isDesktop = false;
  render(<ProtocolTipsSection filled protocolTips={tips} />);
  expect(screen.queryByTestId('earn-protocol-tips-expand')).toBeNull();
  fireEvent.click(screen.getByTestId('earn-protocol-tips-view-all'));
  expect(mockDialogShow).toHaveBeenCalledTimes(1);
});
