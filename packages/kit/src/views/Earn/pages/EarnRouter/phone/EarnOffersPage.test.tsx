/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import EarnOffersPage from './EarnOffersPage';
import {
  clearEarnOffersSheet,
  publishEarnOffersSheet,
} from './earnOffersSheetStore';

import type { IEarnOffersSheet } from './earnOffersSheetStore';
import type { IEarnDesktopHoldOffer } from '../../../components/desktopHome/earnDesktopHome.utils';

const mockPop = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    'aria-label': label,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    'aria-label'?: string;
  }) => (
    <div data-testid={testID} role={role} aria-label={label}>
      {children}
    </div>
  );
  const Page = Object.assign(
    ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    {
      Header: ({ title }: { title?: string }) => <h1>{title}</h1>,
      Body: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    },
  );
  return { Page, XStack: Box, YStack: Box };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: mockPop }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: { sheetId: 'form-1' } }),
}));
jest.mock('../EarnOfferOptionCard', () => ({
  EarnOfferOptionCard: ({
    offer,
    isSelected,
    disabled,
    marksTapTarget,
    onSelect,
  }: {
    offer: IEarnDesktopHoldOffer;
    isSelected?: boolean;
    disabled?: boolean;
    marksTapTarget?: boolean;
    onSelect: (offer: IEarnDesktopHoldOffer) => void;
  }) => (
    <button
      type="button"
      data-testid={`card-${offer.key}`}
      data-selected={isSelected ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-marks={marksTapTarget ? 'true' : undefined}
      onClick={() => onSelect(offer)}
    >
      {offer.key}
    </button>
  ),
}));
jest.mock('../useEarnNetworkAssets', () => ({
  getOfferNetwork: () => ({}),
}));
jest.mock('../EarnOffersDeposit', () => ({
  EarnClassHint: ({
    label,
    rate,
    disabled,
    onPress,
  }: {
    label: string;
    rate?: number;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button
      type="button"
      data-testid="class-hint"
      data-rate={rate}
      data-disabled={disabled ? 'true' : undefined}
      onClick={onPress}
    >
      {label}
    </button>
  ),
}));
jest.mock('../../EarnAssetSelect/earnAssetClassLabel', () => ({
  getEarnAssetClassLabel: (_intl: unknown, assetClass: string) =>
    `class-${assetClass}`,
}));
jest.mock('./EarnSheetPhoneLayout', () => ({
  EarnPhoneContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

const offerA = { kind: 'protocol', key: 'a' } as IEarnDesktopHoldOffer;
const offerB = { kind: 'protocol', key: 'b' } as IEarnDesktopHoldOffer;

const publish = (sheet: Partial<IEarnOffersSheet> = {}) => {
  const onSelect = jest.fn();
  publishEarnOffersSheet('form-1', {
    offers: [offerA, offerB],
    selectedKey: 'a',
    showsNetwork: false,
    disabled: false,
    networkField: <span data-testid="network-field" />,
    onSelect,
    ...sheet,
  });
  return onSelect;
};

beforeEach(() => {
  mockPop.mockReset();
});
afterEach(() => {
  clearEarnOffersSheet('form-1');
});

describe("the Earn panel's Offers page (P412, P413)", () => {
  it("lists the form's offers under its network field, the open one checked", () => {
    publish();
    render(<EarnOffersPage />);
    expect(screen.getByTestId('network-field')).toBeTruthy();
    expect(screen.getByTestId('card-a').getAttribute('data-selected')).toBe(
      'true',
    );
    expect(screen.getByTestId('card-b').getAttribute('data-selected')).toBe(
      null,
    );
    // The marks after each name are one tap target (P417)
    expect(screen.getByTestId('card-b').getAttribute('data-marks')).toBe(
      'true',
    );
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('takes a pick to the form and goes back to it', () => {
    const onSelect = publish();
    render(<EarnOffersPage />);
    fireEvent.click(screen.getByTestId('card-b'));
    expect(onSelect).toHaveBeenCalledWith(offerB);
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('picks nothing while the form runs', () => {
    const onSelect = publish({ disabled: true });
    render(<EarnOffersPage />);
    fireEvent.click(screen.getByTestId('card-b'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('follows the form as it changes, and closes once it is gone', () => {
    publish();
    render(<EarnOffersPage />);
    act(() => {
      publish({ selectedKey: 'b' });
    });
    expect(screen.getByTestId('card-b').getAttribute('data-selected')).toBe(
      'true',
    );
    act(() => clearEarnOffersSheet('form-1'));
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  // A pick can rebuild the form, whose sheet then goes: the page leaving
  // must not pop the form under it as well
  it('goes back once when a pick closes the sheet it came from', () => {
    publish({ onSelect: () => clearEarnOffersSheet('form-1') });
    render(<EarnOffersPage />);
    fireEvent.click(screen.getByTestId('card-b'));
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('takes one pick only while it leaves', () => {
    const onSelect = publish();
    render(<EarnOffersPage />);
    fireEvent.click(screen.getByTestId('card-b'));
    fireEvent.click(screen.getByTestId('card-a'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(mockPop).toHaveBeenCalledTimes(1);
  });
});

describe("the Offers page's Compare all (P412, P466)", () => {
  const compareSheet = (
    opensHome: boolean,
    sheet: Partial<IEarnOffersSheet> = {},
  ) => {
    const onPress = jest.fn();
    publish({
      compareClass: {
        assetClass: 'stable',
        rate: 6,
        logos: ['usdt.png', 'usdc.png'],
        opensHome,
        onPress,
      },
      ...sheet,
    });
    return onPress;
  };

  it("ends on the token's whole kind at its best rate", () => {
    compareSheet(false);
    render(<EarnOffersPage />);
    const hint = screen.getByTestId('class-hint');
    expect(hint.textContent).toBe('class-stable');
    expect(hint.getAttribute('data-rate')).toBe('6');
    expect(screen.getByTestId('earn-phone-offers-compare')).toBeTruthy();
  });

  it('lists no such row without a kind to compare', () => {
    publish();
    render(<EarnOffersPage />);
    expect(screen.queryByTestId('class-hint')).toBeNull();
  });

  it("compares the kind's offers here where the home lists none", () => {
    const onPress = compareSheet(false);
    render(<EarnOffersPage />);
    fireEvent.click(screen.getByTestId('class-hint'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mockPop).not.toHaveBeenCalled();
  });

  it("opens the home's list of the kind, the panel closing with it", () => {
    const onPress = compareSheet(true);
    render(<EarnOffersPage />);
    fireEvent.click(screen.getByTestId('class-hint'));
    expect(onPress).toHaveBeenCalledTimes(1);
    // The panel closes itself: the page never pops the form under it
    fireEvent.click(screen.getByTestId('class-hint'));
    act(() => clearEarnOffersSheet('form-1'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('compares nothing while the form runs', () => {
    const onPress = compareSheet(true, { disabled: true });
    render(<EarnOffersPage />);
    expect(screen.getByTestId('class-hint').getAttribute('data-disabled')).toBe(
      'true',
    );
    fireEvent.click(screen.getByTestId('class-hint'));
    expect(onPress).not.toHaveBeenCalled();
  });
});
