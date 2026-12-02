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
      <div data-testid={props.testID} data-width={props.w}>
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
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatarBase: () => null,
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({}),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: (onPress: () => void) => ({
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
  }),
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
  platformEnv.isDesktop = true;
});

it('hides desktop Earn captions while retaining accessible names and interactions', () => {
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
  { desktop: false, purpose: 'earn' as const },
  { desktop: true, purpose: 'loanSupply' as const },
])(
  'keeps the original check size outside desktop Earn: %j',
  ({ desktop, purpose }) => {
    platformEnv.isDesktop = desktop;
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

it('keeps captions on non-desktop Earn and desktop Loans', () => {
  platformEnv.isDesktop = false;
  const props = {
    variant: 'header' as const,
    pick,
    tokens: [],
    onPress: jest.fn(),
    lead: 'Supply',
  };
  const view = render(<EarnAssetPickTrigger {...props} purpose="earn" />);
  expect(screen.getByText('Supply')).toBeTruthy();
  platformEnv.isDesktop = true;
  view.rerender(<EarnAssetPickTrigger {...props} purpose="loanSupply" />);
  expect(screen.getByText('Supply')).toBeTruthy();
});
