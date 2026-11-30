/** @jest-environment jsdom */

import { forwardRef } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnDesktopFloatingGuide } from './EarnDesktopFloatingGuide';

import type { IEarnDesktopFloatingGuideProps } from './EarnDesktopFloatingGuide';
import type { IEarnDesktopHoldOffer } from './earnDesktopHome.utils';
import type { IEarnGuideState } from './earnGuide.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({
    width: 1024,
    height: 768,
    scale: 1,
    fontScale: 1,
  }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  Circle: () => null,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = forwardRef<
    HTMLDivElement,
    {
      children?: ReactNode;
      testID?: string;
      'aria-current'?: 'step';
      'aria-label'?: string;
      role?: React.AriaRole;
      tabIndex?: number;
      onFocus?: React.FocusEventHandler<HTMLDivElement>;
      onBlur?: React.FocusEventHandler<HTMLDivElement>;
      onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
      onPointerEnter?: React.PointerEventHandler<HTMLDivElement>;
      onPointerLeave?: React.PointerEventHandler<HTMLDivElement>;
      onPointerDown?: React.PointerEventHandler<HTMLDivElement>;
    }
  >(function Box({ children, testID, ...props }, ref) {
    return (
      // The test stub forwards events for the real components.
      // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
      <div
        ref={ref}
        data-testid={testID}
        aria-current={props['aria-current']}
        aria-label={props['aria-label']}
        role={props.role}
        tabIndex={props.tabIndex}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
        onKeyDown={props.onKeyDown}
        onPointerEnter={props.onPointerEnter}
        onPointerLeave={props.onPointerLeave}
        onPointerDown={props.onPointerDown}
      >
        {children}
      </div>
    );
  });
  const Button = ({
    children,
    testID,
    onPress,
    disabled,
    'aria-label': ariaLabel,
    hotKey,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    disabled?: boolean;
    'aria-label'?: string;
    hotKey?: boolean;
  }) => (
    <button
      type="button"
      data-testid={testID}
      disabled={disabled}
      onClick={onPress}
      onKeyDown={(event) => {
        if (hotKey && (event.key === 'Enter' || event.key === ' ')) {
          onPress?.();
        }
      }}
      aria-label={ariaLabel}
      data-hotkey={hotKey ? 'true' : undefined}
    >
      {children}
    </button>
  );
  return {
    Button,
    IconButton: Button,
    Icon: () => null,
    SizableText: Box,
    Skeleton: Box,
    XStack: Box,
    YStack: Box,
    Tooltip: ({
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
        {open ? <div role="tooltip">{renderContent}</div> : null}
      </>
    ),
    useTheme: () => ({
      borderSubdued: { val: '#aaa' },
      iconSuccess: { val: '#0f0' },
    }),
    useThemeName: () => 'dark',
  };
});
jest.mock('../../../Staking/components/ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
}));
jest.mock('../../pages/EarnRouter/EarnRouterOffer', () => ({
  buildOfferRowProps: (offer: { key: string }) => ({
    name: offer.key,
    subtitle: 'Real vault',
    aprElement: <span>4.2% APY</span>,
  }),
}));
jest.mock('./earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    guideSteps: ['Add ETH', 'Choose vault', 'Deposit USDC', 'View portfolio'],
    guideGasTitle: 'Add ETH on Base',
    guideGasBody: (amount: string) => `Gas estimate ${amount}`,
    guideGoToPortfolio: 'My portfolio',
  }),
}));

const step = (current: IEarnGuideState['current']): IEarnGuideState => ({
  current,
  done: [current > 1, current > 2, current > 3, false],
});
const action = () => ({ onPress: jest.fn(), disabled: false });
const props = (): IEarnDesktopFloatingGuideProps => ({
  state: step(1),
  hasWallet: true,
  collapsed: false,
  usdcStatus: 'loading',
  offerLoading: false,
  gasActions: { bridge: action(), buy: action(), receive: action() },
  usdcActions: { bridge: action(), buy: action(), receive: action() },
  onCollapse: jest.fn(),
  onExpand: jest.fn(),
  onSkip: jest.fn(),
  onDeposit: jest.fn(),
  onPortfolio: jest.fn(),
  onTutorial: jest.fn(),
  onConnectWallet: jest.fn(),
});

it('keeps the gas hint open while either keyboard focus or hover remains', () => {
  render(<EarnDesktopFloatingGuide {...props()} />);
  const trigger = screen.getByLabelText(/Gas estimate 0\.0005/);
  jest.spyOn(trigger, 'matches').mockReturnValue(true);
  fireEvent.focus(trigger);
  fireEvent.pointerOver(trigger, { pointerType: 'mouse' });
  fireEvent.pointerOut(trigger, { pointerType: 'mouse' });
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.pointerOver(trigger, { pointerType: 'mouse' });
  fireEvent.blur(trigger);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.pointerOut(trigger, { pointerType: 'mouse' });
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('toggles the visible gas hint on touch even while keyboard focus remains', () => {
  render(<EarnDesktopFloatingGuide {...props()} />);
  const trigger = screen.getByLabelText(/Gas estimate 0\.0005/);
  jest.spyOn(trigger, 'matches').mockReturnValue(true);
  fireEvent.focus(trigger);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  const tap = () =>
    fireEvent(
      trigger,
      Object.assign(new Event('pointerdown', { bubbles: true }), {
        pointerType: 'touch',
      }),
    );
  tap();
  expect(screen.queryByRole('tooltip')).toBeNull();
  tap();
  expect(screen.getByRole('tooltip')).toBeTruthy();
});

it('hands a touch-opened gas hint over to mouse hover', () => {
  render(<EarnDesktopFloatingGuide {...props()} />);
  const trigger = screen.getByLabelText(/Gas estimate 0\.0005/);
  fireEvent(
    trigger,
    Object.assign(new Event('pointerdown', { bubbles: true }), {
      pointerType: 'touch',
    }),
  );
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.pointerOver(trigger, { pointerType: 'mouse' });
  fireEvent.pointerOut(trigger, { pointerType: 'mouse' });
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it.each([
  ['checking', ETranslations.earn_guide_verifying_account__msg],
  ['pending', ETranslations.earn_guide_verification_pending__msg],
  ['saving', ETranslations.earn_guide_saving_progress__msg],
  ['failed', ETranslations.earn_guide_save_failed__msg],
] as const)(
  'exposes %s and a portfolio shortcut without enabling deposit',
  (submissionStatus, message) => {
    const options = {
      ...props(),
      state: step(3),
      usdcStatus: 'available' as const,
      offer: { key: 'offer-a' } as IEarnDesktopHoldOffer,
      depositDisabled: true,
      submissionStatus,
      onRetrySave: jest.fn(),
    };
    render(<EarnDesktopFloatingGuide {...options} />);
    expect(screen.getByText(message)).toBeTruthy();
    const retry = screen.queryByText(
      ETranslations.earn_guide_retry_save__action,
    );
    if (submissionStatus === 'failed') {
      fireEvent.click(
        screen.getByText(ETranslations.earn_guide_retry_save__action),
      );
      expect(options.onRetrySave).toHaveBeenCalledTimes(1);
    } else {
      expect(retry).toBeNull();
    }
    expect(
      screen
        .getByTestId('earn-floating-guide-deposit')
        .hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.click(screen.getByTestId('earn-floating-guide-deposit'));
    fireEvent.click(
      screen.getByTestId('earn-floating-guide-pending-portfolio'),
    );
    expect(options.onDeposit).not.toHaveBeenCalled();
    expect(options.onPortfolio).toHaveBeenCalledTimes(1);
  },
);

it('shows no step actions without a wallet and keeps connect, skip and collapse usable', () => {
  const options = { ...props(), state: step(4), hasWallet: false };
  render(<EarnDesktopFloatingGuide {...options} />);
  expect(screen.getByText('0/3')).toBeTruthy();
  expect(screen.queryByTestId('earn-floating-guide-portfolio')).toBeNull();
  expect(screen.queryByTestId('earn-floating-guide-gas-bridge')).toBeNull();
  fireEvent.click(screen.getByTestId('earn-floating-guide-connect'));
  fireEvent.click(screen.getByTestId('earn-floating-guide-skip'));
  fireEvent.click(screen.getByTestId('earn-floating-guide-collapse'));
  expect(options.onConnectWallet).toHaveBeenCalledTimes(1);
  expect(options.onSkip).toHaveBeenCalledTimes(1);
  expect(options.onCollapse).toHaveBeenCalledTimes(1);
});

it('routes gas and USDC funding separately and respects each disabled action', () => {
  const options = props();
  options.gasActions.buy.disabled = true;
  const view = render(<EarnDesktopFloatingGuide {...options} />);
  fireEvent.click(screen.getByTestId('earn-floating-guide-gas-bridge'));
  fireEvent.click(screen.getByTestId('earn-floating-guide-gas-buy'));
  expect(options.gasActions.bridge.onPress).toHaveBeenCalledTimes(1);
  expect(options.gasActions.buy.onPress).not.toHaveBeenCalled();
  view.rerender(
    <EarnDesktopFloatingGuide
      {...options}
      state={step(2)}
      usdcStatus="empty"
    />,
  );
  expect(screen.getByText('1/3')).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-floating-guide-usdc-receive'));
  expect(options.usdcActions.receive.onPress).toHaveBeenCalledTimes(1);
  expect(options.gasActions.receive.onPress).not.toHaveBeenCalled();
});

it('keeps receive behind the supplied wallet guard and combines disabled states', () => {
  const options = props();
  const guardedPress = jest.fn();
  let guardDisabled = true;
  options.gasActions.receive = {
    renderTrigger: (renderTrigger) =>
      renderTrigger({ onPress: guardedPress, disabled: guardDisabled }),
  };
  const view = render(<EarnDesktopFloatingGuide {...options} />);
  const receive = screen.getByTestId('earn-floating-guide-gas-receive');
  expect(receive.hasAttribute('disabled')).toBe(true);
  fireEvent.click(receive);
  expect(guardedPress).not.toHaveBeenCalled();
  guardDisabled = false;
  options.gasActions.receive.disabled = true;
  view.rerender(<EarnDesktopFloatingGuide {...options} />);
  expect(
    screen
      .getByTestId('earn-floating-guide-gas-receive')
      .hasAttribute('disabled'),
  ).toBe(true);
  options.gasActions.receive.disabled = false;
  view.rerender(<EarnDesktopFloatingGuide {...options} />);
  fireEvent.click(screen.getByTestId('earn-floating-guide-gas-receive'));
  expect(guardedPress).toHaveBeenCalledTimes(1);
});

it('distinguishes loading, failure and an actual available offer', () => {
  const options = {
    ...props(),
    state: step(3),
    onRetryUsdc: jest.fn(),
    onRetryOffer: jest.fn(),
  };
  const view = render(<EarnDesktopFloatingGuide {...options} />);
  expect(screen.getByTestId('earn-floating-guide-loading')).toBeTruthy();
  expect(screen.queryByTestId('earn-floating-guide-usdc-bridge')).toBeNull();
  view.rerender(<EarnDesktopFloatingGuide {...options} usdcStatus="error" />);
  fireEvent.click(screen.getByTestId('earn-floating-guide-retry-usdc'));
  expect(options.onRetryUsdc).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('earn-floating-guide-deposit')).toBeNull();
  view.rerender(
    <EarnDesktopFloatingGuide {...options} usdcStatus="available" />,
  );
  expect(screen.getByText(ETranslations.provider_unavailable)).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-floating-guide-retry-offer'));
  expect(options.onRetryOffer).toHaveBeenCalledTimes(1);
  view.rerender(
    <EarnDesktopFloatingGuide {...options} usdcStatus="available" offerError />,
  );
  expect(screen.getByText(ETranslations.global_an_error_occurred)).toBeTruthy();
  expect(screen.queryByText(ETranslations.provider_unavailable)).toBeNull();
  const offer = {
    kind: 'protocol',
    key: 'Real protocol',
    apr: 4.2,
    isFixedRate: false,
    item: {},
  } as IEarnDesktopHoldOffer;
  view.rerender(
    <EarnDesktopFloatingGuide
      {...options}
      usdcStatus="available"
      offer={offer}
    />,
  );
  expect(screen.getByText('Real protocol')).toBeTruthy();
  expect(screen.getByText('4.2% APY')).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-floating-guide-deposit'));
  expect(options.onDeposit).toHaveBeenCalledWith(offer);
  view.rerender(
    <EarnDesktopFloatingGuide
      {...options}
      usdcStatus="available"
      offer={offer}
      depositDisabled
    />,
  );
  const deposit = screen.getByTestId('earn-floating-guide-deposit');
  expect(deposit.hasAttribute('disabled')).toBe(true);
  fireEvent.click(deposit);
  expect(options.onDeposit).toHaveBeenCalledTimes(1);
});

it('opens the compact guide and supports the portfolio step', () => {
  const options = { ...props(), state: step(4) };
  const view = render(<EarnDesktopFloatingGuide {...options} collapsed />);
  expect(screen.getByText('2/3')).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-floating-guide-expand'));
  expect(options.onExpand).toHaveBeenCalledTimes(1);
  view.rerender(<EarnDesktopFloatingGuide {...options} />);
  fireEvent.click(screen.getByTestId('earn-floating-guide-portfolio'));
  expect(options.onPortfolio).toHaveBeenCalledTimes(1);
  view.rerender(
    <EarnDesktopFloatingGuide {...options} onTutorial={undefined} />,
  );
  expect(
    screen.getByTestId('earn-floating-guide-tutorial').hasAttribute('disabled'),
  ).toBe(true);
});

it('labels the guide toggle buttons for desktop accessibility', () => {
  const options = { ...props(), state: step(4) };
  const view = render(<EarnDesktopFloatingGuide {...options} collapsed />);
  expect(
    screen.getByTestId('earn-floating-guide-expand').getAttribute('aria-label'),
  ).toBe(
    `${ETranslations.global_expand}: ${ETranslations.wallet_defi_portfolio_empty_cta}, 2/3`,
  );
  view.rerender(<EarnDesktopFloatingGuide {...options} />);
  expect(
    screen
      .getByTestId('earn-floating-guide-collapse')
      .getAttribute('aria-label'),
  ).toBe(ETranslations.global_collapse);
});

it('moves focus after an explicit toggle without stealing focus for automatic collapse', () => {
  const options = props();
  const view = render(<EarnDesktopFloatingGuide {...options} />);
  const collapse = screen.getByTestId('earn-floating-guide-collapse');
  expect(collapse.getAttribute('data-hotkey')).toBe('true');
  collapse.focus();
  fireEvent.keyDown(collapse, { key: 'Enter' });
  expect(options.onCollapse).toHaveBeenCalledTimes(1);
  view.rerender(<EarnDesktopFloatingGuide {...options} collapsed />);
  const expand = screen.getByTestId('earn-floating-guide-expand');
  expect(document.activeElement).toBe(expand);
  fireEvent.click(expand);
  view.rerender(<EarnDesktopFloatingGuide {...options} />);
  expect(document.activeElement).toBe(
    screen.getByTestId('earn-floating-guide-collapse'),
  );

  const outside = document.createElement('button');
  document.body.appendChild(outside);
  outside.focus();
  view.rerender(<EarnDesktopFloatingGuide {...options} collapsed />);
  expect(document.activeElement).toBe(outside);
  outside.remove();
});

it('announces completed steps without marking the current or future step done', () => {
  render(<EarnDesktopFloatingGuide {...props()} state={step(3)} />);
  expect(screen.getByLabelText('Add ETH on Base, global.done')).toBeTruthy();
  expect(screen.getByText('Deposit USDC').hasAttribute('aria-label')).toBe(
    false,
  );
  expect(
    screen
      .getByText(ETranslations.earn_guide_view_your_portfolio__title)
      .hasAttribute('aria-label'),
  ).toBe(false);
});
