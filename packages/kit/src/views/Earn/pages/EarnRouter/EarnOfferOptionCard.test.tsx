/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EarnOfferOptionCard } from './EarnOfferOptionCard';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  const Pressable = ({
    children,
    testID,
    role,
    bg,
    onPress,
    'aria-label': label,
    'aria-disabled': ariaDisabled,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    bg?: string;
    onPress?: () => void;
    'aria-label'?: string;
    'aria-disabled'?: boolean;
  }) =>
    onPress ? (
      <button
        type="button"
        data-testid={testID}
        data-role={role}
        data-bg={bg}
        aria-label={label}
        aria-disabled={ariaDisabled}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div
        data-testid={testID}
        data-role={role}
        data-bg={bg}
        aria-label={label}
        aria-disabled={ariaDisabled}
      >
        {children}
      </div>
    );
  const Badge = Object.assign(Box, { Text: Box });
  return {
    Badge,
    HeightTransition: Box,
    Icon: ({ name }: { name: string }) => <i data-icon={name} />,
    Image: () => null,
    Popover: ({
      title,
      renderTrigger,
      renderContent,
    }: {
      title: string;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <div data-testid="marks-popover" data-title={title}>
        {renderTrigger}
        {renderContent}
      </div>
    ),
    SizableText: Box,
    Stack: Box,
    XStack: Pressable,
    YStack: Pressable,
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
let mockThemeVariant: 'light' | 'dark' = 'light';
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => mockThemeVariant,
}));
jest.mock('../../../Staking/components/ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('./EarnRouterOffer', () => ({
  buildOfferRowProps: () => ({ name: 'Alpha', subtitle: 'Morpho' }),
  getOfferTarget: () => 'Morpho Alpha',
  hasOfferMarks: () => true,
  getOfferMarkItems: (_offer: unknown, _intl: unknown, withWait?: boolean) => [
    { key: 'bonus', label: 'Bonus', icon: 'StarSolid', tone: 'success' },
    ...(withWait
      ? [
          {
            key: 'wait',
            label: 'Up to 7 days',
            icon: 'HourglassOutline',
            tone: 'default',
          },
        ]
      : []),
  ],
  OfferMarks: ({ withWait }: { withWait?: boolean }) => (
    <i data-testid="offer-marks" data-wait={withWait ? 'true' : undefined} />
  ),
  OfferMark: ({ label, testID }: { label: string; testID?: string }) => (
    <i data-testid={testID} aria-label={label} />
  ),
}));

const offer = {
  kind: 'protocol',
  key: 'alpha',
  apr: 4,
  isFixedRate: false,
} as IEarnDesktopHoldOffer;

describe("the phone form's offer card (P410, P412)", () => {
  it('opens the Offers page instead of being a choice', () => {
    const onOpen = jest.fn();
    render(<EarnOfferOptionCard testID="card" offer={offer} onOpen={onOpen} />);
    const card = screen.getByTestId('card');
    expect(card.getAttribute('data-role')).toBe('button');
    expect(
      card.querySelector('[data-icon="ChevronGrabberVerOutline"]'),
    ).toBeTruthy();
    expect(card.querySelector('[data-icon="CheckRadioSolid"]')).toBeNull();
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith(offer);
  });

  it('holds still while the form runs', () => {
    const onOpen = jest.fn();
    render(
      <EarnOfferOptionCard
        testID="card"
        offer={offer}
        onOpen={onOpen}
        disabled
      />,
    );
    const card = screen.getByTestId('card');
    expect(card.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(card);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('stays a choice where it is one', () => {
    const onOpen = jest.fn();
    const onSelect = jest.fn();
    render(
      <EarnOfferOptionCard
        testID="card"
        offer={offer}
        onSelect={onSelect}
        onOpen={onOpen}
      />,
    );
    const card = screen.getByTestId('card');
    expect(card.getAttribute('data-role')).toBe('radio');
    fireEvent.click(card);
    expect(onSelect).toHaveBeenCalledWith(offer);
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("an Offers page card's marks (P417, P494)", () => {
  it('lists what each mark stands for behind one tap target, the wait among them', () => {
    render(
      <EarnOfferOptionCard
        testID="card"
        offer={offer}
        networkName="Base"
        networkLogoURI="base.png"
        payRoute="bridge"
        marksTapTarget
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByTestId('marks-popover').getAttribute('data-title')).toBe(
      'Alpha',
    );
    expect(screen.getByTestId('card-marks').getAttribute('aria-label')).toBe(
      // A bridge runs first, from the ways row (two steps, #312): the mark
      // says Bridge, no longer that it can't
      'Base, Bonus, Up to 7 days, swap_page.bridge',
    );
    expect(screen.getByTestId('card-marks-list').textContent).toBe(
      'BaseBonusUp to 7 daysswap_page.bridge',
    );
    expect(screen.getByTestId('offer-marks').getAttribute('data-wait')).toBe(
      'true',
    );
  });

  it('keeps the marks plain on the form', () => {
    render(
      <EarnOfferOptionCard testID="card" offer={offer} onOpen={jest.fn()} />,
    );
    expect(screen.queryByTestId('marks-popover')).toBeNull();
    expect(
      screen.getByTestId('offer-marks').getAttribute('data-wait'),
    ).toBeNull();
  });
});

describe("the picked card's layer (QA 12-10)", () => {
  afterEach(() => {
    mockThemeVariant = 'light';
  });

  it('keeps an unavailable offer visibly selected on the active surface', () => {
    render(
      <EarnOfferOptionCard
        testID="card"
        offer={offer}
        isSelected
        accountWarning="No account on Solana"
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByTestId('card').getAttribute('data-bg')).toBe(
      '$bgActive',
    );
    expect(screen.getByText('No account on Solana')).toBeTruthy();
  });

  it('is white inside its line in the light theme, a step up in the dark', () => {
    const view = render(
      <EarnOfferOptionCard
        testID="card"
        offer={offer}
        isSelected
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByTestId('card').getAttribute('data-bg')).toBe('$bg');
    mockThemeVariant = 'dark';
    view.rerender(
      <EarnOfferOptionCard
        testID="card"
        offer={offer}
        isSelected
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByTestId('card').getAttribute('data-bg')).toBe(
      '$bgActive',
    );
  });

  it('leaves the cards not picked on the subdued layer in either theme', () => {
    const view = render(
      <EarnOfferOptionCard testID="card" offer={offer} onSelect={jest.fn()} />,
    );
    expect(screen.getByTestId('card').getAttribute('data-bg')).toBe(
      '$bgSubdued',
    );
    mockThemeVariant = 'dark';
    view.rerender(
      <EarnOfferOptionCard testID="card" offer={offer} onSelect={jest.fn()} />,
    );
    expect(screen.getByTestId('card').getAttribute('data-bg')).toBe(
      '$bgSubdued',
    );
  });

  it('renders top-left USDai Strategy corner badge only on usdai-usdc strategy cards (OK-70862)', () => {
    const view = render(
      <EarnOfferOptionCard testID="card" offer={offer} onSelect={jest.fn()} />,
    );
    expect(screen.queryByTestId('card-strategy-badge')).toBeNull();

    view.rerender(
      <EarnOfferOptionCard
        testID="card"
        offer={{ ...offer, strategyKind: 'usdai-usdc' }}
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByTestId('card-strategy-badge').textContent).toBe(
      'USDai Strategy',
    );
  });
});
