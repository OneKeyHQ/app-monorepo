/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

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
  const Page = Object.assign(Box, {
    Footer: ({ children }: { children?: ReactNode }) => (
      <div data-testid="page-footer">{children}</div>
    ),
    FooterActions: ({ onConfirmText }: { onConfirmText?: string }) => (
      <button type="button">{onConfirmText}</button>
    ),
  });
  return {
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
