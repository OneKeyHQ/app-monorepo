/** @jest-environment jsdom */
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import { TamaguiProvider, createTamagui } from '@tamagui/web';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import axios from 'axios';
import { IntlProvider } from 'react-intl';
import { Animated } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useReducedMotion, withTiming } from 'react-native-reanimated';

import {
  Dialog,
  Haptics,
  Image,
  ImpactFeedbackStyle,
  Stack,
  Toast,
  YStack,
} from '@onekeyhq/components';
import GachaDemo from '@onekeyhq/kit/src/views/Discovery/pages/GachaDemo';
import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';
import { EDiscoveryModalRoutes } from '@onekeyhq/shared/src/routes';
import { openUrlInApp } from '@onekeyhq/shared/src/utils/openUrlUtils';

import AllPacks from './AllPacks';
import { getCardImageFrame } from './cardImageFrame';
import { CardTile } from './CardTile';
import {
  formatUsdCents,
  listPacks,
  loadCardDetails,
  loadContents,
  loadPackMetrics,
  loadPullHistory,
  peekCardDetails,
} from './catalog';
import Collection from './Collection';
import { OPENING_END, PARTICLES_END } from './openingShader';
import { preloadPackCovers } from './PackArtwork';
import PackDetails from './PackDetails';
import { PackOpeningModal } from './PackOpeningModal';
import { PackShelf } from './PackShelf';
import { PrizePreview } from './PrizePreview';
import { PullHistory } from './PullHistory';

import type { IDemoDraw } from './catalog';
import type { LayoutChangeEvent } from 'react-native';
import type { PanGesture } from 'react-native-gesture-handler';

const mockReceive = jest.fn();
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlInApp: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useReceiveToken', () => ({
  useReceiveToken: () => ({ handleOnReceive: mockReceive }),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
const mockPull = jest.fn();
const mockSell = jest.fn();
const mockFinish = jest.fn();
const mockQuote = jest.fn();
const mockFindOffer = jest.fn();
const mockCloseDetails = jest.fn();
const mockPageDialogShow = jest.fn<
  ReturnType<typeof Dialog.show>,
  Parameters<typeof Dialog.show>
>();
jest.mock('./renaissCheckout', () => ({
  buyback: () => ({
    findOffer: mockFindOffer,
    sell: mockSell,
    isUnknownBuyback: jest.fn().mockResolvedValue(false),
    clearUnknown: jest.fn().mockResolvedValue(true),
  }),
  checkout: () => ({
    pull: mockPull,
    sell: mockSell,
    offerForReview: mockQuote,
    isUnknownBuyback: jest.fn().mockResolvedValue(false),
    clearUnknown: jest.fn().mockResolvedValue(true),
  }),
}));
jest.mock('./renaissNetwork', () => ({
  networks: {
    testnet: {
      nft: '0x57ee95884ac93e6d081fd9366afef9891c8eceb4',
      usdt: '0x3d2745c844cee4a62b66df18b5fd93781c26958b',
    },
  },
  useRenaissNetwork: () => 'testnet',
  proxyUrl: (network: string) => `/utility/v1/gacha/${network}`,
  renaiss: jest.requireActual('axios').default,
}));
jest.mock('./RenaissWalletScope', () => ({
  RenaissWalletScope: ({ children }: PropsWithChildren) => children,
}));
let mockAlbumNetwork: 'testnet' | 'mainnet' = 'testnet';
jest.mock('./useRenaissWallet', () => ({
  useRenaissUsdtBalance: () => ({ balance: '12.45', refresh: jest.fn() }),
  useRenaissAccount: () => ({
    network: 'testnet',
    owner: `0x${'1'.repeat(40)}`,
    identity: 'wallet',
    loading: false,
  }),
  useRenaissWallet: () => ({
    accountId: 'evm-account',
    networkId: mockAlbumNetwork === 'mainnet' ? 'evm--56' : 'evm--97',
    check: jest.fn(),
    network: mockAlbumNetwork,
    owner: `0x${'1'.repeat(40)}`,
    identity: 'wallet',
  }),
}));
jest.mock('./catalog');
beforeEach(() => {
  jest
    .mocked(formatUsdCents)
    .mockImplementation(
      jest.requireActual<typeof import('./catalog')>('./catalog')
        .formatUsdCents,
    );
});
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 440, height: 956 }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('./OpenPackButton', () => ({
  OpenPackButton: ({
    totalPrice,
    quantity,
    onOpen,
  }: {
    totalPrice: string;
    quantity: number;
    onOpen: () => void;
  }) => (
    <button type="button" onClick={onOpen}>
      支付 {totalPrice} USDT 开 {quantity} 包
    </button>
  ),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: 'div',
  Gesture: jest.requireActual(
    'react-native-gesture-handler/lib/commonjs/handlers/gestures/gestureObjects',
  ).GestureObjects,
  GestureDetector: jest.fn(({ children }: PropsWithChildren) => children),
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'svg',
  Defs: 'defs',
  Path: 'path',
  LinearGradient: 'linearGradient',
  Ellipse: 'ellipse',
  RadialGradient: 'radialGradient',
  Stop: 'stop',
}));
jest.mock('./PackArtwork', () => ({
  PackArtwork: () => null,
  preloadPackCovers: jest.fn(),
}));
let mockArtworkMode: 'ready' | 'loading' | 'back-pending' | 'failed' = 'ready';
jest.mock('./useOpeningArtwork', () => ({
  warmOpeningStage: jest.fn(),
  useOpeningArtwork: (_slug: string, cardUrl?: string) => ({
    foil: true,
    effect: mockArtworkMode !== 'failed',
    prize: mockArtworkMode === 'loading' ? undefined : cardUrl,
    backReady: mockArtworkMode !== 'back-pending',
  }),
}));
jest.mock('./PackOpeningScene', () => ({
  PackOpeningScene: ({
    artwork,
    swipe,
  }: {
    artwork: { prize: string };
    swipe?: PanGesture;
  }) => {
    const image = <img alt="待揭晓卡面" src={artwork.prize} />;
    return swipe ? (
      <GestureDetector gesture={swipe}>{image}</GestureDetector>
    ) : (
      image
    );
  },
}));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
    fn(...args),
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: { View: 'div' },
    FadeInDown: { duration: () => undefined },
    useAnimatedStyle: (style: () => unknown) => style(),
    useSharedValue: (value: unknown) => useRef({ value }).current,
    interpolate: jest.fn(() => 0),
    Easing: { linear: (n: number) => n },
    cancelAnimation: jest.fn(),
    withRepeat: (value: number) => value,
    withSpring: (value: number) => value,
    withSequence: (...values: number[]) => values.at(-1),
    withTiming: jest.fn(
      (value: number, _config: unknown, done?: (finished: boolean) => void) => {
        if (done) queueMicrotask(() => done(true));
        return value;
      },
    ),
    useReducedMotion: jest.fn(() => false),
  };
});
const mockCopyText = jest.fn();
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
    accessibilityLabel,
    accessibilityRole,
    accessibilityState,
  }: PropsWithChildren<{
    onPress?: () => void;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityState?: { selected?: boolean };
  }>) =>
    onPress ? (
      <button
        type="button"
        role={accessibilityRole}
        aria-selected={accessibilityState?.selected}
        aria-label={accessibilityLabel}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div aria-label={accessibilityLabel}>{children}</div>
    );
  return {
    Accordion:
      jest.requireActual<typeof import('@tamagui/accordion')>(
        '@tamagui/accordion',
      ).Accordion,
    Toast: { error: jest.fn(), success: jest.fn(), loading: jest.fn() },
    useInPageDialog: () => ({ show: mockPageDialogShow }),
    useDialogInstance: () => ({ close: mockCloseDetails }),
    useClipboard: () => ({ copyText: mockCopyText }),
    GlassButtonCapsule: Box,
    Divider: () => null,
    NavCloseButton: Box,
    HeaderIconButton: ({
      accessibilityLabel,
      onPress,
    }: {
      accessibilityLabel: string;
      onPress: () => void;
    }) => (
      <button type="button" aria-label={accessibilityLabel} onClick={onPress} />
    ),
    Page: Object.assign(Box, {
      Body: Box,
      Header: ({
        headerTitle,
        headerRight,
      }: {
        headerTitle?: () => ReactNode;
        headerRight?: () => ReactNode;
      }) => (
        <>
          {headerTitle?.()}
          {headerRight?.()}
        </>
      ),
      Footer: Box,
      FooterActions: ({
        onConfirmText,
        onCancelText,
        onConfirm,
        onCancel,
        confirmButtonProps,
        cancelButtonProps,
      }: {
        onConfirmText: string;
        onCancelText: string;
        onConfirm: () => void;
        onCancel: () => void;
        confirmButtonProps?: { disabled?: boolean };
        cancelButtonProps?: { disabled?: boolean };
      }) => (
        <>
          <button
            type="button"
            disabled={confirmButtonProps?.disabled}
            onClick={onConfirm}
          >
            {onConfirmText}
          </button>
          <button
            type="button"
            disabled={cancelButtonProps?.disabled}
            onClick={onCancel}
          >
            {onCancelText}
          </button>
        </>
      ),
    }),
    Badge: Object.assign(Box, { Text: Box }),
    Icon: () => null,
    Haptics: { impact: jest.fn(), success: jest.fn() },
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
    useBackHandler: jest.fn(),
    useSafeAreaInsets: () => ({ bottom: 34, top: 52, left: 0, right: 0 }),
    IconButton: ({
      accessibilityLabel,
      disabled,
      onPress,
    }: {
      accessibilityLabel: string;
      disabled?: boolean;
      onPress: () => void;
    }) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={onPress}
      />
    ),
    Dialog: { show: jest.fn() },
    useTheme: () => ({
      gray3: { val: '#f0f0f0' },
      bgSubdued: { val: '#eee' },
      bgApp: { val: '#fff' },
    }),
    Theme: Box,
    XStack: Box,
    Stack: jest.fn(Box),
    YStack: jest.fn(Box),
    ScrollView:
      jest.requireActual<typeof import('react-native')>('react-native')
        .ScrollView,
    ListView: ({
      data,
      renderItem,
    }: {
      data: IDemoDraw['card'][];
      renderItem: (info: {
        item: IDemoDraw['card'];
        index: number;
      }) => ReactNode;
    }) =>
      data.map((item, index) => (
        <div key={item.tokenId}>{renderItem({ item, index })}</div>
      )),
    SizableText: Box,
    NumberSizeableText: Box,
    Spinner: () => null,
    Skeleton: () => <div aria-hidden="true" />,
    Empty: ({
      title,
      description,
      buttonProps,
      button,
    }: {
      title?: string;
      description?: string;
      buttonProps?: { children: string; onPress: () => void };
      button?: ReactNode;
    }) => (
      <div>
        <div>{title}</div>
        <div>{description}</div>
        {buttonProps ? (
          <button type="button" onClick={buttonProps.onPress}>
            {buttonProps.children}
          </button>
        ) : (
          button
        )}
      </div>
    ),
    Image: Object.assign(
      ({
        accessibilityLabel,
        onLoad,
        source,
        left,
        height,
      }: {
        accessibilityLabel?: string;
        onLoad?: (event: { source: { width: number; height: number } }) => void;
        source?: { uri?: string };
        left?: string | number;
        height?: string | number;
      }) =>
        onLoad ? (
          <img
            alt={accessibilityLabel}
            src={source?.uri}
            style={{ left, height }}
            onLoad={({ currentTarget }) =>
              onLoad({
                source: {
                  width: currentTarget.naturalWidth,
                  height: currentTarget.naturalHeight,
                },
              })
            }
          />
        ) : null,
      { preloadImages: jest.fn() },
    ),
    Button: ({
      accessibilityLabel,
      children,
      disabled,
      onPress,
    }: PropsWithChildren<{
      accessibilityLabel?: string;
      disabled?: boolean;
      onPress: () => void;
    }>) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
  };
});

const packs: IGachaDemoPack[] = [
  { slug: 'pandora-28', name: 'PANDORA 28', price: '28' },
  {
    slug: 'second',
    name: 'Second pack',
    price: '48',
  },
];
const pack = packs[1];
const navigation = {
  replace: jest.fn(),
  push: jest.fn(),
  navigate: jest.fn(),
  isFocused: () => true,
  popTo: jest.fn(),
  pop: jest.fn(),
  goBack: jest.fn(),
  setParams: jest.fn(),
};

const collectionNavigation = navigation as unknown as ComponentProps<
  typeof Collection
>['navigation'];

it('stops the idle float when reduced motion is enabled', () => {
  const loop = jest.spyOn(Animated, 'loop');
  const props = {
    packs,
    selectedIndex: 0,
    width: 440,
    height: 700,
    onSelect: jest.fn(),
  };
  try {
    const shelf = render(<PackShelf {...props} />);
    expect(loop).toHaveBeenCalledTimes(1);
    const stop = jest.spyOn(
      loop.mock.results[0].value as Animated.CompositeAnimation,
      'stop',
    );
    jest.mocked(useReducedMotion).mockReturnValue(true);
    shelf.rerender(<PackShelf {...props} />);
    expect(stop).toHaveBeenCalled();
    expect(loop).toHaveBeenCalledTimes(1);
  } finally {
    jest.mocked(useReducedMotion).mockReturnValue(false);
    loop.mockRestore();
  }
});

it('scales both packs continuously while dragging between them', () => {
  const onSelect = jest.fn();
  render(
    <PackShelf
      packs={packs}
      selectedIndex={0}
      width={440}
      height={700}
      onSelect={onSelect}
    />,
  );
  const shelf = screen.getByTestId('gacha-pack-shelf');
  fireEvent.scroll(shelf, { target: { scrollLeft: 112 } });
  for (const [index, item] of packs.entries()) {
    const artwork = screen.getByRole('button', {
      name: item.name,
    }).firstElementChild;
    const style = artwork?.getAttribute('style');
    expect(style).toContain('scale(0.86)');
    expect(style).toContain(index === 0 ? 'rotate(-3deg)' : 'rotate(3deg)');
  }
  expect(onSelect).not.toHaveBeenCalled();
});

it('animates to the tapped pack and realigns it immediately after a resize', () => {
  const onSelect = jest.fn();
  const props = {
    packs,
    onSelect,
    width: 440,
    height: 700,
  };
  const shelf = render(<PackShelf {...props} selectedIndex={0} />);
  const button = screen.getByRole('button', { name: packs[1].name });
  const scrollNode = screen.getByTestId('gacha-pack-shelf');
  const scroll = jest.fn();
  Object.defineProperty(scrollNode, 'scroll', {
    configurable: true,
    value: scroll,
  });
  fireEvent.click(button);
  expect(onSelect).toHaveBeenCalledWith(packs[1].slug);
  shelf.rerender(<PackShelf {...props} selectedIndex={1} />);
  expect(scroll).toHaveBeenLastCalledWith({
    left: 224,
    top: 0,
    behavior: 'smooth',
  });
  shelf.rerender(<PackShelf {...props} width={320} selectedIndex={1} />);
  expect(scroll).toHaveBeenLastCalledWith({
    left: 163,
    top: 0,
    behavior: 'auto',
  });
});

it('opens on reaching the end of a drag, once per gesture and before release', async () => {
  type IPan = {
    onStart: () => void;
    onUpdate: (event: { translationX: number }) => void;
    onFinalize: () => void;
  };
  type ILayout = { nativeEvent: { layout: { width: number } } };
  let pan: IPan;
  let measure: (event: ILayout) => void;
  const detector = jest.mocked(GestureDetector);
  const defaultDetector = detector.getMockImplementation()!;
  detector.mockImplementation(({ gesture, children }) => {
    expect((gesture as PanGesture).handlerName).toBe('PanGestureHandler');
    measure = (
      children as React.ReactElement<{ onLayout: (event: ILayout) => void }>
    ).props.onLayout;
    pan = (gesture as unknown as { handlers: IPan }).handlers;
    return <>{children}</>;
  });
  jest.doMock('react-native-worklets', () => ({
    scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
      fn(...args),
  }));
  const { OpenPackButton } =
    jest.requireActual<typeof import('./OpenPackButton')>('./OpenPackButton');
  const open = jest.fn();
  const messages = await loadLocaleMessages('zh-CN');
  const button = render(
    <OpenPackButton totalPrice="1" quantity={1} busy={false} onOpen={open} />,
    {
      wrapper: ({ children }) => (
        <IntlProvider locale="zh-CN" messages={messages}>
          <>{children}</>
        </IntlProvider>
      ),
    },
  );
  act(() => measure({ nativeEvent: { layout: { width: 252 } } }));
  jest.mocked(Haptics.impact).mockClear();
  fireEvent.click(screen.getByText('支付 1 USDT 开 1 包'));
  pan!.onFinalize();
  expect(open).not.toHaveBeenCalled();
  expect(Haptics.impact).not.toHaveBeenCalled();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
  pan!.onStart();
  pan!.onUpdate({ translationX: 20 });
  clock.mockReturnValue(1020);
  pan!.onUpdate({ translationX: 40 });
  expect(Haptics.impact).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(1050);
  pan!.onUpdate({ translationX: 190 });
  expect(Haptics.impact).toHaveBeenCalledTimes(2);
  expect(Haptics.impact).toHaveBeenLastCalledWith(ImpactFeedbackStyle.Medium);
  clock.mockRestore();
  pan!.onFinalize();
  expect(open).not.toHaveBeenCalled();
  pan!.onStart();
  pan!.onUpdate({ translationX: 200 });
  expect(open).toHaveBeenCalledTimes(1);
  expect(Haptics.impact).toHaveBeenLastCalledWith(ImpactFeedbackStyle.Light);
  pan!.onUpdate({ translationX: 208 });
  pan!.onFinalize();
  expect(open).toHaveBeenCalledTimes(1);
  expect(screen.getByText('支付 1 USDT 开 1 包')).toBeTruthy();
  button.rerender(
    <OpenPackButton
      totalPrice="3"
      quantity={3}
      busy
      authorizing
      onOpen={open}
    />,
  );
  expect(screen.getByText('授权中...')).toBeTruthy();
  button.rerender(
    <OpenPackButton totalPrice="3" quantity={3} busy onOpen={open} />,
  );
  expect(screen.getByText('正在开包…')).toBeTruthy();
  expect(screen.queryByText('支付 3 USDT 开 3 包')).toBeNull();
  button.rerender(
    <OpenPackButton totalPrice="3" quantity={3} busy={false} onOpen={open} />,
  );
  expect(screen.getByText('支付 3 USDT 开 3 包')).toBeTruthy();
  detector.mockImplementation(defaultDetector);
});

it('returns from the catalog with a static pack title and opens the selected quantity', async () => {
  jest.mocked(listPacks).mockResolvedValue(packs);
  jest.mocked(loadContents).mockImplementation(async (slug) => ({
    collectibles: [
      {
        name: `Preview ${slug}`,
        tier: 'A',
        tokenId: '1',
        frontImageUrl: 'https://example.org/preview.jpg',
        buybackBaseValueInUsd: '2222',
      },
    ],
    pagination: { total: 1 },
  }));
  const historyRequest = jest
    .mocked(loadPullHistory)
    .mockImplementation(async (slug, _signal, offset) => {
      const names = slug === 'second' ? [] : ['First', 'Second', 'Third'];
      return {
        pulls: names.slice(offset, offset + 2).map((name) => ({
          name,
          tier: 'A',
          tokenId: name,
          frontImageUrl: 'https://example.org/card.jpg',
          buybackBaseValueInUsd: '2222',
        })),
        pagination: { hasMore: offset + 2 < names.length },
      };
    });
  jest
    .mocked(loadPackMetrics)
    .mockResolvedValueOnce({
      tiers: [
        {
          name: 'S',
          chance: 'UNDER-1-PERCENT',
          priceRangeInUsd: { min: '3000', max: '46120' },
        },
      ],
      offers: [
        { buybackPercentage: 90, buybackExpiredInSeconds: 240 },
        { buybackPercentage: 85, buybackExpiredInSeconds: 300 },
        { buybackPercentage: 50, buybackExpiredInSeconds: 3600 },
      ],
      maxValue: '461.20',
      firstOffer: '90%',
      expectedValue: '30.62',
    })
    .mockResolvedValueOnce({
      tiers: [],
      offers: [],
      maxValue: '600.00',
      firstOffer: '85%',
      expectedValue: '48.50',
    });
  const props: ComponentProps<typeof GachaDemo> = {
    route: { key: 'picker', name: EDiscoveryModalRoutes.GachaDemo },
    navigation: navigation as unknown as ComponentProps<
      typeof GachaDemo
    >['navigation'],
  };
  const dimension = { true: 4 };
  const config = createTamagui({
    tokens: {
      space: dimension,
      size: dimension,
      radius: dimension,
      zIndex: dimension,
      color: {},
    },
    themes: { light: { background: '#fff', color: '#000' } },
  });
  const home = render(<GachaDemo {...props} />, {
    wrapper: ({ children }) => (
      <TamaguiProvider config={config} defaultTheme="light">
        {children}
      </TamaguiProvider>
    ),
  });
  await screen.findByText('$30.62');
  expect(screen.getByText('$461.20')).toBeTruthy();
  expect(screen.getByText('$30.00 – $461.20')).toBeTruthy();
  await screen.findByText('<1%');
  expect(screen.queryByText('4 分钟内')).toBeNull();
  fireEvent.click(screen.getByText('玩法规则'));
  const openingRule = screen.getByRole('button', {
    name: '怎么开包？每包能抽几张卡？',
  });
  const buybackRule = screen.getByRole('button', {
    name: '回购报价怎么算？从什么时候开始计时？',
  });
  expect(openingRule.getAttribute('aria-expanded')).toBe('true');
  expect(buybackRule.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(
    screen.getByRole('button', {
      name: '哪里能看卡池？每个等级的百分比是什么意思？',
    }),
  );
  expect(screen.getByText(/该等级的卡片占卡池总数的比例/)).toBeTruthy();
  fireEvent.click(buybackRule);
  expect(openingRule.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText('4 分钟内')).toBeTruthy();
  expect(screen.getByText('超过 4 分钟 至 5 分钟')).toBeTruthy();
  expect(screen.getByText('超过 5 分钟 至 1 小时')).toBeTruthy();
  expect(screen.getByText('85%')).toBeTruthy();
  expect(screen.getByText('50%')).toBeTruthy();
  const expiryRule = screen.getByRole('button', {
    name: '如果一直保留卡片，到期后会怎样？',
  });
  fireEvent.click(expiryRule);
  expect(buybackRule.getAttribute('aria-expanded')).toBe('false');
  expect(
    screen.getByText(/超过 1 小时，本卡包的回购报价就会失效/),
  ).toBeTruthy();
  fireEvent.click(expiryRule);
  expect(expiryRule.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText('Powered by Renaiss')).toBeTruthy();
  fireEvent.click(screen.getByText('开包记录'));
  await screen.findByText('First');
  expect(screen.queryByText('Third')).toBeNull();
  expect(screen.queryByText('最近公开开包')).toBeNull();
  expect(screen.queryByText(/查看最近/)).toBeNull();
  const historyScroll = screen.getByTestId('gacha-catalog-scroll');
  Object.defineProperties(historyScroll, {
    scrollHeight: { value: 2000 },
    clientHeight: { value: 600 },
    offsetHeight: { value: 600 },
  });
  historyRequest.mockRejectedValueOnce(new Error('offline'));
  fireEvent.scroll(historyScroll, { target: { scrollTop: 1400 } });
  const retryHistory = await screen.findByText('重试');
  expect(screen.getByText('First')).toBeTruthy();
  fireEvent.click(retryHistory);
  await screen.findByText('Third');
  expect(screen.getByText('First')).toBeTruthy();
  expect(historyRequest).toHaveBeenLastCalledWith(
    packs[0].slug,
    expect.anything(),
    2,
    'testnet',
  );
  fireEvent.click(await screen.findByRole('button', { name: '全部卡包' }));
  expect(navigation.push).toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaAllPacks,
    { packs },
  );
  const grid = render(
    <AllPacks
      route={{
        key: 'grid',
        name: EDiscoveryModalRoutes.GachaAllPacks,
        params: { packs },
      }}
      navigation={
        navigation as unknown as ComponentProps<typeof AllPacks>['navigation']
      }
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Second pack, 48 USDT' }));
  expect(navigation.popTo).toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaDemo,
    { selectedSlug: pack.slug },
  );
  grid.unmount();
  home.rerender(
    <GachaDemo
      {...props}
      route={{ ...props.route, params: { selectedSlug: pack.slug } }}
    />,
  );
  await screen.findByText('$48.50');
  expect(
    screen.getByRole('tab', { name: '卡池一览', selected: true }),
  ).toBeTruthy();
  fireEvent.click(screen.getByText('开包记录'));
  await screen.findByText('本包暂无公开开包记录');
  expect(screen.queryByText('Third')).toBeNull();
  fireEvent.click(screen.getByText('玩法规则'));
  expect(screen.getByText(/Second pack 每包 48 USDT/)).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: '如果一直保留卡片，到期后会怎样？' }),
  ).toBeNull();
  fireEvent.click(
    screen.getByRole('button', {
      name: '回购报价怎么算？从什么时候开始计时？',
    }),
  );
  expect(
    screen.getByText('Renaiss 暂未提供这个卡包的回购时间表。'),
  ).toBeTruthy();
  fireEvent.click(screen.getByText('卡池一览'));
  expect(screen.getByText('本包暂无卡片等级数据。')).toBeTruthy();
  expect(screen.queryByText('$30.62')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '我的卡册' }));
  expect(navigation.push).toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaCollection,
  );
  fireEvent.click(screen.getByText('12.45'));
  expect(mockReceive).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '接收 USDT' }));
  expect(mockReceive).toHaveBeenCalledWith({
    useSelector: true,
    token: expect.objectContaining({
      networkId: 'evm--97',
      symbol: 'USDT',
      address: '0x3d2745c844cee4a62b66df18b5fd93781c26958b',
    }),
  });
  expect(screen.getByText('85%')).toBeTruthy();
  expect(screen.getByText(pack.name)).toBeTruthy();
  expect(screen.getByLabelText(`${pack.price} USDT`).textContent).toBe(
    pack.price,
  );
  expect(await screen.findByText(`Preview ${pack.slug}`)).toBeTruthy();
  expect(screen.queryByText('Preview pandora-28')).toBeNull();
  expect(screen.getByText(pack.name).closest('button')).toBeNull();
  fireEvent.click(screen.getByText(pack.name));
  expect(navigation.push).not.toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaPack,
    { pack },
  );
  expect(screen.queryByText('免费试玩 · 无需支付')).toBeNull();
  expect(screen.getByText('支付 48 USDT 开 1 包')).toBeTruthy();
  const plus = screen.getByRole('button', { name: '增加一包' });
  const minus = screen.getByRole('button', { name: '减少一包' });
  expect(minus.hasAttribute('disabled')).toBe(true);
  for (let i = 1; i < 10; i += 1) fireEvent.click(plus);
  expect(plus.hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('支付 480 USDT 开 10 包')).toBeTruthy();
  for (let i = 10; i > 2; i -= 1) fireEvent.click(minus);
  const card = {
    name: 'Test card',
    tokenId: '2',
    tier: 'B',
    frontImageUrl: 'https://example.org/2.jpg',
    buybackBaseValueInUsd: '120',
    settlementId: '0xab',
  };
  mockPull
    .mockRejectedValueOnce(new Error('用户已拒绝'))
    .mockResolvedValueOnce({
      cards: [
        card,
        { ...card, tokenId: '3', settlementId: '0xcd', name: 'Next card' },
      ],
      finish: mockFinish,
    });
  mockQuote.mockImplementation(async ({ tokenId }: { tokenId: string }) => ({
    amountInUsdt:
      tokenId === '2' ? '1080000000000000000' : '2000000000000000000',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }));
  const slider = screen.getByText('支付 96 USDT 开 2 包');
  fireEvent.mouseDown(slider);
  expect(mockPull).not.toHaveBeenCalled();
  fireEvent.click(slider);
  await waitFor(() =>
    expect(Toast.error).toHaveBeenCalledWith({ title: '用户已拒绝' }),
  );
  expect(Toast.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('用户已拒绝')).toBeNull();
  expect(mockPull).toHaveBeenLastCalledWith(2, expect.any(Function));
  expect(screen.queryByRole('checkbox')).toBeNull();
  fireEvent.click(slider);
  await screen.findByText('保留卡片');
  expect(mockPull).toHaveBeenLastCalledWith(2, expect.any(Function));
  const sellButton = await screen.findByRole('button', {
    name: '卖出 1.08 USDT',
  });
  expect(sellButton.textContent).toBe('卖出 $1.08');
  const previous = screen.getByRole('button', { name: '上一张' });
  const next = screen.getByRole('button', { name: '下一张' });
  expect(previous.hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('1 / 2')).toBeTruthy();
  const swipeCard = (
    translationX: number,
    translationY = 0,
    success = true,
  ) => {
    const { handlers } = jest.mocked(GestureDetector).mock.lastCall![0]
      .gesture as unknown as {
      handlers: {
        onEnd(
          event: { translationX: number; translationY: number },
          success: boolean,
        ): void;
      };
    };
    act(() => handlers.onEnd({ translationX, translationY }, success));
  };
  swipeCard(80);
  swipeCard(-18);
  swipeCard(-80, 100);
  swipeCard(-80, 0, false);
  expect(screen.getByText('1 / 2')).toBeTruthy();
  jest.mocked(withTiming).mockClear();
  swipeCard(-80);
  expect(screen.getByText('1 / 2')).toBeTruthy();
  expect(withTiming).toHaveBeenCalledWith(
    -1,
    expect.anything(),
    expect.any(Function),
  );
  await screen.findByRole('button', { name: '卖出 2 USDT' });
  expect(withTiming).toHaveBeenCalledWith(0, { duration: 210 });
  swipeCard(-80);
  expect(screen.getByText('2 / 2')).toBeTruthy();
  swipeCard(80);
  expect(withTiming).toHaveBeenCalledWith(
    1,
    expect.anything(),
    expect.any(Function),
  );
  await screen.findByRole('button', { name: '卖出 1.08 USDT' });
  fireEvent.click(next);
  await screen.findByRole('button', { name: '卖出 2 USDT' });
  expect(screen.queryByRole('button', { name: '卖出 1.08 USDT' })).toBeNull();
  expect(next.hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('2 / 2')).toBeTruthy();
  fireEvent.click(previous);
  mockSell.mockRejectedValueOnce(new Error('用户取消本次回购'));
  const resultTitle = await screen.findByText('Test card');
  fireEvent.click(
    await screen.findByRole('button', { name: '卖出 1.08 USDT' }),
  );
  await waitFor(() =>
    expect(Toast.error).toHaveBeenCalledWith({ title: '用户取消本次回购' }),
  );
  expect(screen.getByText('Test card')).toBe(resultTitle);
  expect(Toast.loading).not.toHaveBeenCalled();
  const settleToast = jest.fn().mockReturnValue(true);
  jest
    .mocked(Toast.loading)
    .mockReturnValueOnce({ close: jest.fn(), settle: settleToast });
  let confirmSale!: (amount: string) => void;
  mockSell.mockImplementationOnce(
    (_card, _amount, onProcessing: () => void) =>
      new Promise<string>((resolve) => {
        onProcessing();
        confirmSale = resolve;
      }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: '卖出 1.08 USDT' }),
  );
  expect(screen.getByText('Test card')).toBe(resultTitle);
  expect(screen.getByText('保留卡片').closest('button')?.disabled).toBe(true);
  expect(Toast.loading).toHaveBeenCalledWith({
    title: '回购中…',
    duration: Infinity,
  });
  expect(mockSell).toHaveBeenCalledWith(
    card,
    '1080000000000000000',
    expect.any(Function),
  );
  await act(async () => confirmSale('1080000000000000000'));
  expect(settleToast).toHaveBeenCalledWith(
    'success',
    { title: '回购成功' },
    { showAtFront: true },
  );
  expect(screen.getByText('Test card')).toBe(resultTitle);
  expect(screen.getByText('回购成功')).toBeTruthy();
  expect(screen.getByLabelText('1.08 USDT')).toBeTruthy();
  expect(screen.queryByText('价值')).toBeNull();
  fireEvent.click(screen.getByText('完成'));
  await screen.findByText('Next card');
  mockSell.mockResolvedValueOnce('2000000000000000000');
  fireEvent.click(await screen.findByRole('button', { name: '卖出 2 USDT' }));
  await screen.findByText('回购成功');
  expect(screen.getByLabelText('2 USDT')).toBeTruthy();
  expect(screen.queryByText(/再开/)).toBeNull();
  fireEvent.click(screen.getByText('完成'));
  await waitFor(() => expect(mockFinish).toHaveBeenCalledTimes(1));

  // Keeping a card closes the result even when another card is still available.
  const finishKeptOrder = jest
    .fn()
    .mockRejectedValueOnce(new Error('订单暂时无法关闭'))
    .mockResolvedValueOnce(undefined);
  mockPull.mockResolvedValueOnce({
    cards: [card, { ...card, tokenId: '3', settlementId: '0xcd' }],
    finish: finishKeptOrder,
  });
  fireEvent.click(await screen.findByText('支付 96 USDT 开 2 包'));
  const keep = await screen.findByText('保留卡片');
  const keptToast = { title: '保留成功', message: '可在「我的卡册」中查看' };
  fireEvent.click(keep);
  await waitFor(() =>
    expect(Toast.error).toHaveBeenCalledWith({ title: '订单暂时无法关闭' }),
  );
  expect(Toast.success).not.toHaveBeenCalledWith(keptToast);
  fireEvent.click(await screen.findByText('保留卡片'));
  await waitFor(() => expect(Toast.success).toHaveBeenCalledWith(keptToast));
  expect(screen.queryByText('保留卡片')).toBeNull();
  expect(screen.queryByText('完成')).toBeNull();
  expect(screen.queryByText(/再开/)).toBeNull();
});

it.each([3, 8])(
  'bounds preview requests in a catalog of %i packs and reuses them on return',
  async (count) => {
    const catalog = [
      ...packs,
      { slug: 'third', name: 'Third pack', price: '88' },
      ...Array.from({ length: count - 3 }, (_, index) => ({
        slug: `extra-${index}`,
        name: `Extra ${index}`,
        price: '99',
      })),
    ];
    jest.mocked(listPacks).mockResolvedValue(catalog);
    const metrics = jest
      .mocked(loadPackMetrics)
      .mockClear()
      .mockImplementation(async (slug) => ({
        tiers: [
          {
            name: slug === 'third' ? 'C' : 'S',
            chance: 100,
            priceRangeInUsd: { min: '100', max: '100' },
          },
        ],
        offers: [],
        maxValue: '1.00',
        firstOffer: '90%',
        expectedValue: '1.00',
      }));
    const preview = jest
      .mocked(loadContents)
      .mockClear()
      .mockImplementation(async (slug) => ({
        pagination: { total: 1 },
        collectibles: [
          {
            tokenId: slug,
            name: `Card ${slug}`,
            tier: 'S',
            frontImageUrl: `https://example.org/${slug}.jpg`,
            buybackBaseValueInUsd: '100',
          },
        ],
      }));
    const props: ComponentProps<typeof GachaDemo> = {
      route: { key: 'picker', name: EDiscoveryModalRoutes.GachaDemo },
      navigation: navigation as unknown as ComponentProps<
        typeof GachaDemo
      >['navigation'],
    };
    const view = render(<GachaDemo {...props} />);
    await screen.findByText('Card pandora-28');
    expect(preloadPackCovers).toHaveBeenCalledWith(catalog);
    const initial = count === 3 ? catalog : catalog.slice(0, 2);
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(initial.length));
    expect(metrics.mock.calls.map(([slug]) => slug)).toEqual(
      initial.map(({ slug }) => slug),
    );
    expect(
      preview.mock.calls.map(([slug, , limit, offset, tier]) => [
        slug,
        limit,
        offset,
        tier,
      ]),
    ).toEqual(
      initial.map(({ slug }) => [slug, 12, 0, slug === 'third' ? 'C' : 'S']),
    );
    expect(Image.preloadImages).toHaveBeenCalledWith([
      { uri: 'https://example.org/second.jpg', optimize: false },
    ]);
    expect(screen.queryByText('Card third')).toBeNull();
    for (const selectedSlug of [catalog.at(-1)!.slug, 'pandora-28']) {
      view.rerender(
        <GachaDemo
          {...props}
          route={{ ...props.route, params: { selectedSlug } }}
        />,
      );
      await screen.findByText(`Card ${selectedSlug}`);
    }
    expect(metrics).toHaveBeenCalledTimes(count === 3 ? 3 : 4);
    expect(preview).toHaveBeenCalledTimes(count === 3 ? 3 : 4);
  },
);

it('filters the gallery by tier before paging and retries without losing earlier cards', async () => {
  const cards = Array.from({ length: 13 }, (_, index) => ({
    tokenId: String(index),
    name: `Card ${index + 1}`,
    tier: 'C',
    frontImageUrl: 'https://example.org/card.jpg',
    buybackBaseValueInUsd: '120',
  }));
  const tiers = [
    { name: 'S', chance: 2, priceRangeInUsd: { min: '2000', max: '5000' } },
    { name: 'C', chance: 98, priceRangeInUsd: { min: '100', max: '120' } },
  ];
  const request = jest
    .mocked(loadContents)
    .mockClear()
    .mockResolvedValueOnce({
      collectibles: [{ ...cards[0], name: 'Rare card', tier: 'S' }],
      pagination: { total: 1 },
    })
    .mockResolvedValueOnce({
      collectibles: cards.slice(0, 12),
      pagination: { total: 13 },
    })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      collectibles: cards.slice(12),
      pagination: { total: 13 },
    });
  jest.mocked(listPacks).mockResolvedValueOnce([pack]);
  jest.mocked(loadPackMetrics).mockResolvedValueOnce({
    tiers,
    offers: [],
    maxValue: '50.00',
    firstOffer: '90%',
    expectedValue: '1.20',
  });
  render(
    <GachaDemo
      route={{ key: 'picker', name: EDiscoveryModalRoutes.GachaDemo }}
      navigation={
        navigation as unknown as ComponentProps<typeof GachaDemo>['navigation']
      }
    />,
  );
  await screen.findByText('Rare card');
  const scroll = screen.getByTestId('gacha-catalog-scroll');
  const stickyHeader = Array.from(scroll.querySelectorAll('div')).find(
    (element) => getComputedStyle(element).position === 'sticky',
  );
  expect(stickyHeader?.contains(screen.getByText('卡池一览'))).toBe(true);
  expect(stickyHeader?.contains(screen.getByText('等级 S'))).toBe(true);
  expect(stickyHeader?.contains(screen.getByText('最高卡值'))).toBe(false);
  expect(stickyHeader?.contains(screen.getByText('Rare card'))).toBe(false);
  expect(
    screen.getByRole('tab', { selected: true, name: /等级 S/ }),
  ).toBeTruthy();
  fireEvent.click(screen.getByText('等级 C'));
  await screen.findByText('Card 12');
  expect(screen.queryByText('Rare card')).toBeNull();
  expect(
    screen.getByRole('tab', { selected: true, name: /等级 C/ }),
  ).toBeTruthy();
  Object.defineProperties(scroll, {
    scrollHeight: { value: 2000 },
    clientHeight: { value: 600 },
    offsetHeight: { value: 600 },
  });
  fireEvent.scroll(scroll, { target: { scrollTop: 200 } });
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.scroll(scroll, { target: { scrollTop: 1400 } });
  fireEvent.click(await screen.findByText('重试'));
  await screen.findByText('Card 13');
  expect(screen.getByText('Card 1')).toBeTruthy();
  expect(screen.queryByText('查看更多卡片')).toBeNull();
  expect(
    request.mock.calls.map(([, , limit, offset, tier]) => [
      limit,
      offset,
      tier,
    ]),
  ).toEqual([
    [12, 0, 'S'],
    [12, 0, 'C'],
    [12, 12, 'C'],
    [12, 12, 'C'],
  ]);
});

it('keeps history rows on a paging error and stops on an empty trailing page', async () => {
  const request = jest
    .mocked(loadPullHistory)
    .mockClear()
    .mockResolvedValueOnce({
      pulls: [
        {
          tokenId: '1',
          name: 'First pull',
          tier: 'C',
          frontImageUrl: 'https://example.org/first.jpg',
          buybackBaseValueInUsd: '125',
        },
      ],
      pagination: { hasMore: true },
    })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ pulls: [], pagination: { hasMore: true } });
  const next = { current: null as (() => void) | null };
  render(<PullHistory slug="pack" nextPageRef={next} />);
  await screen.findByText('First pull');
  act(() => {
    next.current?.();
    next.current?.();
  });
  const retry = await screen.findByText('重试');
  expect(screen.getByText('更多开包记录加载失败')).toBeTruthy();
  expect(screen.getByText('First pull')).toBeTruthy();
  await act(async () => {
    fireEvent.click(retry);
  });
  act(() => next.current?.());
  expect(request.mock.calls.map(([, , offset]) => offset)).toEqual([0, 1, 1]);
  expect(screen.queryByText('重试')).toBeNull();
});

it('keeps the tabs pinned when the pool switches to a shorter history', async () => {
  jest.mocked(listPacks).mockResolvedValueOnce([pack]);
  jest.mocked(loadPackMetrics).mockResolvedValueOnce({
    tiers: [
      { name: 'S', chance: 2, priceRangeInUsd: { min: '100', max: '500' } },
    ],
    offers: [],
    maxValue: '5.00',
    firstOffer: '90%',
    expectedValue: '1.20',
  });
  jest.mocked(loadContents).mockResolvedValueOnce({
    collectibles: [],
    pagination: { total: 0 },
  });
  jest.mocked(loadPullHistory).mockResolvedValueOnce({
    pulls: [],
    pagination: { hasMore: false },
  });
  jest.mocked(Stack).mockClear();
  jest.mocked(YStack).mockClear();
  render(
    <GachaDemo
      route={{ key: 'picker', name: EDiscoveryModalRoutes.GachaDemo }}
      navigation={
        navigation as unknown as ComponentProps<typeof GachaDemo>['navigation']
      }
    />,
  );
  await screen.findByText('等级 S');
  const measureViewport = jest
    .mocked(Stack)
    .mock.calls.find(([props]) => props.onLayout)?.[0].onLayout;
  const measureSummary = jest
    .mocked(YStack)
    .mock.calls.find(([props]) => props.onLayout)?.[0].onLayout;
  const layoutEvent = (height: number) =>
    ({
      nativeEvent: { layout: { height, width: 440, x: 0, y: 0 } },
    }) as LayoutChangeEvent;
  act(() => {
    measureViewport!(layoutEvent(600));
    measureSummary!(layoutEvent(450));
  });
  const scroll = screen.getByTestId('gacha-catalog-scroll');
  const scrollTo = jest.fn();
  Object.defineProperty(scroll, 'scroll', { value: scrollTo });
  expect(getComputedStyle(scroll.firstElementChild!).minHeight).toBe('1050px');
  fireEvent.scroll(scroll, { target: { scrollTop: 780 } });
  fireEvent.click(screen.getByText('开包记录'));
  expect(scrollTo).toHaveBeenCalledWith({
    top: 450,
    left: 0,
    behavior: 'auto',
  });
  await screen.findByText('本包暂无公开开包记录');
  expect(getComputedStyle(scroll.firstElementChild!).minHeight).toBe('1050px');
});

it.each(['nft_image_diamond.jpg', 'nft_image_back_diamond.jpg'])(
  'crops the studio backdrop from the diamond slab render %s',
  (filename) => {
    const directory = 'https://example.org/graded-cards-renders/PSA105442708';
    const frame = getCardImageFrame(`${directory}/${filename}`, 2000, 2000);
    expect(frame).toEqual({
      x: 544,
      y: 142,
      width: 922,
      height: 1610,
      radius: 54,
    });
  },
);

it('opens the tapped card, loads both faces and expands its grading details', async () => {
  const front =
    'https://example.org/graded-cards-renders/PSA133985670/nft_image_silver.jpg';
  const back = 'https://example.org/back.jpg';
  const card = {
    tokenId: '2',
    name: 'Second preview',
    tier: 'S',
    frontImageUrl: front,
    buybackBaseValueInUsd: '1250',
  };
  jest.mocked(loadContents).mockResolvedValueOnce({
    collectibles: [{ ...card, name: 'First preview', tokenId: '1' }, card],
    pagination: { total: 2 },
  });
  const details = {
    ...card,
    name: 'Second graded card',
    backImageUrl: back,
    attributes: [{ key: 'Grader', value: 'PSA' }],
  };
  jest
    .mocked(loadCardDetails)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(details);
  render(<PrizePreview slug={pack.slug} />);
  fireEvent.click(
    await screen.findByRole('button', { name: '查看 Second preview 详情' }),
  );
  const options = jest.mocked(Dialog.show).mock.calls.at(-1)?.[0];
  expect(options?.title).toBe('卡片详情');
  expect(options?.exitButtonIcon).toBe('CrossedLargeOutline');
  expect(options?.showFooter).toBe(false);
  const sheet = render(<>{options?.renderContent}</>);
  expect(sheet.container.textContent).not.toContain(card.name);
  expect(screen.queryByText('卡片资料')).toBeNull();
  expect(loadCardDetails).toHaveBeenCalledWith(
    '2',
    expect.anything(),
    'testnet',
  );
  fireEvent.click(await screen.findByText('重试'));
  await screen.findByText('Second graded card');
  const frontMask = () => screen.getByAltText('卡片正面').parentElement;
  const faceHeight = () => Number.parseFloat(frontMask()?.style.height ?? '');
  const expectRoomToTurn = () => {
    const faceWidth = Number.parseFloat(frontMask()?.style.width ?? '');
    const projectedHeight = faceHeight() / (1 - faceWidth / (2 * 1200));
    expect(projectedHeight).toBeLessThan(
      Number.parseFloat(screen.getByTestId('gacha-card-stage').style.height),
    );
  };
  const initialHeight = faceHeight();
  expect(initialHeight).toBeGreaterThan(375);
  expectRoomToTurn();
  const backImage = screen.getByAltText('卡片背面');
  expect(backImage.getAttribute('src')).toBe(back);
  expect(screen.queryByRole('button', { name: '翻看卡背' })).toBeNull();
  const flipControls = screen.getByTestId('gacha-card-flip-controls');
  expect(getComputedStyle(flipControls).height).toBe('44px');
  Object.defineProperties(backImage, {
    naturalWidth: { value: 570 },
    naturalHeight: { value: 956 },
  });
  fireEvent.load(backImage);
  expect(
    flipControls.contains(screen.getByRole('button', { name: '翻看卡背' })),
  ).toBe(true);
  expect(getComputedStyle(flipControls).height).toBe('44px');
  expect(Number.parseFloat(backImage.style.left)).toBeLessThan(0);
  const { config, handlers } = jest.mocked(GestureDetector).mock.lastCall![0]
    .gesture as unknown as {
    config: { failOffsetYStart: number; failOffsetYEnd: number };
    handlers: {
      onStart(): void;
      onUpdate(event: { translationX: number }): void;
      onEnd(event: object, success: boolean): void;
    };
  };
  expect(config).toMatchObject({ failOffsetYStart: -12, failOffsetYEnd: 12 });
  act(() => {
    handlers.onStart();
    handlers.onUpdate({ translationX: -180 });
    handlers.onEnd({}, true);
  });
  fireEvent.click(screen.getByRole('button', { name: '翻回正面' }));
  expect(screen.getByRole('button', { name: '翻看卡背' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '翻看卡背' }));
  fireEvent.click(screen.getByRole('button', { name: '放大卡片' }));
  const viewer = await screen.findByTestId('gacha-card-fullscreen');
  expect(viewer.contains(screen.getByTestId('gacha-card-stage'))).toBe(true);
  expect(viewer.contains(screen.getByText('Second graded card'))).toBe(false);
  expect(faceHeight()).toBeGreaterThan(initialHeight);
  expect(Number.parseFloat(frontMask()?.style.width ?? '')).toBeLessThanOrEqual(
    (440 - 32) * 0.85,
  );
  expectRoomToTurn();
  fireEvent.click(screen.getByRole('button', { name: '翻回正面' }));
  fireEvent.click(screen.getByRole('button', { name: '退出全屏' }));
  expect(screen.queryByTestId('gacha-card-fullscreen')).toBeNull();
  expect(screen.getByRole('button', { name: '翻看卡背' })).toBeTruthy();
  expect(faceHeight()).toBe(initialHeight);
  fireEvent.click(screen.getByRole('button', { name: '复制ID 2' }));
  expect(mockCopyText).toHaveBeenCalledWith('2');
  const contract = '0x57ee95884ac93e6d081fd9366afef9891c8eceb4';
  fireEvent.click(screen.getByRole('button', { name: `复制合约 ${contract}` }));
  expect(mockCopyText).toHaveBeenCalledWith(contract);
  expect(screen.getByText('PSA')).toBeTruthy();
  fireEvent.click(screen.getByText('卡片资料'));
  expect(screen.queryByText('PSA')).toBeNull();
  expect(screen.queryByRole('button', { name: /^复制(合约|ID)/ })).toBeNull();
  fireEvent.click(screen.getByText('卡片资料'));
  expect(screen.getByRole('button', { name: '复制ID 2' })).toBeTruthy();
  expect(screen.getByText('评级机构')).toBeTruthy();
  sheet.unmount();
  jest.mocked(peekCardDetails).mockReturnValueOnce(details);
  jest.mocked(loadCardDetails).mockResolvedValueOnce(details);
  const reopened = render(<>{options?.renderContent}</>);
  expect(screen.getByText('Second graded card')).toBeTruthy();
  reopened.unmount();
  expect(
    screen.getByRole('button', { name: '查看 Second preview 详情' }),
  ).toBeTruthy();
});

it('reloads a legacy detail route on the shelf before offering checkout', () => {
  render(
    <PackDetails
      route={{
        key: 'legacy',
        name: EDiscoveryModalRoutes.GachaPack,
        params: { pack, openOnEntry: true, quantity: 2 },
      }}
      navigation={
        navigation as unknown as ComponentProps<
          typeof PackDetails
        >['navigation']
      }
    />,
  );
  expect(navigation.replace).toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaDemo,
    { selectedSlug: pack.slug, quantity: 2 },
  );
});

it('waits on the shelf for the front and back before playing the entire reveal once', async () => {
  const reveal = jest.fn();
  const tear = jest.fn();
  const burst = jest.fn();
  const card = {
    name: 'Reveal card',
    tier: 'S',
    tokenId: '42',
    frontImageUrl: 'https://example.org/reveal.jpg',
    buybackBaseValueInUsd: '120',
  };
  const modal = (
    <PackOpeningModal
      pack={pack}
      card={card}
      onTear={tear}
      onBurst={burst}
      onReveal={reveal}
    />
  );
  mockArtworkMode = 'loading';
  const opening = render(modal);
  expect(screen.queryByAltText('待揭晓卡面')).toBeNull();
  mockArtworkMode = 'back-pending';
  opening.rerender(
    <PackOpeningModal
      pack={pack}
      card={card}
      onTear={tear}
      onBurst={burst}
      onReveal={reveal}
    />,
  );
  expect(screen.queryByAltText('待揭晓卡面')).toBeNull();
  expect(screen.queryByText('跳过')).toBeNull();
  expect(tear).not.toHaveBeenCalled();
  expect(reveal).not.toHaveBeenCalled();
  expect(burst).not.toHaveBeenCalled();
  mockArtworkMode = 'ready';
  opening.rerender(
    <PackOpeningModal
      pack={pack}
      card={card}
      onTear={tear}
      onBurst={burst}
      onReveal={reveal}
    />,
  );
  await waitFor(() => expect(reveal).toHaveBeenCalledTimes(1));
  expect(tear).toHaveBeenCalledTimes(1);
  expect(burst).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('跳过'));
  expect(reveal).toHaveBeenCalledTimes(1);
  const resultModal = (
    <PackOpeningModal
      pack={pack}
      card={card}
      onBurst={burst}
      onReveal={reveal}
      result={<button type="button">Keep</button>}
    />
  );
  jest.mocked(withTiming).mockClear();
  opening.rerender(resultModal);
  expect(screen.getByRole('button', { name: 'Keep' })).toBeTruthy();
  expect(screen.getByText('等级 S')).toBeTruthy();
  expect(screen.getByText('价值')).toBeTruthy();
  expect(screen.getByText('1.2')).toBeTruthy();
  expect(screen.queryByText('回购参考值')).toBeNull();
  expect(screen.queryByRole('button', { name: '分享卡片' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '翻看卡背' }));
  expect(screen.getByRole('button', { name: '翻回正面' })).toBeTruthy();
  expect(withTiming).toHaveBeenCalledWith(
    PARTICLES_END,
    expect.objectContaining({ duration: (PARTICLES_END - OPENING_END) * 1000 }),
  );
  opening.unmount();
  jest.mocked(withTiming).mockClear();
  const restored = render(resultModal);
  expect(withTiming).not.toHaveBeenCalledWith(PARTICLES_END, expect.anything());
  restored.unmount();
  reveal.mockClear();
  mockArtworkMode = 'failed';
  render(modal);
  await waitFor(() => expect(reveal).toHaveBeenCalledTimes(1));
  mockArtworkMode = 'ready';
});

it('reads the wallet collection and opens a card from it', async () => {
  const request = jest.spyOn(axios, 'get').mockResolvedValueOnce({
    data: { collectibles: [], pagination: { hasMore: false } },
  });
  try {
    const empty = render(<Collection navigation={collectionNavigation} />);
    await screen.findByText('当前钱包还没有收藏卡片');
    request.mockResolvedValueOnce({
      data: { activities: [], nextCursor: null },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Activities' }));
    await screen.findByText('暂无活动记录');
    fireEvent.click(screen.getByRole('tab', { name: 'Collections' }));
    expect(request).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '去开包' }));
    expect(navigation.goBack).toHaveBeenCalled();
    empty.unmount();
    const packId = '99999999-50cc-4e00-8000-000000000001';
    request.mockResolvedValueOnce({
      data: {
        collectibles: [
          {
            tokenId: '2',
            name: 'Kept card',
            frontImageUrl: 'https://example.org/2.jpg',
            rixPriceInUsd: null,
            state: { status: 'IN_WALLET' },
          },
          ...[
            { tokenId: '3', rixPriceInUsd: null },
            { tokenId: '4', rixPriceInUsd: '2423' },
          ].map((item) => ({
            ...item,
            name: `Card ${item.tokenId}`,
            frontImageUrl: 'https://example.org/card.jpg',
            pull: { packId },
            state: { status: 'IN_WALLET', buybackBaseValueInUSD: '380' },
          })),
        ],
        pagination: { hasMore: false },
      },
    });
    render(<Collection navigation={collectionNavigation} />);
    await screen.findByText('$24.23');
    expect(screen.queryByText('$3.80')).toBeNull();
    expect(screen.getByText('参考估值')).toBeTruthy();
    expect(screen.getAllByText('暂无估值')).toHaveLength(2);
    expect(screen.queryByText('暂无')).toBeNull();
    expect(screen.queryByText('回购基准值')).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: '查看 Kept card 详情' }),
    );
    expect(mockPageDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({ title: '卡片详情', showFooter: true }),
    );
  } finally {
    request.mockRestore();
  }
});

it.each(['testnet', 'mainnet'] as const)(
  'opens Renaiss redemption and the specific card listing from delivered %s cards',
  async (network) => {
    const card = {
      tokenId:
        '103451992105894955742522523659758081408036594618292548049088847266371381039189',
      name: 'Pikachu V',
      frontImageUrl: 'https://example.org/pikachu.jpg',
    };
    const request = jest.spyOn(axios, 'get').mockResolvedValueOnce({
      data: {
        collectibles: [
          { ...card, state: { status: 'IN_WALLET' } },
          {
            ...card,
            tokenId: '2',
            name: 'Pending card',
            state: { status: 'AWAITING_DELIVERY' },
          },
        ],
        pagination: { hasMore: false },
      },
    });
    mockAlbumNetwork = network;
    try {
      render(<Collection navigation={collectionNavigation} />);
      fireEvent.click(
        await screen.findByRole('button', { name: '查看 Pending card 详情' }),
      );
      expect(mockPageDialogShow.mock.lastCall?.[0].showFooter).toBe(false);
      fireEvent.click(
        screen.getByRole('button', { name: '查看 Pikachu V 详情' }),
      );
      render(<>{mockPageDialogShow.mock.lastCall?.[0].leadingContent}</>);
      fireEvent.click(screen.getByRole('button', { name: '兑换实体卡' }));
      await waitFor(() =>
        expect(openUrlInApp).toHaveBeenCalledWith(
          'https://redeem.renaiss.xyz/',
          'Renaiss',
          { enableDappBridge: true },
        ),
      );
      fireEvent.click(screen.getByRole('button', { name: '去挂单' }));
      await waitFor(() =>
        expect(openUrlInApp).toHaveBeenCalledWith(
          `https://www.renaiss.xyz/card/${card.tokenId}`,
          'Renaiss',
          { enableDappBridge: true },
        ),
      );
    } finally {
      mockAlbumNetwork = 'testnet';
      request.mockRestore();
    }
  },
);

it('frames portrait scans and square studio renders on the themed tile when it is reused', () => {
  const card = {
    name: 'Wooloo',
    tokenId: '1',
    tier: 'C',
    buybackBaseValueInUsd: '2775',
    frontImageUrl: 'https://example.org/scan.jpg',
  };
  jest.mocked(YStack).mockClear();
  const tile = render(<CardTile card={card} />);
  const stage = jest
    .mocked(YStack)
    .mock.calls.find(([props]) => props.onLayout)?.[0];
  expect(stage?.bg).toBe('$bgSubdued');
  act(() =>
    stage?.onLayout?.({
      nativeEvent: { layout: { width: 200, height: 200, x: 0, y: 0 } },
    } as LayoutChangeEvent),
  );
  const scan = screen.getByAltText(card.name);
  Object.defineProperties(scan, {
    naturalWidth: { value: 570, configurable: true },
    naturalHeight: { value: 956, configurable: true },
  });
  fireEvent.load(scan);
  expect(scan.parentElement?.style.height).toBe('160px');
  expect(Number.parseFloat(scan.style.left)).toBeLessThan(0);

  tile.rerender(
    <CardTile
      card={{
        ...card,
        name: 'Studio card',
        frontImageUrl:
          'https://example.org/raw-cards-renders/card/nft_image.jpg',
      }}
    />,
  );
  const studio = screen.getByAltText('Studio card');
  Object.defineProperties(studio, {
    naturalWidth: { value: 2000, configurable: true },
    naturalHeight: { value: 2000, configurable: true },
  });
  fireEvent.load(studio);
  expect(studio.parentElement?.style.height).toBe('160px');
  expect(
    Number.parseFloat(studio.parentElement?.style.width ?? ''),
  ).toBeCloseTo((160 * 1000) / 1400);
  expect(Number.parseFloat(studio.style.left)).toBeCloseTo((-160 * 500) / 1400);
});

it('reads wallet activities across empty cursor pages and retries failed requests', async () => {
  const request = jest
    .spyOn(axios, 'get')
    .mockResolvedValueOnce({
      data: { collectibles: [], pagination: { hasMore: false } },
    })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ data: { activities: [], nextCursor: '18' } })
    .mockResolvedValueOnce({
      data: {
        activities: [
          {
            type: 'gacha-v3-buyback',
            txHash: '0x123',
            timestamp: '1796600000',
            token: '0x3d2745c844cee4a62b66df18b5fd93781c26958b',
            priceInUsdt: '28107000000000000000',
            collectibles: [
              {
                name: 'Pikachu',
                subtitle: 'VSTAR Universe',
                frontImageUrl: 'https://example.org/pika.jpg',
              },
            ],
          },
        ],
        nextCursor: null,
      },
    });
  try {
    render(<Collection navigation={collectionNavigation} />);
    await screen.findByText('当前钱包还没有收藏卡片');
    fireEvent.click(screen.getByRole('tab', { name: 'Activities' }));
    fireEvent.click(await screen.findByRole('button', { name: '重试' }));
    await screen.findByText('Pikachu');
    expect(screen.getByText('28.107')).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: 'Activities', selected: true }),
    ).toBeTruthy();
    expect(request).toHaveBeenLastCalledWith(
      expect.stringContaining(`/wallets/0x${'1'.repeat(40)}/activities`),
      expect.objectContaining({
        params: expect.objectContaining({ cursor: '18' }),
      }),
    );
  } finally {
    request.mockRestore();
  }
});

it('shows an actionable live buyback quote for a kept collectible and refreshes after settlement', async () => {
  const card = {
    tokenId: '22',
    name: 'Saved card',
    frontImageUrl: 'https://example.org/22.jpg',
  };
  const offer = {
    tokenId: card.tokenId,
    settlementId: 'settlement',
    amountInUsdt: '1080000000000000000',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const request = jest
    .spyOn(axios, 'get')
    .mockResolvedValueOnce({
      data: {
        collectibles: [
          {
            ...card,
            state: {
              status: 'IN_BUYBACK_WINDOW',
              buybackBaseValueInUSD: '2775',
            },
            pull: { packId: '99999999-50cc-4e00-8000-000000000001' },
          },
        ],
        pagination: { hasMore: false },
      },
    })
    .mockResolvedValueOnce({
      data: { collectibles: [], pagination: { hasMore: false } },
    });
  try {
    let resolveQuote!: (value: typeof offer) => void;
    mockFindOffer
      .mockImplementationOnce(
        () =>
          new Promise<typeof offer>((resolve) => {
            resolveQuote = resolve;
          }),
      )
      .mockResolvedValueOnce(offer);
    jest
      .mocked(loadCardDetails)
      .mockResolvedValueOnce({ ...card, attributes: [] });
    render(<Collection navigation={collectionNavigation} />);
    await screen.findByText('27.75');
    expect(screen.getByText('回购期内')).toBeTruthy();
    fireEvent.click(
      await screen.findByRole('button', { name: '查看 Saved card 详情' }),
    );
    const dialog = mockPageDialogShow.mock.calls.at(-1)?.[0];
    render(<>{dialog?.renderContent}</>);
    expect(dialog?.showFooter).toBe(true);
    expect(mockFindOffer).toHaveBeenCalledWith(
      card.tokenId,
      undefined,
      expect.anything(),
    );
    render(<>{dialog?.leadingContent}</>);
    expect(
      screen
        .getByRole('button', { name: '获取回购报价中…' })
        .hasAttribute('disabled'),
    ).toBe(true);
    await act(async () => {
      resolveQuote({ ...offer, expiresAt: new Date(0).toISOString() });
    });
    await screen.findByText(/当前报价剩余/);
    expect(mockFindOffer).toHaveBeenCalledTimes(2);
    mockSell.mockRejectedValueOnce(new Error('已取消签名'));
    mockFindOffer.mockResolvedValueOnce(offer);
    fireEvent.click(screen.getByRole('button', { name: '卖出 1.08 USDT' }));
    await waitFor(() =>
      expect(Toast.error).toHaveBeenCalledWith({ title: '已取消签名' }),
    );
    expect(mockCloseDetails).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    let completeSale!: () => void;
    const settle = jest.fn().mockReturnValue(true);
    jest
      .mocked(Toast.loading)
      .mockReturnValueOnce({ close: jest.fn(), settle });
    mockSell.mockImplementationOnce(
      async (_card, _amount, onProcessing: () => void) => {
        onProcessing();
        await new Promise<void>((resolve) => {
          completeSale = resolve;
        });
      },
    );
    fireEvent.click(
      await screen.findByRole('button', { name: '卖出 1.08 USDT' }),
    );
    await waitFor(() =>
      expect(Toast.loading).toHaveBeenCalledWith({
        title: '回购中…',
        duration: Infinity,
      }),
    );
    expect(mockCloseDetails).not.toHaveBeenCalled();
    expect(
      screen
        .getByRole('button', { name: '卖出 1.08 USDT' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(settle).not.toHaveBeenCalled();
    completeSale();
    await screen.findByText('当前钱包还没有收藏卡片');
    expect(settle).toHaveBeenCalledWith(
      'success',
      { title: '回购成功' },
      { showAtFront: true },
    );
    expect(mockSell).toHaveBeenCalledWith(
      offer,
      offer.amountInUsdt,
      expect.any(Function),
    );
    expect(mockCloseDetails).toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});

it('uses the catalog ceiling, immediate buyback tier and active-set EV for v3 packs', async () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  catalog.clearCatalogCacheForTest();
  const request = jest.spyOn(axios, 'get');
  try {
    request
      .mockResolvedValueOnce({
        data: {
          packs: [
            {
              id: '99999999-50cc-4e00-8000-000000000001',
              onChainPackId: `0x${'b'.repeat(64)}`,
              slug: 'pandora-28',
              name: 'PANDORA 28',
              stage: 'active',
              priceInUsdt: '28000000000000000000',
              metrics: {
                packType: 'v3',
                tiers: [
                  {
                    name: 'B',
                    chance: 99,
                    priceRangeInUsd: { min: '0', max: '3500' },
                  },
                  {
                    name: 'S',
                    chance: 'UNDER-1-PERCENT',
                    priceRangeInUsd: { min: '3500', max: '46120' },
                  },
                ],
                expectedValueInUsd: '3100',
                activeSetExpectedValueInUsd: '3062',
                buybackConfig: [
                  { buybackPercentage: 90, buybackExpiredInSeconds: 240 },
                  { buybackPercentage: 85, buybackExpiredInSeconds: 300 },
                ],
              },
            },
          ],
          selectedSlug: 'pandora-28',
          initialPool: null,
        },
      })
      .mockResolvedValueOnce({
        data: {
          packs: [
            {
              id: '99999999-50cc-4e00-8000-000000000002',
              onChainPackId: `0x${'c'.repeat(64)}`,
              slug: 'empty',
              name: 'EMPTY',
              stage: 'active',
              priceInUsdt: '1000000000000000000',
              metrics: {
                packType: 'v3',
                tiers: [],
                expectedValueInUsd: '3100',
                activeSetExpectedValueInUsd: '0',
                buybackConfig: [],
              },
            },
          ],
          selectedSlug: 'empty',
          initialPool: null,
        },
      });
    const signal = new AbortController().signal;
    expect(await catalog.loadPackMetrics('pandora-28', signal)).toMatchObject({
      maxValue: '461.20',
      firstOffer: '90%',
      expectedValue: '30.62',
    });
    expect(await catalog.loadPackMetrics('empty', signal)).toEqual({
      offers: [],
      tiers: [],
      maxValue: '—',
      firstOffer: '—',
      expectedValue: '0.00',
    });
  } finally {
    catalog.clearCatalogCacheForTest();
    request.mockRestore();
  }
});

it('lists the three cheapest active packs and hydrates metrics and initial pool from /home', async () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  catalog.clearCatalogCacheForTest();
  const request = jest.spyOn(axios, 'get').mockResolvedValueOnce({
    data: {
      packs: [
        ...[88, 48, 28, 0].map((price) => ({
          id: '99999999-50cc-4e00-8000-000000000001',
          onChainPackId: `0x${'b'.repeat(64)}`,
          slug: `pandora-${price}`,
          name: `PANDORA ${price}`,
          stage: price ? 'active' : 'closed',
          priceInUsdt: `${price}000000000000000000`,
          metrics: null,
        })),
        {
          id: '99999999-50cc-4e00-8000-000000000001',
          onChainPackId: `0x${'a'.repeat(64)}`,
          slug: 'soccer-canary-testnet',
          name: 'SOCCER CANARY (Testnet)',
          stage: 'active',
          priceInUsdt: '1000000000000000000',
          metrics: {
            packType: 'v3',
            tiers: [
              {
                name: 'S',
                chance: 10,
                priceRangeInUsd: { min: '1000', max: '5000' },
              },
            ],
            buybackConfig: [
              { buybackPercentage: 85, buybackExpiredInSeconds: 300 },
            ],
            activeSetExpectedValueInUsd: '2500',
            expectedValueInUsd: null,
          },
        },
      ],
      selectedSlug: 'soccer-canary-testnet',
      initialPool: {
        slug: 'soccer-canary-testnet',
        tier: 'S',
        collectibles: [
          {
            tokenId: '1',
            name: 'Hero Card',
            tier: 'S',
            frontImageUrl: 'https://example.org/hero.jpg',
            buybackBaseValueInUsd: '2500',
          },
        ],
        pagination: { total: 1 },
      },
    },
  });
  try {
    const signal = new AbortController().signal;
    expect(await catalog.listPacks(signal)).toEqual([
      expect.objectContaining({
        slug: 'soccer-canary-testnet',
        name: 'SOCCER CANARY',
      }),
      expect.objectContaining({ slug: 'pandora-28' }),
      expect.objectContaining({ slug: 'pandora-48' }),
    ]);
    // Hydrated from /home without additional HTTP requests
    const metrics = await catalog.loadPackMetrics(
      'soccer-canary-testnet',
      signal,
    );
    expect(metrics.firstOffer).toBe('85%');
    const pool = await catalog.loadContents(
      'soccer-canary-testnet',
      signal,
      12,
      0,
      'S',
    );
    expect(pool.collectibles[0].name).toBe('Hero Card');
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    catalog.clearCatalogCacheForTest();
    request.mockRestore();
  }
});

it('caches card details by network without caching failures', async () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  catalog.clearCatalogCacheForTest();
  const request = jest.spyOn(axios, 'get');
  try {
    request
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        data: {
          collectible: {
            tokenId: '42',
            name: 'Graded card',
            frontImageUrl: 'https://example.org/front.jpg',
            backImageUrl: 'https://example.org/back.jpg',
            attributes: [],
          },
        },
      })
      .mockResolvedValueOnce({
        data: { collectibles: [], pagination: { total: 18 } },
      });
    const signal = new AbortController().signal;
    await expect(catalog.loadCardDetails('42', signal)).rejects.toThrow();
    expect(catalog.peekCardDetails('42')).toBeUndefined();
    const first = await catalog.loadCardDetails('42', signal);
    const second = await catalog.loadCardDetails('42', signal);
    expect(second).toBe(first);
    expect(catalog.peekCardDetails('42')).toBe(first);
    expect(request).toHaveBeenCalledTimes(2);

    expect(catalog.peekCardDetails('42', 'mainnet')).toBeUndefined();
  } finally {
    catalog.clearCatalogCacheForTest();
    request.mockRestore();
  }
});
