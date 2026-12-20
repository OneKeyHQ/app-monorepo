/** @jest-environment jsdom */

import { forwardRef, useEffect } from 'react';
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
  onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
};

// Its animations end at once under test.
jest.mock('react-native', () =>
  jest.requireActual<typeof import('react-native')>('react-native-web'),
);
// Jest maps every path under the package to this one mock
jest.mock('@onekeyhq/components', () => {
  const Box = forwardRef<HTMLDivElement, IBoxProps>(
    ({ children, testID, 'aria-label': label, onLayout }, ref) => {
      // As wide as a phone.
      useEffect(() => {
        onLayout?.({ nativeEvent: { layout: { width: 402 } } });
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- Laid out once.
      }, []);
      return (
        <div ref={ref} data-testid={testID} aria-label={label}>
          {children}
        </div>
      );
    },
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

describe('dragging the front card of the phone deck on web', () => {
  const ME = { pointerId: 1, isPrimary: true };
  const SECOND_FINGER = { pointerId: 2, isPrimary: false };

  // jsdom has no PointerEvent.
  const pointer = (
    type: string,
    { x, t, ...from }: { x: number; t: number } & typeof ME,
  ) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x });
    Object.entries({ ...from, timeStamp: t }).forEach(([key, value]) =>
      Object.defineProperty(event, key, { value }),
    );
    act(() => {
      screen.getByTestId('home-wallet-banner-stack-top').dispatchEvent(event);
    });
  };
  const frontCardX = () => {
    let node: HTMLElement | null = screen.getByTestId(
      'home-wallet-banner-stack-top',
    );
    while (node && !node.style.transform.includes('translateX')) {
      node = node.parentElement;
    }
    return /translateX\(([^)]+)\)/.exec(node?.style.transform ?? '')?.[1];
  };

  beforeEach(async () => {
    mockReduceMotion = false;
    mockIsWide = false;
    const name = expect.getState().currentTestName ?? '';
    await renderBanners([banner(`1 ${name}`), banner(`2 ${name}`)], true);
    pointer('pointerdown', { ...ME, x: 250, t: 0 });
    pointer('pointermove', { ...ME, x: 200, t: 100 });
  });

  it('leaves it with the finger that has it when a second one taps', () => {
    expect(frontCardX()).toBe('-50px');
    pointer('pointerdown', { ...SECOND_FINGER, x: 100, t: 200 });
    pointer('pointermove', { ...SECOND_FINGER, x: 102, t: 220 });
    pointer('pointerup', { ...SECOND_FINGER, x: 102, t: 250 });
    expect(frontCardX()).toBe('-50px');
    pointer('pointermove', { ...ME, x: 190, t: 300 });
    expect(frontCardX()).toBe('-60px');
    pointer('pointerup', { ...ME, x: 190, t: 500 });
    expect(frontCardX()).toBe('0px');
  });

  it('puts it back when its own finger is taken away, not another', () => {
    expect(frontCardX()).toBe('-50px');
    pointer('pointercancel', { ...SECOND_FINGER, x: 100, t: 200 });
    expect(frontCardX()).toBe('-50px');
    pointer('pointercancel', { ...ME, x: 200, t: 300 });
    expect(frontCardX()).toBe('0px');
  });

  it('starts over with the next press when a release went missing', () => {
    expect(frontCardX()).toBe('-50px');
    pointer('pointerdown', { pointerId: 3, isPrimary: true, x: 300, t: 900 });
    pointer('pointermove', { pointerId: 3, isPrimary: true, x: 280, t: 1000 });
    expect(frontCardX()).toBe('-20px');
    pointer('pointerup', { pointerId: 3, isPrimary: true, x: 280, t: 1200 });
    expect(frontCardX()).toBe('0px');
  });
});
