/** @jest-environment jsdom */

import { forwardRef } from 'react';
import type { MouseEvent, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IWalletBanner } from '@onekeyhq/shared/types/walletBanner';

import WalletBanner from './WalletBanner';

let mockReduceMotion = false;
let mockIsWide = false;
let mockCachedBanners: IWalletBanner[] = [];
// Every text drawn, in order.
const mockDrawn: ReactNode[] = [];
const mockFetchWalletBanner = jest.fn<Promise<IWalletBanner[]>, []>();

type IBoxProps = {
  children?: ReactNode;
  testID?: string;
  'aria-label'?: string;
};

// Its animations end at once under test.
jest.mock('react-native', () =>
  jest.requireActual<typeof import('react-native')>('react-native-web'),
);
// Jest maps every path under the package to this one mock
jest.mock('@onekeyhq/components', () => {
  const Box = forwardRef<HTMLDivElement, IBoxProps>(
    ({ children, testID, 'aria-label': label }, ref) => (
      <div ref={ref} data-testid={testID} aria-label={label}>
        {children}
      </div>
    ),
  );
  Box.displayName = 'Box';
  return {
    DESKTOP_MODE_UI_PAGE_BORDER_WIDTH: 1,
    Haptics: { impact: jest.fn() },
    Icon: () => null,
    IconButton: ({
      testID,
      onPress,
      'aria-label': label,
    }: IBoxProps & { onPress?: (event: MouseEvent) => void }) => (
      <button
        type="button"
        data-testid={testID}
        aria-label={label}
        onClick={onPress}
      />
    ),
    Image: () => null,
    ImpactFeedbackStyle: {},
    SizableText: ({ children }: IBoxProps) => {
      mockDrawn.push(children);
      return <span>{children}</span>;
    },
    Skeleton: () => null,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    useIsDialogOpen: () => false,
    useMedia: () => ({ gtMd: mockIsWide }),
    useTheme: () => ({ neutral3: { val: '' }, neutral4: { val: '' } }),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: { walletBanner: { walletBannerClicked: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: { syncStorage: { getString: () => undefined, set: jest.fn() } },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => mockReduceMotion,
}));
jest.mock('react-native-gesture-handler', () => {
  // Every setting of a pan gives the pan back.
  const pan: unknown = new Proxy({}, { get: () => () => pan });
  return {
    Gesture: { Pan: () => pan },
    GestureDetector: ({ children }: { children?: ReactNode }) => children,
  };
});
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [false],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquidReferral: {
      checkBannerReferralEligibility: async () => ({ shouldShow: false }),
    },
    serviceNetwork: { getGlobalDeriveTypeOfNetwork: async () => 'default' },
    serviceWalletBanner: {
      fetchWalletBanner: () => mockFetchWalletBanner(),
      updateClosedForeverBanners: async () => undefined,
      updateLocalTopBanners: async () => undefined,
    },
    simpleDb: {
      walletBanner: {
        getRawData: async () => ({ topBanners: mockCachedBanners }),
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus', () => ({
  useBotWalletDeactivatedStatus: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: () => undefined,
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: <T,>(
      run: () => Promise<T>,
      deps: unknown[],
      options?: { initResult?: T },
    ) => {
      const [result, setResult] = React.useState(options?.initResult);
      React.useEffect(() => {
        let isCurrent = true;
        run().then(
          (value) => isCurrent && setResult(value),
          () => undefined,
        );
        return () => {
          isCurrent = false;
        };
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- The caller's own dependencies.
      }, deps);
      return { result };
    },
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useWalletBanner', () => ({
  useWalletBanner: () => ({ handleBannerOnPress: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountOverview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  let state: { banners: IWalletBanner[] } = { banners: [] };
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const actions = {
    current: {
      updateWalletTopBanners: (next: typeof state) => {
        state = next;
        listeners.forEach((listener) => listener());
      },
    },
  };
  return {
    useAccountOverviewActions: () => actions,
    useWalletTopBannersAtom: () => [
      React.useSyncExternalStore(subscribe, () => state),
    ],
  };
});
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => {
  const value = {
    activeAccount: {
      account: { id: 'account' },
      network: { id: 'evm--1' },
      wallet: { id: 'wallet' },
    },
  };
  return { useActiveAccount: () => value };
});
jest.mock('@onekeyhq/kit/src/utils/botWalletStatusUtils', () => ({
  shouldBlockBotWalletReceive: () => false,
}));
jest.mock('@onekeyhq/kit/src/utils/coldStartImagePreload', () => ({
  WALLET_BANNER_IMAGE_SIZE: 48,
}));

const banner = (id: string): IWalletBanner => ({
  _id: id,
  id,
  src: '',
  title: `Banner ${id}`,
  description: '',
  button: '',
  rank: 0,
  closeable: true,
  closeForever: false,
  useSystemBrowser: false,
  theme: 'light',
});

const renderBanners = async (banners: IWalletBanner[], isOnline: boolean) => {
  mockCachedBanners = banners;
  mockFetchWalletBanner.mockImplementation(async () => {
    if (!isOnline) throw new OneKeyLocalError('offline');
    return banners;
  });
  render(<WalletBanner />);
  // The banners kept from last time come first.
  await act(async () => undefined);
};
const isShown = (id: string) => Boolean(screen.queryByText(`Banner ${id}`));

describe('closing a wallet banner', () => {
  beforeEach(() => {
    mockReduceMotion = false;
    mockIsWide = false;
  });

  // The list drops a closed banner a render later, and not at all while it can't be fetched.
  it.each([
    ['as it moves', false, true],
    ['with reduced motion', true, true],
    ['as it moves, offline', false, false],
    ['with reduced motion, offline', true, false],
  ])(
    'never draws it in the phone deck again, %s',
    async (name, reduceMotion, isOnline) => {
      mockReduceMotion = reduceMotion;
      const banners = [banner(`1 ${name}`), banner(`2 ${name}`)];
      await renderBanners(banners, isOnline);
      expect(isShown(`1 ${name}`)).toBe(true);
      mockDrawn.length = 0;
      await act(async () => {
        fireEvent.click(
          screen.getAllByTestId('home-wallet-banner-stack-close')[0],
        );
      });
      expect(mockDrawn).toContain(`Banner 2 ${name}`);
      expect(mockDrawn).not.toContain(`Banner 1 ${name}`);
      expect(isShown(`1 ${name}`)).toBe(false);
    },
  );

  it('takes it out of the wide strip, with its bar', async () => {
    mockIsWide = true;
    await renderBanners([banner('a'), banner('b'), banner('c')], false);
    expect(screen.getByLabelText('1 / 3')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByTestId('home-wallet-banner-strip-close'));
    });
    expect(isShown('b')).toBe(true);
    expect(screen.getByLabelText('1 / 2')).toBeTruthy();
    expect(screen.queryByLabelText('3 / 3')).toBeNull();
  });
});
