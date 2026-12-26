/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnGuideFooterSlotContext } from '../../Earn/components/phoneGuide/earnGuideFooterSlot';
import { EarnPhoneContentWidthContext } from '../../Earn/pages/EarnRouter/phone/earnSheetPageContext';

import {
  EarnFormActionPlacementContext,
  EarnFormFootStripContext,
  EarnFormFooter,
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

const strip = <i data-testid="strip" />;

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

  // Beside a list the form has a column of its own (OK-70465): what an amount
  // brings comes over the strip and the steps come with the press, so the
  // strip and the button keep one place
  it.each([
    { placement: 'column', ids: ['fee', 'strip', 'steps', 'Deposit'] },
    { placement: 'footer', ids: ['fee', 'steps', 'Deposit'] },
  ] as const)(
    'orders what stands over the button ($placement)',
    ({ placement, ids }) => {
      const view = render(
        <EarnFormFootStripContext.Provider value={strip}>
          <EarnFormActionPlacementContext.Provider value={placement}>
            <EarnFormFooter
              isInModalContext
              confirmText="Deposit"
              confirmButtonProps={{}}
              extraContent={<i data-testid="fee" />}
              progress={<i data-testid="steps" />}
            />
          </EarnFormActionPlacementContext.Provider>
        </EarnFormFootStripContext.Provider>,
      );
      expect(
        Array.from(view.container.querySelectorAll('i, button')).map(
          (node) => node.getAttribute('data-testid') ?? node.textContent,
        ),
      ).toEqual(ids);
    },
  );

  it("keeps the wide window's side column instead", () => {
    const view = render(
      <EarnPhoneContentWidthContext.Provider value={640}>
        <EarnFormActionPlacementContext.Provider value="column">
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
        <EarnFormActionPlacementContext.Provider value="column">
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
      <EarnFormActionPlacementContext.Provider value="column">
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
