/** @jest-environment jsdom */
import type { ComponentType, PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { MobilePerpMarketRoute } from './MobilePerpMarketRoute';

import type { IMobilePerpMarketPageProps } from './MobilePerpMarketRoute';

const mockPop = jest.fn();
const mockPlatformEnv = { isNativeIOS26Plus: true, isNativeIOSPad: false };
let mockWindow = { width: 402, height: 874 };
let mockIsSplitDetailActive = false;
type IDetailModule = { default: ComponentType<IMobilePerpMarketPageProps> };
let resolveDetail: (module: IDetailModule) => void;
const mockPendingDetail = new Promise<IDetailModule>((resolve) => {
  resolveDetail = resolve;
});

jest.mock('../utils/preloadPerpsMobileMarketPage', () => ({
  loadPerpsMobileMarketPage: () => mockPendingDetail,
}));
jest.mock('../../../hooks/useAppNavigation', () => () => ({ pop: mockPop }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Back' }),
}));
jest.mock('react-native', () => ({
  useWindowDimensions: () => mockWindow,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone',
  () => ({ isFoldableIPhone: () => false }),
);
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: { global_back: 'global.back' },
}));
jest.mock('@onekeyhq/components', () => {
  const Frame = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    GlassButtonCapsule: Frame,
    Stack: Frame,
    XStack: Frame,
    YStack: Frame,
    Page: {
      Header: ({ headerShown }: { headerShown: boolean }) =>
        headerShown ? <div>Native header</div> : null,
    },
    Spinner: () => <div>Loading</div>,
    NavBackButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" onClick={onPress}>
        Back
      </button>
    ),
    useIsDesktopModeUIInTabPages: () => false,
    useIsOverlayPage: () => false,
    useIsSplitDetailActive: () => mockIsSplitDetailActive,
    useMedia: () => ({ md: mockWindow.width < 768 }),
    useSafeAreaInsets: () => ({ top: 62 }),
  };
});

it('keeps the same working back button as the lazy route body loads', async () => {
  render(<MobilePerpMarketRoute />);
  expect(screen.getByText('Loading')).toBeTruthy();
  const back = screen.getByRole('button', { name: 'Back' });
  fireEvent.click(back);
  resolveDetail({
    default: ({ columnWidth, inPageHeaderGeometry }) => (
      <div>
        <div>Market detail</div>
        <div data-testid="header">
          {inPageHeaderGeometry?.width ?? 'native'}
        </div>
        {columnWidth ? <div>{`${columnWidth} wide`}</div> : null}
      </div>
    ),
  });
  await screen.findByText('Market detail');
  expect(screen.getByRole('button', { name: 'Back' })).toBe(back);
  fireEvent.click(back);
  expect(mockPop).toHaveBeenCalledTimes(2);
});

it('tells the page how wide its column is', async () => {
  const { rerender } = render(<MobilePerpMarketRoute columnWidth={600} />);
  await screen.findByText('600 wide');
  rerender(<MobilePerpMarketRoute columnWidth={1200} />);
  expect(screen.getByText('1200 wide')).toBeTruthy();
});

// The bar of the navigator stays put while the page slides, over the bar of the
// page below.
it('slides with its own header on iPad, in both orientations', async () => {
  mockPlatformEnv.isNativeIOSPad = true;
  mockWindow = { width: 1133, height: 744 };
  const { rerender } = render(<MobilePerpMarketRoute />);
  expect((await screen.findByTestId('header')).textContent).toBe('1133');
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  mockWindow = { width: 744, height: 1133 };
  rerender(<MobilePerpMarketRoute />);
  expect(screen.getByTestId('header').textContent).toBe('744');
});

it('has no back button as the column beside the iPad form', async () => {
  mockPlatformEnv.isNativeIOSPad = true;
  mockIsSplitDetailActive = true;
  render(<MobilePerpMarketRoute columnWidth={600} />);
  expect((await screen.findByTestId('header')).textContent).toBe('native');
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
});

it('keeps the portrait header of a phone under a sideways chart', async () => {
  mockPlatformEnv.isNativeIOSPad = false;
  mockIsSplitDetailActive = false;
  mockWindow = { width: 402, height: 874 };
  const { rerender } = render(<MobilePerpMarketRoute />);
  mockWindow = { width: 874, height: 402 };
  rerender(<MobilePerpMarketRoute />);
  expect((await screen.findByTestId('header')).textContent).toBe('402');
});
