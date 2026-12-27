/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EarnOfferPickRow } from './EarnOfferPickRow';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    bg,
    hoverStyle,
    onPress,
    onHoverIn,
    onHoverOut,
    role,
    'aria-checked': checked,
    'aria-disabled': disabled,
  }: {
    children?: ReactNode;
    testID?: string;
    bg?: string;
    hoverStyle?: { bg?: string };
    onPress?: () => void;
    onHoverIn?: () => void;
    onHoverOut?: () => void;
    role?: string;
    'aria-checked'?: boolean;
    'aria-disabled'?: boolean;
  }) =>
    role === 'radio' ? (
      <button
        type="button"
        role={role}
        data-testid={testID}
        data-bg={bg}
        data-hover-bg={hoverStyle?.bg}
        aria-checked={Boolean(checked)}
        aria-disabled={disabled}
        onClick={onPress}
        onMouseEnter={onHoverIn}
        onMouseLeave={onHoverOut}
      >
        {children}
      </button>
    ) : (
      <div data-testid={testID} data-bg={bg}>
        {children}
      </div>
    );
  return {
    Badge: Object.assign(Box, { Text: Box }),
    HeightTransition: ({
      hide,
      children,
    }: {
      hide?: boolean;
      children?: ReactNode;
    }) => (hide ? null : children),
    Icon: ({ name }: { name: string }) => <i data-testid={`icon-${name}`} />,
    Image: () => null,
    SizableText: Box,
    Stack: Box,
    Tooltip: ({
      renderContent,
      renderTrigger,
    }: {
      renderContent: string;
      renderTrigger: ReactNode;
    }) => (
      <div data-testid="network-on-logo" data-name={renderContent}>
        {renderTrigger}
      </div>
    ),
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: jest.requireMock<{
    YStack: typeof import('@onekeyhq/components').YStack;
  }>('@onekeyhq/components').YStack,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
  NetworkAvatarBase: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: ({ cornerBadge }: { cornerBadge?: ReactNode }) => (
    <i data-testid="logo">{cornerBadge}</i>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: { md: { chainImageSize: '$4' } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('../../../Staking/components/ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
}));
jest.mock('./phone/EarnOfferMarksTarget', () => ({
  EarnOfferMarksTarget: () => null,
}));
jest.mock('./EarnRouterOffer', () => ({
  buildOfferRowProps: () => ({
    name: 'Morpho',
    subtitle: 'Hakutora USDC',
    aprElement: '4.23% APY',
    tvlText: '$9.21M',
  }),
  getOfferTarget: () => 'Morpho Hakutora USDC',
  hasOfferMarks: () => false,
  getOfferMarkItems: () => [],
  OfferMarks: () => null,
  OfferMark: ({ label }: { label: string }) => (
    <i data-testid="mark">{label}</i>
  ),
}));
jest.mock('./useEarnNetworkAssets', () => ({
  getOfferNetwork: () => ({ id: 'evm--8453', name: 'Base' }),
}));

const offer = {
  kind: 'protocol',
  key: 'hakutora',
  apr: 4.23,
  isFixedRate: false,
} as IEarnDesktopHoldOffer;
const row = () => screen.getByTestId('row');
const isChecked = () => Boolean(screen.queryByTestId('icon-CheckLargeOutline'));
// Around the network on the logo's corner
const ringColor = () =>
  (screen.getByTestId('logo').firstElementChild as HTMLElement).dataset.bg;

// The app's list row, as in the token list opened from the same window: it
// colors itself under the pointer, and one not picked never reads as switched
// off (OK-68932)
it('is a flat row, filled and checked as the pick, its rings in its color', () => {
  const view = render(<EarnOfferPickRow testID="row" offer={offer} />);
  expect(row().dataset.bg).toBeUndefined();
  expect(ringColor()).toBe('$bgApp');
  expect(isChecked()).toBe(false);
  fireEvent.mouseEnter(row());
  expect(row().dataset.bg).toBeUndefined();
  expect(row().dataset.hoverBg).toBeUndefined();
  expect(ringColor()).toBe('$gray3');
  fireEvent.mouseLeave(row());
  expect(ringColor()).toBe('$bgApp');
  view.rerender(<EarnOfferPickRow testID="row" offer={offer} isSelected />);
  expect(row().dataset.bg).toBe('$bgActive');
  // No lighter under the pointer
  expect(row().dataset.hoverBg).toBe('$bgActive');
  expect(ringColor()).toBe('$gray4');
  expect(row().getAttribute('aria-checked')).toBe('true');
  expect(isChecked()).toBe(true);
});

it('picks its offer, and warms its form as it is pointed at', () => {
  const onSelect = jest.fn();
  const onHoverIn = jest.fn();
  render(
    <EarnOfferPickRow
      testID="row"
      offer={offer}
      onSelect={onSelect}
      onHoverIn={onHoverIn}
    />,
  );
  fireEvent.mouseEnter(row());
  expect(onHoverIn).toHaveBeenCalledWith(offer);
  fireEvent.click(row());
  expect(onSelect).toHaveBeenCalledWith(offer);
});

it('holds still while the form runs', () => {
  const onSelect = jest.fn();
  render(
    <EarnOfferPickRow
      testID="row"
      offer={offer}
      onSelect={onSelect}
      disabled
    />,
  );
  fireEvent.mouseEnter(row());
  expect(ringColor()).toBe('$bgApp');
  fireEvent.click(row());
  expect(onSelect).not.toHaveBeenCalled();
  expect(row().getAttribute('aria-disabled')).toBe('true');
});

// The badge on the logo is the network, so no second mark says it; where the
// corner is the protocol's, the network stands after the token's name
it('names its network once (OK-70466)', () => {
  const view = render(
    <EarnOfferPickRow
      testID="row"
      offer={offer}
      networkName="Base"
      networkLogoURI="base.png"
    />,
  );
  expect(screen.getByTestId('network-on-logo').dataset.name).toBe('Base');
  expect(screen.queryByTestId('mark')).toBeNull();
  view.rerender(
    <EarnOfferPickRow
      testID="row"
      offer={offer}
      token={{ symbol: 'USDC', logoURI: 'usdc.png' }}
      networkName="Base"
      networkLogoURI="base.png"
    />,
  );
  expect(screen.queryByTestId('network-on-logo')).toBeNull();
  expect(screen.getByTestId('mark').textContent).toBe('Base');
  expect(row().textContent).toContain('Morpho Hakutora USDC');
});

it('says what comes before the deposit, unless the account cannot use the offer', () => {
  const view = render(
    <EarnOfferPickRow testID="row" offer={offer} payRoute="bridge" />,
  );
  expect(screen.getByTestId('mark').textContent).toBe('swap_page.bridge');
  view.rerender(
    <EarnOfferPickRow
      testID="row"
      offer={offer}
      isSelected
      payRoute="bridge"
      accountWarning="No account on Solana"
    />,
  );
  expect(screen.queryByTestId('mark')).toBeNull();
  expect(row().textContent).toContain('No account on Solana');
  expect(row().dataset.bg).toBe('$bgActive');
});

// Under the row in one column; beside the form they stand at its foot
it('unfolds what tells the offer apart while it is picked', () => {
  const facts = <i data-testid="facts" />;
  const view = render(
    <EarnOfferPickRow testID="row" offer={offer} facts={facts} />,
  );
  expect(screen.queryByTestId('facts')).toBeNull();
  view.rerender(
    <EarnOfferPickRow testID="row" offer={offer} facts={facts} isSelected />,
  );
  expect(screen.getByTestId('facts')).toBeTruthy();
});
