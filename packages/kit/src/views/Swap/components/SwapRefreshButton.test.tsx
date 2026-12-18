/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { defaultConfig } from '@tamagui/config/v4';
import { TamaguiProvider, createTamagui } from '@tamagui/web';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IntlProvider } from 'react-intl';
import { Animated } from 'react-native';

import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import zhMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';

import SwapQuoteResult from '../pages/components/SwapQuoteResult';

import { SwapRefreshButtonBase } from './SwapRefreshButton';

jest.unmock('react-native');
jest.mock('../../../hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('../../../states/jotai/contexts/swap', () => ({
  useSwapSelectFromTokenAtom: () => [{ symbol: 'WETH' }],
  useSwapSelectToTokenAtom: () => [{ symbol: 'USDC' }],
  useSwapFromTokenAmountAtom: () => [{ value: '1' }],
  useSwapQuoteListAtom: () => [[]],
  useSwapLimitExpirationTimeAtom: () => [],
  useSwapLimitPartiallyFillAtom: () => [],
  useSwapTypeSwitchAtom: () => ['swap'],
  useSwapShouldRefreshQuoteAtom: () => [false],
  useSwapQuoteAutoRefreshTimerAtom: () => [undefined],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useInAppNotificationAtom: () => [{}],
  useSettingsPersistAtom: () => [{}],
}));
let mockLoading = false;
jest.mock('../hooks/useSwapState', () => ({
  useSwapActionState: () => ({}),
  useSwapQuoteLoading: () => mockLoading,
  useSwapQuoteProgressState: () => ({
    displayQuote: { instantRate: '2000', info: { provider: 'test' } },
    isQuotePresentationLoading: mockLoading,
    phase: 'hasQuote',
  }),
}));
jest.mock('../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => null,
}));
jest.mock('../hooks/useSwapGlobal', () => ({
  useSwapLimitConfigMaps: () => ({}),
}));
jest.mock('../hooks/useSwapSlippageActions', () => ({
  useSwapSlippageActions: () => ({ slippageItem: { key: 'auto' } }),
}));
jest.mock('./LimitExpirySelect', () => () => null);
jest.mock('./LimitPartialFillSelect', () => () => null);
jest.mock('./SwapApprovingItem', () => () => null);
jest.mock('./SwapCommonInfoItem', () => () => null);
jest.mock('./SwapProviderInfoItem', () => () => null);
jest.mock(
  '../pages/components/SwapApproveAllowanceSelectContainer',
  () => () => null,
);
jest.mock('../pages/components/SwapQuoteRiskAlert', () => () => null);
jest.mock('../pages/components/SwapSlippageTriggerContainer', () => () => null);

// Jest maps the components barrel and its Tamagui exports to the same mock.
// Use the real web ButtonFrame so its tag, button type and key handling are tested.
jest.mock('../../../../../components/src/primitives/Haptics', () => ({}));
jest.mock('../../../../../components/src/primitives/Icon', () => ({}));
jest.mock('../../../../../components/src/primitives/SizeableText', () => ({}));
jest.mock('../../../../../components/src/primitives/Spinner', () => ({}));
jest.mock(
  '../../../../../components/src/primitives/Button/GlassHeaderContext',
  () => ({}),
);
jest.mock('@onekeyhq/components', () => {
  const Text = ({ children }: PropsWithChildren) => <span>{children}</span>;
  const { styled, withStaticProperties } =
    jest.requireActual<typeof import('@tamagui/web')>('@tamagui/web');
  const { ThemeableStack, XStack, YStack, Stack } = jest.requireActual<
    typeof import('../../../../../components/src/shared/stacks.web')
  >('../../../../../components/src/shared/stacks.web');
  return {
    styled,
    withStaticProperties,
    ThemeableStack,
    XStack,
    YStack,
    Stack,
    Accordion:
      jest.requireActual<typeof import('@tamagui/accordion')>(
        '@tamagui/accordion',
      ).Accordion,
    Keyboard: { dismiss: jest.fn() },
    HeightTransition: ({ children }: PropsWithChildren) => children,
    Icon: () => null,
    Divider: () => null,
    NumberSizeableText: Text,
    SizableText: Text,
    get ButtonFrame() {
      return jest.requireActual<
        typeof import('../../../../../components/src/primitives/Button')
      >('../../../../../components/src/primitives/Button').ButtonFrame;
    },
    LottieView: () => null,
  };
});

const config = createTamagui(defaultConfig);

function setup({
  disabled = false,
  isFocused = true,
  isRefreshQuote = false,
  zh = false,
} = {}) {
  const refreshAction = jest.fn();
  const onSubmit = jest.fn();
  const onParentClick = jest.fn();
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  render(
    <TamaguiProvider config={config} defaultTheme="light" disableInjectCSS>
      <IntlProvider
        locale={zh ? 'zh-CN' : 'en'}
        messages={zh ? zhMessages : enMessages}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <div role="presentation" onClick={onParentClick}>
            <SwapRefreshButtonBase
              disabled={disabled}
              isFocused={isFocused}
              isRefreshQuote={isRefreshQuote}
              isLoading={false}
              refreshAction={refreshAction}
            />
          </div>
        </form>
      </IntlProvider>
    </TamaguiProvider>,
  );
  const button = screen.getByRole('button', {
    name: zh ? '刷新报价' : 'Refresh quotes',
  });
  return { user, button, refreshAction, onSubmit, onParentClick };
}

describe('SwapRefreshButtonBase', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // RN Web's Jest animation normally completes synchronously.
    jest.spyOn(Animated, 'timing').mockImplementation((_, { duration }) => ({
      start: (done) => {
        setTimeout(() => done?.({ finished: true }), duration);
      },
      stop: jest.fn(),
      reset: jest.fn(),
    }));
  });

  afterEach(() => {
    mockLoading = false;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('keeps refresh and the quote details trigger independently operable', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const refresh = jest.fn<void, []>();
    const quote = () => (
      <TamaguiProvider config={config} defaultTheme="light" disableInjectCSS>
        <IntlProvider locale="en" messages={enMessages}>
          <SwapQuoteResult refreshAction={() => refresh()} />
        </IntlProvider>
      </TamaguiProvider>
    );
    const { container, rerender } = render(quote());
    expect(container.querySelector('button button')).toBeNull();
    const button = screen.getByRole('button', { name: 'Refresh quotes' });
    const details = screen.getByRole('button', { expanded: false });
    expect(details.getAttribute('type')).toBe('button');
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    act(() => jest.advanceTimersByTime(650));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(details.getAttribute('aria-expanded')).toBe('false');
    await user.keyboard('[Space]');
    act(() => jest.advanceTimersByTime(650));
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(details.getAttribute('aria-expanded')).toBe('false');
    await user.click(button);
    act(() => jest.advanceTimersByTime(650));
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(details.getAttribute('aria-expanded')).toBe('false');
    await user.tab();
    expect(document.activeElement).toBe(details);
    await user.keyboard('{Enter}');
    expect(details.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('[Space]');
    expect(details.getAttribute('aria-expanded')).toBe('false');
    await user.click(screen.getByText(/^1 WETH =/));
    expect(screen.getByText(/^1 USDC =/)).toBeTruthy();
    expect(details.getAttribute('aria-expanded')).toBe('false');
    expect(refresh).toHaveBeenCalledTimes(3);
    mockLoading = true;
    rerender(quote());
    expect(screen.queryByRole('button', { name: 'Refresh quotes' })).toBeNull();
    expect(details.getAttribute('aria-disabled')).toBe('true');
    details.focus();
    await user.keyboard('{Enter}');
    expect(details.getAttribute('aria-expanded')).toBe('false');
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it.each(['{Enter}', '[Space]', 'click'])(
    'refreshes once after the animation with %s without submitting or bubbling',
    async (key) => {
      const { user, button, refreshAction, onSubmit, onParentClick } = setup({
        zh: key === '[Space]',
      });
      expect(button.tagName).toBe('BUTTON');
      expect(button.getAttribute('type')).toBe('button');
      await user.tab();
      expect(document.activeElement).toBe(button);
      if (key === 'click') {
        await user.click(button);
      } else {
        await user.keyboard(key);
      }
      expect(Animated.timing).toHaveBeenCalledTimes(1);
      act(() => jest.advanceTimersByTime(499));
      expect(refreshAction).not.toHaveBeenCalled();
      act(() => jest.advanceTimersByTime(150));
      expect(refreshAction).toHaveBeenCalledTimes(1);
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onParentClick).not.toHaveBeenCalled();
    },
  );

  it('locks repeated activation during the animation and allows a later refresh', async () => {
    const { user, button, refreshAction } = setup();
    await user.click(button);
    act(() => jest.advanceTimersByTime(100));
    await user.keyboard('{Enter}');
    expect(Animated.timing).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(500));
    expect(refreshAction).toHaveBeenCalledTimes(1);
    await user.keyboard('[Space]');
    act(() => jest.advanceTimersByTime(600));
    expect(refreshAction).toHaveBeenCalledTimes(2);
  });

  it.each([{ disabled: true }, { isFocused: false }, { isRefreshQuote: true }])(
    'marks the inactive control disabled and ignores input: %j',
    async (props) => {
      const { user, button, refreshAction, onParentClick } = setup(props);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.hasAttribute('disabled')).toBe(true);
      await user.tab();
      expect(document.activeElement).not.toBe(button);
      await user.click(button);
      await user.keyboard('{Enter}[Space]');
      act(() => jest.advanceTimersByTime(650));
      expect(Animated.timing).not.toHaveBeenCalled();
      expect(refreshAction).not.toHaveBeenCalled();
      expect(onParentClick).not.toHaveBeenCalled();
    },
  );
});
