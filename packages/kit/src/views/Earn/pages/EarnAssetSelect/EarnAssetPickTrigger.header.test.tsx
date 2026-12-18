/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnAssetPickTrigger } from './EarnAssetPickTrigger';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    role,
    onPress,
    onKeyDown,
    tabIndex,
    ...props
  }: {
    children?: ReactNode;
    role?: string;
    onPress?: () => void;
    onKeyDown?: React.KeyboardEventHandler;
    tabIndex?: number;
    w?: string;
    'aria-label'?: string;
    'aria-pressed'?: boolean;
    'aria-disabled'?: boolean;
    testID?: string;
  }) =>
    onPress ? (
      <button
        type="button"
        role={role}
        aria-label={props['aria-label']}
        aria-pressed={props['aria-pressed']}
        data-testid={props.testID}
        onClick={onPress}
        onKeyDown={onKeyDown}
        tabIndex={tabIndex}
      >
        {children}
      </button>
    ) : (
      <div
        data-testid={props.testID}
        data-width={props.w}
        aria-disabled={props['aria-disabled']}
      >
        {children}
      </div>
    );
  return {
    Icon: ({ testID, size }: { testID?: string; size?: string }) => (
      <span data-testid={testID} data-size={size} />
    ),
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Popover: ({
      renderTrigger,
      renderContent,
      open,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
      open: boolean;
    }) => (
      <>
        {renderTrigger}
        {open ? renderContent : null}
      </>
    ),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {
    earn_title: 'Earn',
    global_network: 'Network',
    global_all_networks: 'All networks',
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatarBase: () => null,
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    onNetwork: (network: string) => `on ${network}`,
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: (onPress?: () => void) =>
    onPress
      ? {
          tabIndex: 0,
          onKeyDown: (event: React.KeyboardEvent) => {
            if (
              event.target === event.currentTarget &&
              (event.key === 'Enter' || event.key === ' ')
            ) {
              event.preventDefault();
              onPress();
            }
          },
        }
      : undefined,
}));
jest.mock('../../components/desktopHome/EarnHeaderPick', () => ({
  ...jest.requireActual<
    typeof import('../../components/desktopHome/EarnHeaderPick')
  >('../../components/desktopHome/EarnHeaderPick'),
  EarnHeaderPickRow: ({ children }: { children?: ReactNode }) => (
    <div data-testid="earn-header-pick-row">{children}</div>
  ),
}));
jest.mock('./EarnAssetLogos', () => ({ EarnAssetLogos: () => null }));
jest.mock('./earnAssetSelectNetworkParents', () => ({
  warmSwapNetworkParents: () => undefined,
}));
jest.mock('./earnAssetSelect.utils', () => ({
  listAssetPickNetworks: () => ({
    all: {},
    networks: [{ id: 'base', name: 'Base', logoURI: '' }],
  }),
  scopeAssetSelectTokens: () => [],
  sortAssetSelectTokens: () => [],
}));

const pick = { kind: 'token' as const, symbol: 'USDC' };

beforeEach(() => {
  platformEnv.isNative = false;
});

it('hides desktop-design Earn captions while retaining accessible names and interactions', () => {
  const onPress = jest.fn();
  const onPickNetwork = jest.fn();
  render(
    <>
      <EarnAssetPickTrigger
        variant="header"
        pick={pick}
        tokens={[]}
        purpose="earn"
        onPress={onPress}
      />
      <EarnAssetPickTrigger
        variant="headerNetwork"
        pick={pick}
        tokens={[]}
        purpose="earn"
        onPress={onPress}
        onPickNetwork={onPickNetwork}
      />
    </>,
  );
  expect(screen.queryByText('Earn')).toBeNull();
  expect(screen.queryByText('Network')).toBeNull();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Earn, USDC' }), {
    key: 'Enter',
  });
  expect(onPress).toHaveBeenCalledTimes(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Network, All networks' }),
  );
  expect(
    screen
      .getByTestId('earn-asset-pick-trigger-network-menu-all-check')
      .getAttribute('data-size'),
  ).toBe('$5');
  expect(
    screen
      .getByTestId(
        'earn-asset-pick-trigger-network-menu-base-check-placeholder',
      )
      .getAttribute('data-width'),
  ).toBe('$5');
  fireEvent.click(screen.getByRole('button', { name: 'Base' }));
  expect(onPickNetwork).toHaveBeenCalledWith('base');
});

it.each([
  { native: true, purpose: 'earn' as const },
  { native: false, purpose: 'loanSupply' as const },
])(
  'keeps the original check size outside desktop-design Earn: %j',
  ({ native, purpose }) => {
    platformEnv.isNative = native;
    render(
      <EarnAssetPickTrigger
        variant="headerNetwork"
        pick={pick}
        tokens={[]}
        purpose={purpose}
        onPress={jest.fn()}
        onPickNetwork={jest.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Network All networks' }),
    );
    expect(
      screen
        .getByTestId('earn-asset-pick-trigger-network-menu-all-check')
        .getAttribute('data-size'),
    ).toBe('$4');
  },
);

it('keeps captions on native Earn and on desktop-design Loans', () => {
  platformEnv.isNative = true;
  const props = {
    variant: 'header' as const,
    pick,
    tokens: [],
    onPress: jest.fn(),
    lead: 'Supply',
  };
  const view = render(<EarnAssetPickTrigger {...props} purpose="earn" />);
  expect(screen.getByText('Supply')).toBeTruthy();
  platformEnv.isNative = false;
  view.rerender(<EarnAssetPickTrigger {...props} purpose="loanSupply" />);
  expect(screen.getByText('Supply')).toBeTruthy();
});

it('holds the pick still while the window runs a deposit (EARN-09)', () => {
  const onPress = jest.fn();
  const props = { pick, tokens: [], purpose: 'earn' as const, onPress };
  const view = render(
    <>
      <EarnAssetPickTrigger {...props} variant="pill" testID="pill" disabled />
      <EarnAssetPickTrigger
        {...props}
        variant="title"
        testID="title"
        disabled
      />
    </>,
  );
  // Drawn as held, with neither a press nor a key wired to it
  ['pill', 'title'].forEach((id) => {
    const trigger = screen.getByTestId(id);
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Enter' });
  });
  expect(screen.queryByRole('button')).toBeNull();
  expect(onPress).not.toHaveBeenCalled();
  view.rerender(<EarnAssetPickTrigger {...props} variant="pill" />);
  fireEvent.click(screen.getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it("stands in the network's row over the offers, without a row of its own (12-10)", () => {
  const onPress = jest.fn();
  const props = {
    variant: 'header' as const,
    pick,
    tokens: [],
    purpose: 'earn' as const,
    onPress,
  };
  const view = render(<EarnAssetPickTrigger {...props} />);
  // First in the title, its row sets it against the window's edge
  const name = { name: 'Earn, USDC' };
  expect(
    screen
      .getByTestId('earn-header-pick-row')
      .contains(screen.getByRole('button', name)),
  ).toBe(true);
  view.rerender(<EarnAssetPickTrigger {...props} isLeading={false} />);
  expect(screen.queryByTestId('earn-header-pick-row')).toBeNull();
  fireEvent.click(screen.getByRole('button', name));
  expect(onPress).toHaveBeenCalledTimes(1);
});
