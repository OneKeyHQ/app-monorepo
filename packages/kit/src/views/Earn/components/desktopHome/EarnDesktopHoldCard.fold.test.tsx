/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EarnDesktopHoldCard } from './EarnDesktopHoldCard';

import type { IEarnDesktopHoldRow } from './earnDesktopHome.utils';

type IBox = {
  children?: ReactNode;
  testID?: string;
  'aria-hidden'?: boolean;
};
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children, testID, 'aria-hidden': ariaHidden }: IBox) => (
    <div data-testid={testID} aria-hidden={ariaHidden}>
      {children}
    </div>
  );
  return {
    Button: Box,
    HeightTransition: ({
      children,
      hide,
      duration,
    }: {
      children?: ReactNode;
      hide?: boolean;
      duration?: number;
    }) => (
      <div
        data-testid="fold"
        data-hide={String(Boolean(hide))}
        data-duration={duration}
      >
        {children}
      </div>
    ),
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: IBox) => <span>{children}</span>,
    Skeleton: () => null,
    getFontSize: () => 14,
    useMedia: () => ({ gtMd: true, gtLg: true }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({
  Easing: { bezier: () => 'smooth' },
  useReducedMotion: () => false,
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@onekeyhq/kit/src/utils/fiatConvert', () => ({
  convertFiat: () => '0',
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isNativeAndroid: false },
}));
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({
  useWarmOffersDeposit: () => jest.fn(),
}));
jest.mock('../AprText', () => ({ AprText: () => null }));
jest.mock('../EarnAprSuffixText', () => ({ EarnAprSuffixText: () => null }));
jest.mock('../EarnPhoneSectionTitle', () => ({
  EarnPhoneSectionTitle: () => null,
}));
jest.mock('./earnDesktopPressable', () => ({
  EarnDesktopSurfaceProvider: ({ children }: { children: ReactNode }) =>
    children,
  SurfaceNetworkLogos: () => null,
  SurfaceToken: () => null,
  buildKeyboardPressProps: () => undefined,
  usePressableSurface: () => ({ surface: undefined, handlers: undefined }),
}));
jest.mock('./EarnMoreToggle', () => ({
  EarnMoreToggle: ({
    testID,
    onPress,
  }: {
    testID?: string;
    onPress: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      more
    </button>
  ),
}));
jest.mock('./renderEarnBonusMark', () => ({ renderEarnBonusMark: () => null }));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));

// Seven held tokens: five rows show, two fold under "2 more"
const rows = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map(
  (symbol) =>
    ({
      key: symbol,
      token: { symbol, logoURI: '' },
      asset: { symbol, logoURI: '' },
      networkIds: ['evm--1'],
      amount: '10',
      fiatValueUsd: '10',
      offersUnavailable: false,
      offers: [
        {
          kind: 'lending',
          key: `aave:evm--1:${symbol}`,
          apr: 4,
          offer: {
            apy: '4',
            market: { networkId: 'evm--1', provider: 'aave' },
          },
        },
      ],
    }) as unknown as IEarnDesktopHoldRow,
);
const fold = () => screen.getByTestId('fold');
const pressMore = () =>
  fireEvent.click(screen.getByTestId('earn-desktop-hold-more'));
const sixth = () => screen.queryByText('T6');

// The card's further rows fold as My portfolio's groups do, and had the same
// fault: opened again while they folded, they stayed drawn but invisible
describe("the card's further rows (OK-69811)", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows them when opened again while they fold', () => {
    render(<EarnDesktopHoldCard rows={rows} onOpenRow={jest.fn()} />);
    expect(screen.getByText('T5')).toBeTruthy();
    expect(sixth()).toBeNull();
    expect(fold().dataset.hide).toBe('true');

    pressMore();
    expect(fold().dataset.hide).toBe('false');
    expect(fold().dataset.duration).toBe('250');
    expect(sixth()).toBeTruthy();

    pressMore();
    // Folding: still drawn, on their way out over the fold's 200 ms
    expect(fold().dataset.hide).toBe('true');
    expect(fold().dataset.duration).toBe('200');
    expect(sixth()).toBeTruthy();

    // Opened again inside the window an exit animation used to hold
    act(() => jest.advanceTimersByTime(230));
    pressMore();
    expect(fold().dataset.hide).toBe('false');
    expect(sixth()?.closest('[aria-hidden="true"]')).toBeNull();
    act(() => jest.advanceTimersByTime(1000));
    expect(sixth()).toBeTruthy();
  });

  it('keeps no room for them once folded', () => {
    render(<EarnDesktopHoldCard rows={rows} onOpenRow={jest.fn()} />);
    pressMore();
    pressMore();
    act(() => jest.advanceTimersByTime(260));
    expect(sixth()).toBeNull();
    expect(fold().dataset.hide).toBe('true');
  });
});
