/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnGuideFooterSlotContext } from '../../Earn/components/phoneGuide/earnGuideFooterSlot';
import {
  EarnOfferFormSkeleton,
  EarnOffersBesideLayout,
} from '../../Earn/pages/EarnRouter/EarnOffersBesideLayout';
import { EarnPhoneContentWidthContext } from '../../Earn/pages/EarnRouter/phone/earnSheetPageContext';

import {
  EARN_FOOT_ROW_INSET,
  EarnFormActionPlacementContext,
  EarnFormFooter,
  useEarnFootRowInset,
} from './EarnFormFooter';

import type { IEarnWaysState } from '../../Earn/components/EarnWaysRow/earnWays.types';
import type { IEarnGuideFooterSlot } from '../../Earn/components/phoneGuide/earnGuideFooterSlot';

let mockFooterProps:
  | { disableKeyboardAnimation?: boolean; coveredByKeyboard?: boolean }
  | undefined;
let mockPressHaptic: string | undefined;

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    maxWidth,
    testID,
  }: {
    children?: ReactNode;
    maxWidth?: number;
    testID?: string;
  }) => (
    <div data-testid={testID} data-max-width={maxWidth}>
      {children}
    </div>
  );
  type IMockButtonProps = {
    flex?: number;
    w?: string;
    size?: string;
    minHeight?: number;
  };
  const Page = Object.assign(Box, {
    Footer: ({
      children,
      ...props
    }: {
      children?: ReactNode;
      disableKeyboardAnimation?: boolean;
      coveredByKeyboard?: boolean;
    }) => {
      mockFooterProps = props;
      return <div data-testid="page-footer">{children}</div>;
    },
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
    ButtonPressHapticProvider: ({
      children,
      value,
    }: {
      children?: ReactNode;
      value: string;
    }) => {
      mockPressHaptic = value;
      return children;
    },
    ImpactFeedbackStyle: { Light: 'light' },
    HeightTransition: Box,
    Page,
    ScrollView: Box,
    Skeleton: Object.assign(Box, { BodyMd: Box }),
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypadCover: ({
    raised,
    keypad,
    children,
  }: {
    raised: boolean;
    keypad: ReactNode;
    children?: ReactNode;
  }) => (
    <div data-testid="keypad-cover" data-raised={raised}>
      <div data-testid="covered">{children}</div>
      {keypad}
    </div>
  ),
}));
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

jest.mock('../../Earn/pages/EarnRouter/earnRouterModalSize', () => ({
  EARN_COLUMN_OFFER_HEIGHT: 60,
  EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH: 400,
}));
jest.mock('./EarnColumnActions', () =>
  jest.requireActual<typeof import('./EarnColumnActions.web')>(
    './EarnColumnActions.web',
  ),
);

it('replaces the pending action outside the form scroll and releases it when absent', () => {
  const layout = (form: ReactNode) => (
    <EarnOffersBesideLayout form={form} column={null} />
  );
  const view = render(layout(<EarnOfferFormSkeleton />));
  const action = view.getByTestId('earn-loading-action');
  expect(view.getByTestId('earn-form-scroll').contains(action)).toBe(false);
  expect(view.queryByRole('button')).toBeNull();
  view.rerender(
    layout(
      <EarnFormFooter
        isInModalContext
        confirmText="Continue"
        confirmButtonProps={{}}
      />,
    ),
  );
  expect(view.queryByTestId('earn-loading-action')).toBeNull();
  expect(view.getByRole('button')).toBeTruthy();
  view.rerender(layout(null));
  expect(view.queryByRole('button')).toBeNull();
  expect(view.queryByTestId('earn-loading-action')).toBeNull();
});

it.each([false, true])(
  'pins position and action outside both scroll areas (loan=%s)',
  (loan) => {
    const windowWith = (fee: boolean) => (
      <EarnOffersBesideLayout
        loan={loan}
        facts={<span>Position</span>}
        column={<span>Rates</span>}
        form={
          <EarnFormFooter
            isInModalContext
            confirmText="Continue"
            confirmButtonProps={{}}
            extraContent={fee ? <span>Fee</span> : null}
          />
        }
      />
    );
    const view = render(windowWith(false));
    const button = view.getByRole('button');
    view.rerender(windowWith(true));
    const scroll = view.getByTestId('earn-form-scroll');
    const position = view.getByText('Position');
    expect(view.queryByTestId('page-footer')).toBeNull();
    expect(scroll.contains(view.getByText('Fee'))).toBe(true);
    expect(scroll.contains(button)).toBe(false);
    expect(scroll.contains(position)).toBe(false);
    expect(view.getByRole('button')).toBe(button);
    expect(
      position.compareDocumentPosition(button) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      view
        .getByTestId(
          loan ? 'earn-loan-routes-column' : 'earn-offer-routes-column',
        )
        .contains(view.getByText('Rates')),
    ).toBe(true);
  },
);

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

// OK-70031: the steps and the button keep to the page's bottom, and a keyboard
// comes up over them
describe('the keyboard', () => {
  const initialNative = platformEnv.isNative;
  afterEach(() => {
    platformEnv.isNative = initialNative;
    mockPressHaptic = undefined;
  });
  const renderForm = (props?: Partial<ComponentProps<typeof EarnFormFooter>>) =>
    render(
      <EarnFormFooter
        isInModalContext
        progress={<span>Approve, Supply</span>}
        confirmText="Supply"
        confirmButtonProps={{}}
        {...props}
      />,
    );

  it.each([true, false])(
    'covers the steps and the button only on native (%s)',
    (isNative) => {
      platformEnv.isNative = isNative;
      const view = renderForm();
      expect(mockFooterProps).toEqual({
        disableKeyboardAnimation: false,
        coveredByKeyboard: isNative,
      });
      expect(view.getByTestId('page-footer').textContent).toBe(
        'Approve, SupplySupply',
      );
    },
  );

  it.each([false, true])(
    'has the in-app keypad (raised: %s) cover the same steps and button',
    (keypadRaised) => {
      platformEnv.isNative = true;
      const view = renderForm({ keypad: <span>keys</span>, keypadRaised });
      expect(view.getByTestId('keypad-cover').dataset.raised).toBe(
        String(keypadRaised),
      );
      expect(view.getByTestId('covered').textContent).toBe(
        'Approve, SupplySupply',
      );
      // Whatever iOS reports of its keyboard, the footer doesn't move with it
      expect(mockFooterProps).toEqual({
        disableKeyboardAnimation: true,
        coveredByKeyboard: false,
      });
    },
  );

  it("keeps the button's light tap where the keypad's keys tick", () => {
    platformEnv.isNative = true;
    renderForm();
    expect(mockPressHaptic).toBeUndefined();
    renderForm({ keypad: <span>keys</span> });
    expect(mockPressHaptic).toBe('light');
  });
});

describe('wide two-column fee inset and progress spacing (OK-70847, OK-70840)', () => {
  const ReadInset = ({ modal }: { modal: boolean }) => (
    <span data-testid="foot-inset">{String(useEarnFootRowInset(modal))}</span>
  );

  it('uses $3.5 inset inside StakingFormWrapper for inline and wide two-column forms, and 34px only for narrow modal footers', () => {
    const view = render(<ReadInset modal />);
    expect(view.getByTestId('foot-inset').textContent).toBe(
      String(EARN_FOOT_ROW_INSET),
    );

    view.rerender(
      <EarnFormActionPlacementContext.Provider value={320}>
        <ReadInset modal />
      </EarnFormActionPlacementContext.Provider>,
    );
    expect(view.getByTestId('foot-inset').textContent).toBe('$3.5');

    view.rerender(<ReadInset modal={false} />);
    expect(view.getByTestId('foot-inset').textContent).toBe('$3.5');
  });

  it('omits extra pt=$5 / px=$5 wrapper around progress in wide two-column layout so StakingFormWrapper gap=$4 stays symmetric', () => {
    const view = render(
      <EarnFormActionPlacementContext.Provider value={320}>
        <EarnFormFooter
          isInModalContext
          animateProgress={false}
          progress={<span>1. Swap · 2. Deposit</span>}
          confirmText="Swap and Deposit"
          confirmButtonProps={{}}
        />
      </EarnFormActionPlacementContext.Provider>,
    );
    expect(view.getByTestId('earn-footer-wide-path').textContent).toBe(
      '1. Swap · 2. Deposit',
    );
    expect(view.queryByTestId('earn-footer-modal-path')).toBeNull();
  });
});
