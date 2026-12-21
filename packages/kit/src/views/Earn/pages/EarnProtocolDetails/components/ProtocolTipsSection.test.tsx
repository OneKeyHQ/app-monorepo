/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { ProtocolTipsSection } from './ProtocolTipsSection';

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
    HeightTransition: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
    Icon: () => null,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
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
  default: { isNative: false, isRuntimeBrowser: true },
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
  platformEnv.isNative = false;
  platformEnv.isRuntimeBrowser = true;
});

it('expands and collapses the full tips in place with a keyboard on web', () => {
  render(<ProtocolTipsSection protocolTips={tips} />);
  expect(screen.queryByTestId('earn-protocol-tips-view-all')).toBeNull();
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
});

it('allows a single truncated tip to be expanded', () => {
  render(<ProtocolTipsSection protocolTips={{ tips: [tips.tips[0]] }} />);
  expect(screen.getByText('First detail').getAttribute('data-lines')).toBe('2');
  fireEvent.click(screen.getByTestId('earn-protocol-tips-expand'));
  expect(
    screen.getByText('First detail').getAttribute('data-lines'),
  ).toBeNull();
});

it('uses a separate content target for each tips section', () => {
  render(
    <>
      <ProtocolTipsSection protocolTips={tips} />
      <ProtocolTipsSection protocolTips={tips} />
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
  const { rerender } = render(<ProtocolTipsSection protocolTips={tips} />);
  fireEvent.click(screen.getByTestId('earn-protocol-tips-expand'));
  expect(
    screen
      .getByTestId('earn-protocol-tips-expand')
      .getAttribute('aria-expanded'),
  ).toBe('true');
  rerender(<ProtocolTipsSection protocolTips={{ tips: [tips.tips[0]] }} />);
  expect(
    screen
      .getByTestId('earn-protocol-tips-expand')
      .getAttribute('aria-expanded'),
  ).toBe('false');
  rerender(<ProtocolTipsSection protocolTips={tips} />);
  expect(
    screen
      .getByTestId('earn-protocol-tips-expand')
      .getAttribute('aria-expanded'),
  ).toBe('false');
});

// VAULT-02 / GLOBAL-11: the phone (P201) folds and unfolds in place too; the
// View all dialog is gone
it('expands and collapses in place on native, with no View all', () => {
  platformEnv.isNative = true;
  platformEnv.isRuntimeBrowser = false;
  render(<ProtocolTipsSection protocolTips={tips} />);
  expect(screen.queryByTestId('earn-protocol-tips-view-all')).toBeNull();
  expect(screen.queryByText('tray_view_all')).toBeNull();
  const toggle = screen.getByTestId('earn-protocol-tips-expand');
  expect(screen.getByText('global.expand')).toBeTruthy();
  expect(screen.queryByText('First')).toBeNull();
  // The web-only parts stay off native
  expect(toggle.getAttribute('aria-expanded')).toBeNull();
  expect(toggle.getAttribute('aria-controls')).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByText('First detail')).toBeTruthy();
  expect(screen.getByText('global.collapse')).toBeTruthy();
  expect(
    screen.getByText('First detail').getAttribute('data-lines'),
  ).toBeNull();
  fireEvent.click(toggle);
  expect(screen.queryByText('First')).toBeNull();
  expect(screen.getByText('global.expand')).toBeTruthy();
});
