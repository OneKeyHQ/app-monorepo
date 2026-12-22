/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { EarnGuideFooterSlotContext } from '../../Earn/components/phoneGuide/earnGuideFooterSlot';
import { EarnPhoneContentWidthContext } from '../../Earn/pages/EarnRouter/phone/earnSheetPageContext';

import {
  EarnFormActionPlacementContext,
  EarnFormFooter,
} from './EarnFormFooter';

import type { IEarnWaysState } from '../../Earn/components/EarnWaysRow/earnWays.types';
import type { IEarnGuideFooterSlot } from '../../Earn/components/phoneGuide/earnGuideFooterSlot';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    maxWidth,
  }: {
    children?: ReactNode;
    maxWidth?: number;
  }) => <div data-max-width={maxWidth}>{children}</div>;
  type IMockButtonProps = {
    flex?: number;
    w?: string;
    size?: string;
    minHeight?: number;
  };
  const Page = Object.assign(Box, {
    Footer: ({ children }: { children?: ReactNode }) => (
      <div data-testid="page-footer">{children}</div>
    ),
    FooterActions: ({
      onConfirmText,
      cancelButton,
      confirmButtonProps,
    }: {
      onConfirmText?: string;
      cancelButton?: ReactNode;
      confirmButtonProps?: IMockButtonProps;
    }) => (
      <>
        {cancelButton}
        <button
          type="button"
          data-flex={confirmButtonProps?.flex}
          data-width={confirmButtonProps?.w}
          data-min-height={confirmButtonProps?.minHeight}
        >
          {onConfirmText}
        </button>
      </>
    ),
  });
  return {
    Button: ({
      children,
      testID,
      onPress,
      flex,
      size,
      minHeight,
    }: IMockButtonProps & {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        data-flex={flex}
        data-size={size}
        data-min-height={minHeight}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    HeightTransition: Box,
    Page,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('./EarnFooterFade', () => ({
  EarnFooterFade: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));
jest.mock('./UniversalStake/EarnFormSummary', () => ({
  EARN_BUTTON_LOOK_TRANSITION: {},
}));
jest.mock('../../Earn/components/EarnWaysRow', () => ({
  EarnWaysRow: () => <div data-testid="guide-ways" />,
}));
jest.mock('../../Earn/components/phoneGuide/EarnPhoneGuideCard', () => ({
  EarnPhoneGuideCard: ({
    testID,
    arrow,
  }: {
    testID: string;
    arrow?: string;
  }) => <div data-testid={testID} data-arrow={arrow} />,
}));

const footer = (
  <EarnFormFooter
    isInModalContext
    confirmText="Deposit"
    confirmButtonProps={{}}
  />
);

// The button's column, when the footer keeps to one
const columnOf = (view: ReturnType<typeof render>) =>
  view
    .getByRole('button', { name: 'Deposit' })
    .closest('[data-max-width="640"]');

describe('EarnFormFooter', () => {
  // A wide native screen keeps the phone design's column (12-06 Q6): the
  // footer, outside the column, keeps to it as well
  it("keeps to the phone design's column on a wide screen", () => {
    const view = render(
      <EarnPhoneContentWidthContext.Provider value={640}>
        {footer}
      </EarnPhoneContentWidthContext.Provider>,
    );

    expect(columnOf(view)).not.toBeNull();
  });

  it('takes the full width outside the phone design', () => {
    const view = render(footer);

    expect(columnOf(view)).toBeNull();
  });

  it("keeps the wide window's side column instead", () => {
    const view = render(
      <EarnPhoneContentWidthContext.Provider value={640}>
        <EarnFormActionPlacementContext.Provider value={320}>
          {footer}
        </EarnFormActionPlacementContext.Provider>
      </EarnPhoneContentWidthContext.Provider>,
    );

    expect(columnOf(view)).toBeNull();
  });
});

describe("the guide's step at the button", () => {
  const ways: IEarnWaysState = {
    need: undefined,
    purpose: 'fee',
    ways: [],
    picked: undefined,
    pick: jest.fn(),
    phase: 'idle',
    locked: false,
    funding: undefined,
    visible: true,
    active: true,
    button: undefined,
    run: jest.fn(async () => undefined),
    networkNames: {},
  };
  const slot: IEarnGuideFooterSlot = {
    card: { testID: 'guide-card', title: 'Add ETH', onClose: jest.fn() },
    ways,
  };
  const withSlot = (node: ReactNode, value: IEarnGuideFooterSlot = slot) => (
    <EarnGuideFooterSlotContext.Provider value={value}>
      {node}
    </EarnGuideFooterSlotContext.Provider>
  );
  const precedesButton = (view: ReturnType<typeof render>, testID: string) =>
    Boolean(
      view
        .getByTestId(testID)
        .compareDocumentPosition(
          view.getByRole('button', { name: 'Deposit' }),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    );

  it('shows the card over the button, pointing down, with its ways row on a phone (D121, P457)', () => {
    const view = render(withSlot(footer));
    expect(view.getByTestId('guide-card').getAttribute('data-arrow')).toBe(
      'down',
    );
    expect(precedesButton(view, 'guide-card')).toBe(true);
    expect(precedesButton(view, 'guide-ways')).toBe(true);
  });

  it('shows it over the details page button as well', () => {
    const view = render(
      withSlot(
        <EarnFormFooter
          isInModalContext={false}
          confirmText="Deposit"
          confirmButtonProps={{}}
        />,
      ),
    );
    expect(view.getByTestId('guide-card').getAttribute('data-arrow')).toBe(
      'down',
    );
    expect(view.getByTestId('guide-ways')).toBeTruthy();
  });

  it("puts the card beside the wide window's button, pointing at it (D121)", () => {
    const view = render(
      withSlot(
        <EarnFormActionPlacementContext.Provider value={320}>
          {footer}
        </EarnFormActionPlacementContext.Provider>,
      ),
    );
    expect(view.getAllByTestId('guide-card')).toHaveLength(1);
    expect(view.getByTestId('guide-card').getAttribute('data-arrow')).toBe(
      'left',
    );
    expect(view.getByTestId('guide-ways')).toBeTruthy();
  });

  it('shows the ways row alone once the card is closed, and nothing without the guide', () => {
    const closed = render(withSlot(footer, { ways }));
    expect(closed.queryByTestId('guide-card')).toBeNull();
    expect(closed.getByTestId('guide-ways')).toBeTruthy();
    closed.unmount();
    const plain = render(footer);
    expect(plain.queryByTestId('guide-card')).toBeNull();
    expect(plain.queryByTestId('guide-ways')).toBeNull();
  });
});

// Buy and Receive both stand as buttons where nothing held covers the need
describe('a second button beside it (12-10)', () => {
  const withSecond = (isInModalContext: boolean, onPress = jest.fn()) => (
    <EarnFormFooter
      isInModalContext={isInModalContext}
      confirmText="Buy USDC"
      confirmButtonProps={{}}
      secondaryAction={{ label: 'Receive USDC', onPress }}
    />
  );

  it('stands before the button, the two sharing the row', () => {
    const onPress = jest.fn();
    const view = render(withSecond(true, onPress));
    const second = view.getByTestId('earn-form-secondary-action');
    const main = view.getByRole('button', { name: 'Buy USDC' });
    expect(second.textContent).toBe('Receive USDC');
    expect(
      second.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(second.getAttribute('data-flex')).toBe('1');
    expect(second.getAttribute('data-size')).toBe('large');
    expect(main.getAttribute('data-flex')).toBe('1');
    expect(main.getAttribute('data-width')).toBeNull();
    fireEvent.click(second);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("is as tall as the wide window's button", () => {
    const view = render(
      <EarnFormActionPlacementContext.Provider value={320}>
        {withSecond(true)}
      </EarnFormActionPlacementContext.Provider>,
    );
    expect(
      view
        .getByTestId('earn-form-secondary-action')
        .getAttribute('data-min-height'),
    ).toBe('50');
    expect(
      view
        .getByRole('button', { name: 'Buy USDC' })
        .getAttribute('data-min-height'),
    ).toBe('50');
  });

  it('stands beside the button where the form ends the page as well', () => {
    const view = render(withSecond(false));
    const second = view.getByTestId('earn-form-secondary-action');
    expect(second.textContent).toBe('Receive USDC');
    // The page's own button size, not the window's large one (OK-68939)
    expect(second.getAttribute('data-size')).toBe('medium');
    expect(
      view.getByRole('button', { name: 'Buy USDC' }).getAttribute('data-flex'),
    ).toBe('1');
  });

  it('leaves the one button the full width without it', () => {
    const view = render(footer);
    expect(view.queryByTestId('earn-form-secondary-action')).toBeNull();
    const main = view.getByRole('button', { name: 'Deposit' });
    expect(main.getAttribute('data-width')).toBe('100%');
    expect(main.getAttribute('data-flex')).toBeNull();
  });
});
