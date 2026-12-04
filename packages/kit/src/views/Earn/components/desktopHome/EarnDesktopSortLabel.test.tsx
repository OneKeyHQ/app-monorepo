/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnDesktopSortLabel } from './EarnDesktopSortLabel';
import { EarnEarnings24hLine } from './EarnEarnings24hLine';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
jest.mock('../../utils/getNumberColor', () => ({
  getNumberColor: () => '$text',
}));
jest.mock('./EarnTickingTotal', () => ({ ASTERISK_DROP: 0.1 }));

jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: (onPress: () => void) => ({
    tabIndex: 0,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onPress();
      }
    },
  }),
}));

jest.mock('../../../../../../components/src/primitives', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = React.forwardRef<
    HTMLDivElement,
    { children?: ReactNode; asChild?: boolean }
  >(function Box({ children, asChild }, ref) {
    if (
      asChild &&
      React.isValidElement<{ ref?: React.Ref<HTMLDivElement> }>(children)
    )
      return React.cloneElement(children, { ref });
    return <div ref={ref}>{children}</div>;
  });
  return { Stack: Box, YStack: Box };
});
jest.mock(
  '../../../../../../components/src/actions/Tooltip/TooltipText',
  () => ({
    TooltipText: ({ children }: { children?: ReactNode }) => children,
  }),
);
jest.mock(
  '../../../../../../components/src/actions/Popover/anchoredPopover',
  () => ({
    useAnchoredPosition: () => jest.fn(),
    useOutsidePress: () => {},
  }),
);
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OVERLAY_LEVEL_ORDER: { modal: 0 },
  getAnchoredTransformOrigin: () => 'center bottom',
  useNestedOverlayLevel: () => 'modal',
  OverlayView: ({
    visible,
    children,
  }: {
    visible: boolean;
    children?: ReactNode;
  }) => (visible ? <div>{children}</div> : null),
}));
jest.mock('@onekeyhq/components', () => {
  const { Tooltip } = jest.requireActual<
    typeof import('../../../../../../components/src/actions/Tooltip')
  >('../../../../../../components/src/actions/Tooltip');
  const XStack = ({
    children,
    onPress,
    onKeyDown,
    onFocus,
    onBlur,
    role,
    tabIndex,
    testID,
    gap,
    'aria-label': ariaLabel,
    'aria-pressed': ariaPressed,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    onKeyDown?: React.KeyboardEventHandler<HTMLElement>;
    onFocus?: React.FocusEventHandler<HTMLElement>;
    onBlur?: React.FocusEventHandler<HTMLElement>;
    role?: string;
    tabIndex?: number;
    testID?: string;
    gap?: string;
    'aria-label'?: string;
    'aria-pressed'?: boolean;
  }) => {
    const Tag = role === 'button' ? 'button' : 'div';
    return (
      <Tag
        role={role}
        tabIndex={tabIndex}
        data-testid={testID}
        data-gap={gap}
        aria-label={ariaLabel}
        aria-pressed={ariaPressed}
        onClick={onPress}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children}
      </Tag>
    );
  };
  const SizableText = ({
    children,
    textDecorationLine,
    textDecorationStyle,
  }: {
    children?: ReactNode;
    textDecorationLine?: string;
    textDecorationStyle?: string;
  }) => (
    <span data-line={textDecorationLine} data-style={textDecorationStyle}>
      {children}
    </span>
  );
  return {
    Tooltip,
    XStack,
    SizableText,
    Icon: () => null,
    getFontSize: () => 14,
    IconButton: ({ testID }: { testID?: string }) => (
      <button data-testid={testID} type="button">
        Info
      </button>
    ),
    Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <div data-testid="legacy-popover">{renderTrigger}</div>
    ),
  };
});

const hint = 'Estimated net yield for a loan at 50% LTV.';
const pointer = (element: HTMLElement, type: string) =>
  fireEvent(
    element,
    Object.assign(new Event(type, { bubbles: true }), { pointerType: 'mouse' }),
  );

it('announces both desktop sort directions while preserving the hint', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const onPress = jest.fn();
    const view = render(
      <EarnDesktopSortLabel
        sort="net"
        current={{ key: 'net', direction: 'desc' }}
        onPress={onPress}
        hint={hint}
      >
        Net APY
      </EarnDesktopSortLabel>,
    );
    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-label')).toContain(
      ETranslations.high_to_low__action,
    );
    expect(button.getAttribute('aria-label')).toContain(hint);
    view.rerender(
      <EarnDesktopSortLabel
        sort="net"
        current={{ key: 'net', direction: 'asc' }}
        onPress={onPress}
        hint={hint}
      >
        Net APY
      </EarnDesktopSortLabel>,
    );
    expect(button.getAttribute('aria-label')).toContain(
      ETranslations.low_to_high__action,
    );
    expect(button.getAttribute('aria-label')).toContain(hint);
    view.rerender(
      <EarnDesktopSortLabel sort="net" current={undefined} onPress={onPress}>
        Net APY
      </EarnDesktopSortLabel>,
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toBeNull();
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe(
      'false',
    );
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('retains the existing accessible name outside desktop', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = false;
  try {
    render(
      <EarnDesktopSortLabel
        sort="net"
        current={{ key: 'net', direction: 'desc' }}
        onPress={jest.fn()}
        hint={hint}
      >
        Net APY
      </EarnDesktopSortLabel>,
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe(
      `Net APY. ${hint}`,
    );
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('shows the full explanation on hover and keyboard focus while retaining keyboard sorting', () => {
  const onPress = jest.fn();
  render(
    <EarnDesktopSortLabel
      sort="net"
      current={{ key: 'net', direction: 'desc' }}
      onPress={onPress}
      testID="net"
      hint={hint}
    >
      Net APY (50% LTV)
    </EarnDesktopSortLabel>,
  );
  const sort = screen.getByTestId('net');
  const wrapper = sort.parentElement?.parentElement;
  expect(wrapper).toBeTruthy();
  expect(sort.getAttribute('aria-label')).toContain(hint);
  expect(screen.getByText('Net APY (50% LTV)').getAttribute('data-style')).toBe(
    'dotted',
  );
  if (!wrapper) return;
  pointer(wrapper, 'pointerenter');
  expect(screen.getByRole('tooltip').textContent).toBe(hint);
  pointer(wrapper, 'pointerleave');
  expect(screen.queryByRole('tooltip')).toBeNull();
  jest.spyOn(wrapper, 'matches').mockReturnValue(false);
  fireEvent.focusIn(sort);
  expect(screen.getByRole('tooltip').textContent).toBe(hint);
  fireEvent.keyDown(sort, { key: 'Enter' });
  fireEvent.keyDown(sort, { key: ' ' });
  expect(onPress).toHaveBeenCalledTimes(2);
  expect(onPress).toHaveBeenLastCalledWith('net');
  fireEvent.keyDown(sort, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(sort.getAttribute('aria-pressed')).toBe('true');
});

it('keeps the original plain sort label when no hint is provided', () => {
  const onPress = jest.fn();
  render(
    <EarnDesktopSortLabel
      sort="apy"
      current={undefined}
      onPress={onPress}
      testID="apy"
    >
      APR/APY
    </EarnDesktopSortLabel>,
  );
  const sort = screen.getByTestId('apy');
  expect(sort.getAttribute('aria-label')).toBeNull();
  expect(screen.getByText('APR/APY').getAttribute('data-style')).toBeNull();
  fireEvent.click(sort);
  expect(onPress).toHaveBeenCalledWith('apy');
});

it('uses a focusable dotted 24-hour explanation only for the opted-in desktop home', () => {
  const view = render(
    <EarnEarnings24hLine
      earnings24h="1"
      currency="$"
      isHidden={false}
      useDesktopHomeHint
    />,
  );
  const trigger = screen.getByTestId('earn-desktop-home-24h-earnings-info');
  expect(view.container.firstElementChild?.getAttribute('data-gap')).toBe('$2');
  const wrapper = trigger.parentElement;
  expect(wrapper).toBeTruthy();
  expect(trigger.getAttribute('aria-label')).toContain(
    ETranslations.earn_24h_earnings_tooltip,
  );
  expect(
    screen
      .getByText(ETranslations.earn_24h_earnings)
      .getAttribute('data-style'),
  ).toBe('dotted');
  expect(screen.queryByTestId('legacy-popover')).toBeNull();
  if (!wrapper) return;
  pointer(wrapper, 'pointerenter');
  expect(screen.getByRole('tooltip').textContent).toBe(
    ETranslations.earn_24h_earnings_tooltip,
  );
  pointer(wrapper, 'pointerleave');
  jest.spyOn(wrapper, 'matches').mockReturnValue(false);
  fireEvent.focusIn(trigger);
  expect(screen.getByRole('tooltip').textContent).toBe(
    ETranslations.earn_24h_earnings_tooltip,
  );
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(screen.getByRole('tooltip').textContent).toBe(
    ETranslations.earn_24h_earnings_tooltip,
  );
  view.rerender(
    <EarnEarnings24hLine earnings24h="1" currency="$" isHidden={false} />,
  );
  expect(view.container.firstElementChild?.getAttribute('data-gap')).toBe(
    '$1.5',
  );
  expect(screen.getByTestId('legacy-popover')).toBeTruthy();
  expect(screen.getByTestId('earn-desktop-24h-earnings-info')).toBeTruthy();
  expect(
    screen.queryByTestId('earn-desktop-home-24h-earnings-info'),
  ).toBeNull();
});
